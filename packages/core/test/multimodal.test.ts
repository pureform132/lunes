import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OpenAICompatibleProvider, historyToChat, imageMimeForPath } from "../src"

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lunes-multi-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  return dir
}

describe("multimodal (imágenes)", () => {
  test("historyToChat convierte archivos de imagen en image_url data URL", async () => {
    const dir = tempDir()
    await Bun.write(join(dir, "foto.png"), Buffer.from(PNG_BASE64, "base64"))
    await Bun.write(join(dir, "nota.txt"), "hola")
    const chat = historyToChat(
      [
        {
          id: "m1",
          sessionID: "s",
          role: "user",
          createdAt: 1,
          parts: [
            { id: "p1", type: "text", text: "¿Qué ves?" },
            { id: "p2", type: "file", path: "foto.png" },
            { id: "p3", type: "file", path: "no-existe.png" },
            { id: "p4", type: "file", path: "nota.txt" },
          ],
        },
      ],
      { directory: dir },
    )
    const content = chat[0]!.content as Array<{ type: string; text?: string; image_url?: { url: string } }>
    expect(Array.isArray(content)).toBe(true)
    expect(content[0]).toEqual({ type: "text", text: "¿Qué ves?" })
    expect(content[1]!.type).toBe("image_url")
    expect(content[1]!.image_url!.url).toBe(`data:image/png;base64,${PNG_BASE64}`)
    expect(content[2]).toEqual({ type: "text", text: "[archivo adjunto: no-existe.png]" })
    expect(content[3]).toEqual({ type: "text", text: "[archivo adjunto: nota.txt]" })
  })

  test("un mensaje solo de texto sigue siendo un string plano", () => {
    const chat = historyToChat([
      { id: "m", sessionID: "s", role: "user", createdAt: 1, parts: [{ id: "p", type: "text", text: "hola" }] },
    ])
    expect(chat[0]!.content).toBe("hola")
  })

  test("mime por extensión o mime explícito", () => {
    expect(imageMimeForPath("a.PNG")).toBe("image/png")
    expect(imageMimeForPath("a.bin", "image/webp")).toBe("image/webp")
    expect(imageMimeForPath("a.txt")).toBeUndefined()
  })

  test("el proveedor envía la imagen al modelo (mock HTTP)", async () => {
    let captured: { messages?: Array<{ content?: unknown }> } | undefined
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        if (request.method === "GET") return Response.json({ data: [] })
        captured = (await request.json()) as typeof captured
        return new Response(
          `data: {"choices":[{"delta":{"content":"veo un píxel"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        )
      },
    })
    cleanups.push(() => server.stop())
    process.env.LUNES_MULTI_KEY = "k"
    const provider = new OpenAICompatibleProvider({
      id: "multi",
      name: "Multi",
      kind: "openai-compatible",
      baseURL: `http://127.0.0.1:${server.port}`,
      apiKeyEnv: "LUNES_MULTI_KEY",
    })
    const dir = tempDir()
    await Bun.write(join(dir, "foto.png"), Buffer.from(PNG_BASE64, "base64"))
    const messages = historyToChat(
      [
        {
          id: "m",
          sessionID: "s",
          role: "user",
          createdAt: 1,
          parts: [
            { id: "p1", type: "text", text: "mira" },
            { id: "p2", type: "file", path: "foto.png" },
          ],
        },
      ],
      { directory: dir },
    )
    let text = ""
    for await (const chunk of provider.stream({ model: "v", messages })) {
      if (chunk.type === "text") text += chunk.text
    }
    expect(text).toBe("veo un píxel")
    const content = captured?.messages?.[0]?.content as Array<{ type: string; image_url?: { url: string } }>
    expect(Array.isArray(content)).toBe(true)
    expect(content[1]!.type).toBe("image_url")
    expect(content[1]!.image_url!.url).toBe(`data:image/png;base64,${PNG_BASE64}`)
  })
})
