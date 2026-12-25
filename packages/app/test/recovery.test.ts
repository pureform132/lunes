import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
setDefaultTimeout(30_000);
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_CONFIG, ScriptedProvider, deepMerge, openDatabase, run, type LunesConfig } from "@lunes/core"
import { LunesApp } from "../src"

const cleanups: Array<() => void> = []
afterAll(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup()
})

async function waitFor(check: () => boolean, timeoutMs = 4000, label = "condición"): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`timeout esperando ${label}`)
}

function makeConfig(dir: string): LunesConfig {
  return deepMerge(DEFAULT_CONFIG, {
    provider: "mock",
    model: "mock-1",
    providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
    permissions: { read: "allow", write: "allow" },
    skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
    kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
    agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
  })
}

describe("recuperación tras reinicio (claims de inbox)", () => {
  test("re-encola items en 'running' de un proceso caído y los ejecuta", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lunes-recovery-"))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
    process.env.LUNES_HOME = join(dir, "home")
    const dbPath = join(dir, "lunes.db")

    // Proceso "anterior": crea la sesión y deja un item como si hubiera muerto ejecutándolo.
    const db1 = openDatabase({ path: dbPath })
    const app1 = await LunesApp.create({ directory: dir, config: makeConfig(dir), database: db1, provider: new ScriptedProvider("mock", []), startMcp: false })
    const session = app1.createSession({ title: "Recuperar" })
    const crashedID = "inb_crashed_1"
    const exhaustedID = "inb_crashed_2"
    run(
      db1,
      "INSERT INTO session_inbox(id, session_id, prompt, agent, mode, status, attempts, created_at, started_at) VALUES(?,?,?,?,?,?,?,?,?)",
      crashedID,
      session.id,
      "prompt que quedó a medias",
      null,
      "queue",
      "running",
      1,
      Date.now() - 10_000,
      Date.now() - 9_000,
    )
    run(
      db1,
      "INSERT INTO session_inbox(id, session_id, prompt, agent, mode, status, attempts, created_at, started_at) VALUES(?,?,?,?,?,?,?,?,?)",
      exhaustedID,
      session.id,
      "prompt agotado",
      null,
      "queue",
      "running",
      3,
      Date.now() - 8_000,
      Date.now() - 7_000,
    )
    await app1.close()

    // Proceso "nuevo": abre la misma base y recupera.
    const app2 = await LunesApp.create({
      directory: dir,
      config: makeConfig(dir),
      database: openDatabase({ path: dbPath }),
      provider: new ScriptedProvider("mock", []),
      startMcp: false,
    })
    cleanups.push(() => app2.close())
    const result = await app2.recoverInbox(3)
    expect(result.recovered.map((item) => item.id)).toEqual([crashedID])
    expect(result.failed.map((item) => item.id)).toEqual([exhaustedID])

    await waitFor(() => app2.listInbox(session.id).find((item) => item.id === crashedID)?.status === "done", 4000, "item recuperado")
    const recovered = app2.listInbox(session.id).find((item) => item.id === crashedID)!
    expect(recovered.result).toBe("ok")
    expect(recovered.attempts).toBe(2)
    const failed = app2.listInbox(session.id).find((item) => item.id === exhaustedID)!
    expect(failed.status).toBe("error")
    expect(failed.result).toContain("máximo de intentos")

    const messages = app2.store.messages(session.id)
    expect(messages[0]!.parts.some((part) => part.type === "text" && part.text === "prompt que quedó a medias")).toBe(true)
    expect(messages.some((message) => message.role === "assistant" && message.parts.some((part) => part.type === "text" && part.text === "ok"))).toBe(true)
    // No re-ejecuta un segundo item agotado.
    expect(messages.filter((message) => message.role === "user")).toHaveLength(1)
  })

  test("no re-encola items cuyo proceso dueño sigue vivo (p. ej. la TUI abierta)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lunes-recovery-alive-"))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
    process.env.LUNES_HOME = join(dir, "home")
    const dbPath = join(dir, "lunes.db")
    const db1 = openDatabase({ path: dbPath })
    const app1 = await LunesApp.create({ directory: dir, config: makeConfig(dir), database: db1, provider: new ScriptedProvider("mock", []), startMcp: false })
    const session = app1.createSession({ title: "Viva" })
    run(
      db1,
      "INSERT INTO session_inbox(id, session_id, prompt, agent, mode, status, attempts, created_at, started_at, owner_pid, heartbeat_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      "inb_alive_1",
      session.id,
      "turno en marcha en la TUI",
      null,
      "queue",
      "running",
      1,
      Date.now() - 1000,
      Date.now() - 1000,
      process.pid,
      Date.now(),
    )
    run(
      db1,
      "INSERT INTO session_inbox(id, session_id, prompt, agent, mode, status, attempts, created_at, started_at, owner_pid, heartbeat_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      "inb_dead_1",
      session.id,
      "turno de un proceso muerto",
      null,
      "queue",
      "running",
      1,
      Date.now() - 1000,
      Date.now() - 1000,
      999999,
      Date.now(),
    )
    await app1.close()

    const app2 = await LunesApp.create({
      directory: dir,
      config: makeConfig(dir),
      database: openDatabase({ path: dbPath }),
      provider: new ScriptedProvider("mock", []),
      startMcp: false,
    })
    cleanups.push(() => app2.close())
    const result = await app2.recoverInbox(3)
    expect(result.skipped.map((item) => item.id)).toEqual(["inb_alive_1"])
    expect(result.recovered.map((item) => item.id)).toEqual(["inb_dead_1"])
    await waitFor(() => app2.listInbox(session.id).find((item) => item.id === "inb_dead_1")?.status === "done", 4000, "item muerto recuperado")
    expect(app2.listInbox(session.id).find((item) => item.id === "inb_alive_1")?.status).toBe("running")
    const messages = app2.store.messages(session.id)
    expect(messages.some((m) => m.role === "user" && m.parts.some((p) => p.type === "text" && p.text === "turno de un proceso muerto"))).toBe(true)
    expect(messages.some((m) => m.parts.some((p) => p.type === "text" && p.text === "turno en marcha en la TUI"))).toBe(false)
  })

  test("sin nada que recuperar devuelve listas vacías", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lunes-recovery-empty-"))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
    process.env.LUNES_HOME = join(dir, "home")
    const app = await LunesApp.create({ directory: dir, config: makeConfig(dir), database: openDatabase({ path: ":memory:" }), provider: new ScriptedProvider("mock", []), startMcp: false })
    cleanups.push(() => app.close())
    const result = await app.recoverInbox()
    expect(result.recovered).toEqual([])
    expect(result.failed).toEqual([])
  })
})
