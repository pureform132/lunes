import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
setDefaultTimeout(30_000)
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_CONFIG, deepMerge, openDatabase, type LunesConfig } from "@lunes/core"
import { LunesApp } from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

describe("catálogo de modelos remoto de todos los proveedores", () => {
  test("refreshCatalog lista los modelos remotos de NVIDIA y Google y permite activar uno remoto", async () => {
    const nvidia = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        if (url.pathname.endsWith("/models")) {
          return Response.json({ data: [{ id: "nvidia-uno" }, { id: "nvidia-dos" }, { id: "nvidia-tres" }, { id: "nvidia-cuatro" }] })
        }
        return new Response("no", { status: 404 })
      },
    })
    const google = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        if (url.pathname.endsWith("/models")) {
          return Response.json({ data: [{ id: "models/gemini-remoto-a" }, { id: "models/gemini-remoto-b" }, { id: "models/gemini-remoto-c" }] })
        }
        return new Response("no", { status: 404 })
      },
    })
    cleanups.push(() => nvidia.stop())
    cleanups.push(() => google.stop())
    process.env.LUNES_TEST_NVIDIA_KEY = "test-nvidia"
    process.env.LUNES_TEST_GOOGLE_KEY = "test-google"
    cleanups.push(() => {
      delete process.env.LUNES_TEST_NVIDIA_KEY
      delete process.env.LUNES_TEST_GOOGLE_KEY
    })
    const dir = mkdtempSync(join(tmpdir(), "lunes-catalog-"))
    const previousHome = process.env.LUNES_HOME
    process.env.LUNES_HOME = join(dir, "home")
    cleanups.push(() => {
      if (previousHome === undefined) delete process.env.LUNES_HOME
      else process.env.LUNES_HOME = previousHome
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    })

    const base = deepMerge(DEFAULT_CONFIG, {
      skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
      kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
      agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
    })
    const config: LunesConfig = {
      ...base,
      provider: "nvidia",
      model: "nvidia-uno",
      providers: {
        nvidia: {
          id: "nvidia",
          name: "NVIDIA",
          kind: "openai-compatible",
          baseURL: `http://127.0.0.1:${nvidia.port}`,
          apiKeyEnv: "LUNES_TEST_NVIDIA_KEY",
          enabled: true,
          models: { "nvidia-uno": { name: "NVIDIA Uno", contextWindow: 1_000_000 } },
        },
        subq: { ...DEFAULT_CONFIG.providers.subq!, enabled: false },
        google: {
          id: "google",
          name: "Google",
          kind: "openai-compatible",
          baseURL: `http://127.0.0.1:${google.port}`,
          apiKeyEnv: "LUNES_TEST_GOOGLE_KEY",
          enabled: true,
          stripModelPrefix: "models/",
          models: { "gemini-configurado": { name: "Gemini configurado" } },
        },
      },
    }
    const db = openDatabase({ path: join(dir, "app.db") })
    cleanups.push(() => db.close())
    const app = await LunesApp.create({ directory: dir, config, database: db, startMcp: false, startKanban: false })
    cleanups.push(() => app.close())

    await app.refreshCatalog(true)
    const all = app.listAllModels()
    const byProvider = new Map<string, string[]>()
    for (const model of all) {
      const list = byProvider.get(model.providerID) ?? []
      list.push(model.id)
      byProvider.set(model.providerID, list)
    }
    expect(byProvider.get("nvidia")).toEqual(["nvidia-uno", "nvidia-dos", "nvidia-tres", "nvidia-cuatro"])
    expect(byProvider.get("google")).toEqual(["gemini-configurado", "gemini-remoto-a", "gemini-remoto-b", "gemini-remoto-c"])
    expect(byProvider.get("subq")).toBeUndefined()
    expect(app.catalogModels("nvidia")).toHaveLength(4)
    expect(app.catalogModels("google").map((model) => model.id)).toContain("gemini-remoto-c")

    // Activar un modelo que solo existe en el catálogo remoto (no configurado a mano).
    const model = await app.setModel("google", "gemini-remoto-b")
    expect(model.name).toBe("gemini-remoto-b")
    expect(app.provider.id).toBe("google")
    expect(app.listAllModels().find((entry) => entry.providerID === "google" && entry.id === "gemini-remoto-b")?.active).toBe(true)
    // La selección persiste como default de arranque (sin reseleccionar al volver).
    const saved = JSON.parse(readFileSync(join(process.env.LUNES_HOME!, "config.json"), "utf8")) as { provider?: string; model?: string }
    expect(saved.provider).toBe("google")
    expect(saved.model).toBe("gemini-remoto-b")
    expect(app.config.provider).toBe("google")
    expect(app.config.model).toBe("gemini-remoto-b")
  })
})
