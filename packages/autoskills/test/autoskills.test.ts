import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EventBus, SkillStore, ToolRegistry, builtinTools, openDatabase, skillsPromptIndex } from "@lunes/core"
import { AutoSkillCurator, detectCandidates, draftSkill, validateDraft } from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function setup(approval: "auto" | "manual" = "manual", minOccurrences = 2) {
  const dir = mkdtempSync(join(tmpdir(), "lunes-autoskills-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const db = openDatabase({ path: join(dir, "test.db") })
  cleanups.push(() => db.close())
  const store = new SkillStore(db)
  const registry = new ToolRegistry().register(...builtinTools())
  const curator = new AutoSkillCurator({
    db,
    store,
    registry,
    skillsDir: join(dir, "skills"),
    approval,
    minOccurrences,
    bus: new EventBus(),
  })
  return { dir, db, store, curator }
}

const messagesWithTools = (tools: string[]) => [
  {
    role: "assistant",
    parts: tools.map((name) => ({ type: "tool_call", name })),
  },
]

describe("detección", () => {
  test("agrupa turnos similares y exige éxito repetido", () => {
    const turns = [
      { prompt: "Revisa el error de tipos en el archivo de sesiones", tools: ["grep", "read", "edit", "bash"], success: true },
      { prompt: "Revisa el error de tipos en el módulo de sesiones", tools: ["grep", "read", "edit", "bash"], success: true },
      { prompt: "Revisa el error de tipos en la base de datos", tools: ["grep", "read"], success: false },
      { prompt: "Genera un icono nuevo", tools: ["write"], success: true },
    ]
    const candidates = detectCandidates(turns, 2)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]!.tools).toContain("edit")
    expect(candidates[0]!.occurrences).toBe(2)
    expect(candidates[0]!.confidence).toBeGreaterThan(0.5)
  })
})

describe("borrador y validación", () => {
  const candidate = {
    name: "revisar-errores-tipos",
    description: "Automatiza la revisión de errores de tipos.",
    trigger: "Revisa el error de tipos",
    tools: ["grep", "read", "edit", "bash"],
    steps: ["Busca con grep", "Lee con read", "Edita con edit", "Verifica con bash"],
    examples: ["Revisa el error de tipos en sesiones"],
    confidence: 0.8,
    occurrences: 3,
  }

  test("genera un SKILL.md válido", () => {
    const draft = draftSkill(candidate)
    expect(draft.startsWith("---\n")).toBe(true)
    const validation = validateDraft(draft, new Set(["grep", "read", "edit", "bash"]))
    expect(validation.ok).toBe(true)
    expect(validation.tools).toEqual(["grep", "read", "edit", "bash"])
  })

  test("rechaza herramientas desconocidas y secciones faltantes", () => {
    const bad = draftSkill({ ...candidate, tools: ["no-existe"] }).replace("## Pasos", "## Otro")
    const validation = validateDraft(bad, new Set(["read"]))
    expect(validation.ok).toBe(false)
    expect(validation.errors.join(" ")).toContain("no-existe")
    expect(validation.errors.join(" ")).toContain("## Pasos")
  })
})

describe("curador", () => {
  test("flujo manual: propone, aprueba, versiona y reutiliza", () => {
    const { dir, store, curator } = setup("manual")
    const prompt = "Corrige el error de tipado en el módulo de sesiones con tests"
    for (let i = 0; i < 3; i++) {
      curator.observe({ sessionID: "s1", prompt: `${prompt} (intento ${i})`, response: "listo", messages: messagesWithTools(["grep", "read", "edit", "bash"]) })
    }
    const pending = curator.listProposals("pending")
    expect(pending.length).toBeGreaterThan(0)
    const proposal = pending[0]!
    expect(proposal.draft).toContain("## Pasos")

    const skill = curator.approve(proposal.id)
    expect(skill.status).toBe("active")
    expect(skill.scope).toBe("auto")
    expect(store.byName(skill.name)!.version).toBe(1)
    expect(store.versions(skill.id)).toHaveLength(1)
    expect(skillsPromptIndex(store.list()).map((entry) => entry.name)).toContain(skill.name)
    expect(require("node:fs").existsSync(join(dir, "skills", skill.name, "SKILL.md"))).toBe(true)

    // Re-observar el mismo flujo no crea propuestas duplicadas.
    const before = curator.listProposals().length
    curator.observe({ sessionID: "s1", prompt, response: "listo", messages: messagesWithTools(["grep", "read", "edit", "bash"]) })
    expect(curator.listProposals().length).toBe(before)
  })

  test("flujo automático: crea la skill sin aprobación", () => {
    const { curator } = setup("auto")
    const prompt = "Analiza el rendimiento del tablero kanban y optimiza la consulta"
    const results = []
    for (let i = 0; i < 3; i++) {
      results.push(curator.observe({ sessionID: "s2", prompt: `${prompt} ${i}`, response: "ok", messages: messagesWithTools(["read", "bash"]) }))
    }
    expect(results.filter(Boolean).length).toBeGreaterThan(0)
    expect(curator.stats().approved).toBeGreaterThan(0)
  })

  test("aprende entre sesiones: 2 señales en A y 1 en B crean la skill", () => {
    const { dir, store, curator } = setup("auto", 3)
    const prompt = "Analiza los registros de acceso y genera un resumen semanal"
    const tools = messagesWithTools(["read", "bash"])
    expect(
      curator.observe({ sessionID: "sesion-A", prompt: `${prompt} uno`, response: "ok", messages: tools }),
    ).toBeUndefined()
    expect(
      curator.observe({ sessionID: "sesion-A", prompt: `${prompt} dos`, response: "ok", messages: tools }),
    ).toBeUndefined()
    expect(store.list({ status: "active" })).toHaveLength(0)
    const created = curator.observe({
      sessionID: "sesion-B",
      prompt: `${prompt} tres`,
      response: "ok",
      messages: tools,
    })
    expect(created).toBeTruthy()
    expect(curator.stats().approved).toBe(1)
    const skill = created as { name: string; content: string; path?: string }
    expect(skill.path).toBeDefined()
    expect(existsSync(skill.path!)).toBe(true)
    expect(existsSync(join(dir, "skills", skill.name, "SKILL.md"))).toBe(true)
    expect(readFileSync(skill.path!, "utf8")).toBe(skill.content)
  })
})
