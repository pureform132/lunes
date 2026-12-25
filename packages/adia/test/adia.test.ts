import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { AidaBridge, AidaError, AidaGatewayClient, AidaRestClient, adiaTools, redact } from "../src"

const TOKEN = "token-de-prueba-no-real"
let server: ReturnType<typeof Bun.serve>
let baseURL: string
let flakyCalls = 0

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(request, srv) {
      const url = new URL(request.url)
      if (url.pathname === "/api/ws") {
        const token = url.searchParams.get("token")
        if (token !== TOKEN) return new Response("unauthorized", { status: 401 })
        if (srv.upgrade(request, { data: { token } })) return undefined as any
        return new Response("upgrade failed", { status: 400 })
      }
      if (url.pathname === "/api/health") return Response.json({ ok: true })
      if (url.pathname === "/api/slow") {
        return new Promise((resolve) => setTimeout(() => resolve(Response.json({ slow: true })), 300)) as any
      }
      if (url.pathname === "/api/flaky") {
        flakyCalls++
        return flakyCalls === 1 ? new Response("boom", { status: 503 }) : Response.json({ recovered: true })
      }
      if (request.headers.get("x-aida-session-token") !== TOKEN) {
        return new Response("forbidden", { status: 403 })
      }
      if (url.pathname === "/api/status") return Response.json({ ok: true, version: "test" })
      if (url.pathname === "/api/sessions/s1") return Response.json({ id: "s1", title: "hola" })
      if (url.pathname === "/api/sessions/s1/messages") {
        return Response.json({ id: "s1", limit: url.searchParams.get("limit"), messages: [] })
      }
      if (url.pathname === "/api/memory/provider" && request.method === "PUT") {
        return request.json().then((body) => Response.json({ saved: body }))
      }
      return new Response("not found", { status: 404 })
    },
    websocket: {
      message(ws, raw) {
        const frame = JSON.parse(String(raw))
        if (frame.method === "session.create") {
          ws.send(JSON.stringify({ jsonrpc: "2.0", id: frame.id, result: { session_id: "sess_1" } }))
          ws.send(JSON.stringify({ jsonrpc: "2.0", method: "message.delta", params: { text: "hola" } }))
        } else {
          ws.send(JSON.stringify({ jsonrpc: "2.0", id: frame.id, error: { code: -32601, message: "método no soportado" } }))
        }
      },
    },
  })
  baseURL = `http://127.0.0.1:${server.port}`
})

afterAll(() => {
  server.stop(true)
})

describe("cliente REST", () => {
  test("health y status con token", async () => {
    const client = new AidaRestClient({ baseURL, token: TOKEN })
    expect(await client.health()).toEqual({ ok: true, body: { ok: true } })
    expect(await client.status()).toEqual({ ok: true, version: "test" })
  })

  test("sin token, el servidor responde 403 y el error no filtra secretos", async () => {
    const client = new AidaRestClient({ baseURL, token: "otro-token", retries: 0 })
    try {
      await client.status()
      throw new Error("debía fallar")
    } catch (error) {
      expect(error).toBeInstanceOf(AidaError)
      expect((error as AidaError).status).toBe(403)
      expect(String(error)).not.toContain("otro-token")
    }
  })

  test("reintenta 5xx y se recupera", async () => {
    const client = new AidaRestClient({ baseURL, token: TOKEN, retries: 1, timeoutMs: 2000 })
    expect(await client.request("GET", "/api/flaky")).toEqual({ recovered: true })
    expect(flakyCalls).toBeGreaterThanOrEqual(2)
  })

  test("timeout configurable", async () => {
    const client = new AidaRestClient({ baseURL, token: TOKEN, retries: 0, timeoutMs: 50 })
    try {
      await client.request("GET", "/api/slow")
      throw new Error("debía fallar")
    } catch (error) {
      expect(String(error)).toContain("timeout")
    }
  })

  test("invoke resuelve path params y query", async () => {
    const client = new AidaRestClient({ baseURL, token: TOKEN })
    const result = (await client.invoke(
      { id: "sessions.messages", family: "sesiones", description: "", kind: "read", transport: "rest", method: "GET", path: "/api/sessions/:id/messages", params: ["id", "limit"] },
      { id: "s1", limit: 5 },
    )) as { limit: string }
    expect(result.limit).toBe("5")
    const saved = await client.invoke(
      { id: "memory.setProvider", family: "memoria", description: "", kind: "write", transport: "rest", method: "PUT", path: "/api/memory/provider" },
      { provider: "local" },
    )
    expect(saved).toEqual({ saved: { provider: "local" } })
  })

  test("raw.get no permite URLs absolutas", async () => {
    const client = new AidaRestClient({ baseURL, token: TOKEN })
    const raw = { id: "raw.get", family: "raw", description: "", kind: "read" as const, transport: "rest" as const, method: "GET" as const, path: ":path", params: ["path"] }
    await expect(client.invoke(raw, { path: "https://evil.example/api" })).rejects.toBeInstanceOf(AidaError)
    expect(await client.invoke(raw, { path: "/api/status" })).toEqual({ ok: true, version: "test" })
  })
})

describe("gateway JSON-RPC", () => {
  test("conecta, llama y recibe eventos", async () => {
    const gateway = new AidaGatewayClient({ url: `${baseURL.replace("http", "ws")}/api/ws`, token: TOKEN, timeoutMs: 5000 })
    const received: unknown[] = []
    gateway.onEvent((frame) => received.push(frame.method))
    await gateway.connect()
    expect(gateway.connected).toBe(true)
    const result = await gateway.call("session.create", { directory: "." })
    expect(result).toEqual({ session_id: "sess_1" })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(received).toContain("message.delta")
    await expect(gateway.call("no.existe")).rejects.toThrow("no soportado")
    gateway.close()
  })

  test("sin conexión, call falla rápido", async () => {
    const gateway = new AidaGatewayClient({ url: "ws://127.0.0.1:1/api/ws" })
    await expect(gateway.call("x")).rejects.toThrow("no conectado")
  })
})

describe("bridge y herramientas", () => {
  test("adia_read expone las operaciones y ejecuta status", async () => {
    const bridge = new AidaBridge({ baseURL, token: TOKEN })
    const tools = adiaTools(bridge)
    const read = tools.find((tool) => tool.id === "adia_read")!
    const write = tools.find((tool) => tool.id === "adia_write")!
    expect((read.parameters.properties!.operation!.enum as string[])).toContain("status")
    expect((write.parameters.properties!.operation!.enum as string[])).toContain("raw.request")
    const ctx = { sessionID: "s", messageID: "m", directory: ".", abort: new AbortController().signal, agent: "build", askPermission: async () => true, progress: () => {} }
    const result = await read.execute({ operation: "status" }, ctx)
    expect(result.isError).toBeFalsy()
    expect(result.output).toContain("test")
    const missing = await read.execute({ operation: "sessions.get" }, ctx)
    expect(missing.isError).toBe(true)
    bridge.close()
  })

  test("redact oculta credenciales", () => {
    expect(redact({ token: "abc", nested: { password: "x", url: "http://h/?ticket=123" } })).toEqual({
      token: "***",
      nested: { password: "***", url: "http://h/?ticket=***" },
    })
  })
})
