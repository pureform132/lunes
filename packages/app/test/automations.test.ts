import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
setDefaultTimeout(30_000);
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_CONFIG, ScriptedProvider, deepMerge, openDatabase, type LunesConfig } from "@lunes/core"
import { LunesApp } from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

async function waitFor(check: () => boolean, timeoutMs = 3000, label = "condición"): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`timeout esperando ${label}`)
}

async function makeApp() {
  const dir = mkdtempSync(join(tmpdir(), "lunes-automations-"))
  process.env.LUNES_HOME = join(dir, "home")
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
    provider: "mock",
    model: "mock-1",
    providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
    permissions: { read: "allow", write: "allow" },
    skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
    kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
    agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
    automations: { enabled: true, tickMs: 1000 },
  })
  const provider = new ScriptedProvider("mock", [])
  const app = await LunesApp.create({
    directory: dir,
    config,
    database: openDatabase({ path: ":memory:" }),
    provider,
    startMcp: false,
    startKanban: false,
  })
  cleanups.push(() => app.close())
  return { app, dir }
}

describe("automatizaciones programadas", () => {
  test("ejecuta las vencidas, ignora las deshabilitadas y recalcula nextRunAt", async () => {
    const { app } = await makeApp()
    const due = app.automations.create({ name: "Resumen diario", prompt: "Resume el estado del proyecto.", intervalMs: 60_000, nextRunAt: Date.now() - 1000 })
    const disabled = app.automations.create({ name: "Apagada", prompt: "No debe correr", intervalMs: 60_000, enabled: false, nextRunAt: Date.now() - 1000 })
    const future = app.automations.create({ name: "Futura", prompt: "Más tarde", intervalMs: 60_000 })

    const claimed = await app.tickAutomations()
    expect(claimed).toEqual([due.id])
    expect(claimed).not.toContain(disabled.id)
    expect(claimed).not.toContain(future.id)

    await waitFor(() => app.automations.get(due.id)?.lastStatus === "ok", 4000, "ejecución de la automatización")
    const after = app.automations.get(due.id)!
    expect(after.lastRunAt).toBeGreaterThan(0)
    expect(after.lastSessionID).toBeTruthy()
    expect(after.nextRunAt).toBeGreaterThan(Date.now() - 5000)
    expect(app.automations.get(disabled.id)?.lastStatus).toBeUndefined()

    const session = app.store.get(after.lastSessionID!)!
    expect(session.title).toBe("Automatización: Resumen diario")
    const messages = app.store.messages(session.id)
    expect(messages[0]!.parts.some((part) => part.type === "text" && part.text === "Resume el estado del proyecto.")).toBe(true)
    expect(messages.some((message) => message.role === "assistant" && message.parts.some((part) => part.type === "text" && part.text === "ok"))).toBe(true)

    // Ya no está vencida: un segundo tick no la ejecuta de nuevo.
    expect(await app.tickAutomations()).toEqual([])
  })

  test("claim es idempotente ante dos ticks simultáneos", async () => {
    const { app } = await makeApp()
    const item = app.automations.create({ name: "Doble", prompt: "solo una vez", intervalMs: 60_000, nextRunAt: Date.now() - 500 })
    const first = app.automations.claim(item.id)
    const second = app.automations.claim(item.id)
    expect(first?.id).toBe(item.id)
    expect(second).toBeUndefined()
  })

  test("CRUD, pausa y ejecución inmediata", async () => {
    const { app } = await makeApp()
    const created = app.automations.create({ name: "Manual", prompt: "haz algo", intervalMs: 60_000 })
    expect(app.automations.update(created.id, { enabled: false })?.enabled).toBe(false)
    expect(app.automations.list().map((item) => item.id)).toContain(created.id)
    await app.executeAutomation(created as Parameters<typeof app.executeAutomation>[0])
    const finished = app.automations.get(created.id)!
    expect(finished.lastStatus).toBe("ok")
    expect(finished.lastSessionID).toBeTruthy()
    expect(app.automations.delete(created.id)).toBe(true)
    expect(app.automations.get(created.id)).toBeUndefined()
  })

  test("startAutomations ejecuta en segundo plano y stopAutomations lo detiene", async () => {
    const { app } = await makeApp()
    const item = app.automations.create({ name: "Timer", prompt: "corre", intervalMs: 60_000, nextRunAt: Date.now() - 100 })
    app.startAutomations(60)
    await waitFor(() => app.automations.get(item.id)?.lastStatus === "ok", 4000, "tick automático")
    app.stopAutomations()
    expect(app.automations.get(item.id)?.lastStatus).toBe("ok")
  })
})
