import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
setDefaultTimeout(30_000);
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  DEFAULT_CONFIG,
  deepMerge,
  openDatabase,
  type ChatRequest,
  type LunesConfig,
  type Provider,
} from "@lunes/core"
import { LunesApp } from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

/** Provider whose replies wait until `release()` is called. */
class SlowProvider implements Provider {
  readonly id = "slow"
  readonly name = "Slow"
  readonly kind = "mock" as const
  calls: string[] = []
  private resolvers: Array<() => void> = []

  async models() {
    return [
      {
        id: "slow-1",
        providerID: "slow",
        name: "Slow 1",
        contextWindow: 100_000,
        outputLimit: 1024,
        supportsTools: true,
        supportsReasoning: false,
        inputPrice: 0,
        outputPrice: 0,
      },
    ]
  }

  async *stream(request: ChatRequest) {
    const last = request.messages[request.messages.length - 1]
    const text = typeof last?.content === "string" ? last.content : ""
    this.calls.push(text)
    await new Promise<void>((resolve) => this.resolvers.push(resolve))
    yield { type: "text" as const, text: `eco: ${text}` }
    yield { type: "finish" as const, reason: "stop" }
  }

  release(): void {
    const next = this.resolvers.shift()
    next?.()
  }

  releaseAll(): void {
    while (this.resolvers.length) this.resolvers.shift()!()
  }
}

async function waitFor(check: () => boolean, timeoutMs = 2000, label = "condición"): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timeout esperando ${label}`)
}

async function makeApp(provider: SlowProvider) {
  const dir = mkdtempSync(join(tmpdir(), "lunes-inbox-"))
  process.env.LUNES_HOME = join(dir, "home")
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
    provider: "slow",
    model: "slow-1",
    providers: { slow: { id: "slow", name: "Slow", kind: "mock", enabled: true } },
    permissions: { write: "allow", read: "allow" },
    skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
    kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
    agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
  })
  const app = await LunesApp.create({
    directory: dir,
    config,
    database: openDatabase({ path: ":memory:" }),
    provider,
    startMcp: false,
    startKanban: false,
  })
  cleanups.push(() => app.close())
  return app
}

describe("inbox de prompts (cola + steer)", () => {
  test("encola mientras hay ejecución, prioriza steer y conserva el orden", async () => {
    const provider = new SlowProvider()
    const app = await makeApp(provider)
    const session = app.createSession({ title: "Inbox" })

    const p1 = app.runPrompt({ sessionID: session.id, prompt: "uno" })
    await waitFor(() => provider.calls.length === 1, 2000, "primer turno")

    const p2 = app.runPrompt({ sessionID: session.id, prompt: "dos" })
    const p3 = app.runPrompt({ sessionID: session.id, prompt: "tres (urgente)", mode: "steer" })

    await waitFor(() => app.listInbox(session.id).length === 3, 2000, "encolado")
    const inbox = app.listInbox(session.id)
    expect(inbox.map((item) => `${item.prompt}:${item.status}:${item.mode}`)).toEqual([
      "uno:running:queue",
      "dos:pending:queue",
      "tres (urgente):pending:steer",
    ])

    provider.release()
    expect((await p1).text).toBe("eco: uno")
    await waitFor(() => provider.calls.length === 2, 2000, "steer en ejecución")
    expect(provider.calls[1]).toBe("tres (urgente)")

    provider.release()
    expect((await p3).text).toBe("eco: tres (urgente)")
    await waitFor(() => provider.calls.length === 3, 2000, "cola en ejecución")
    expect(provider.calls[2]).toBe("dos")
    provider.release()
    expect((await p2).text).toBe("eco: dos")

    const final = app.listInbox(session.id)
    expect(final.every((item) => item.status === "done")).toBe(true)
    expect(final.map((item) => item.result)).toEqual(["eco: uno", "eco: dos", "eco: tres (urgente)"])
    const userMessages = app.store
      .messages(session.id)
      .filter((message) => message.role === "user")
      .map((message) => (message.parts[0] as { text: string }).text)
    expect(userMessages).toEqual(["uno", "tres (urgente)", "dos"])
  })

  test("cancelar un prompt pendiente evita que se ejecute", async () => {
    const provider = new SlowProvider()
    const app = await makeApp(provider)
    const session = app.createSession({ title: "Cancelar" })
    const p1 = app.runPrompt({ sessionID: session.id, prompt: "primero" })
    await waitFor(() => provider.calls.length === 1)
    const p2 = app.runPrompt({ sessionID: session.id, prompt: "después" })
    await waitFor(() => app.listInbox(session.id, { pendingOnly: true }).some((item) => item.status === "pending"), 2000, "encolado")
    const pending = app.listInbox(session.id, { pendingOnly: true }).find((item) => item.status === "pending")!
    expect(app.cancelInboxItem(session.id, pending.id)).toBe(true)
    expect(app.cancelInboxItem(session.id, pending.id)).toBe(false)
    await expect(p2).rejects.toThrow("cancelado")
    provider.release()
    await p1
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(provider.calls).toEqual(["primero"])
    expect(app.listInbox(session.id).map((item) => item.status)).toEqual(["done", "cancelled"])
  })
})
