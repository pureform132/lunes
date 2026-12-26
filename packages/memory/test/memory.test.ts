import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openDatabase } from "@lunes/core"
import { MemoryStore, classifyPromptForMemory, consolidateMemories, createMemoryHooks, extractMemoryCandidates, formatMemoryBlock, memoryTools, retrieve } from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "lunes-memory-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  return { dir, dbPath: join(dir, "memory.db") }
}

describe("MemoryStore", () => {
  test("crea soul.md y memory.md, guarda y deduplica", async () => {
    const { dir, dbPath } = workspace()
    const db = openDatabase({ path: dbPath })
    const store = new MemoryStore(db, { dir: join(dir, "memory") })
    await store.init()
    expect(await Bun.file(join(dir, "memory", "soul.md")).exists()).toBe(true)
    const first = store.save({ kind: "memory", content: "El usuario prefiere respuestas en español.", section: "preferencias" })
    const second = store.save({ kind: "memory", content: "El usuario prefiere respuestas en español.", section: "preferencias" })
    expect(second.id).toBe(first.id)
    expect(store.list({ kind: "memory" })).toHaveLength(1)
    expect(second.importance).toBeGreaterThan(first.importance)
    const file = await Bun.file(join(dir, "memory", "memory.md")).text()
    expect(file).toContain("prefiere respuestas en español")
    db.close()
  })

  test("sobrevive a un reinicio (nueva conexión y nuevo store)", async () => {
    const { dir, dbPath } = workspace()
    const memoryDir = join(dir, "memory")
    const db1 = openDatabase({ path: dbPath })
    const store1 = new MemoryStore(db1, { dir: memoryDir })
    await store1.init()
    store1.save({ kind: "memory", content: "El proyecto del usuario se llama L.U.N.E.S.", section: "proyectos", importance: 0.9 })
    db1.close()

    const db2 = openDatabase({ path: dbPath })
    const store2 = new MemoryStore(db2, { dir: memoryDir })
    await store2.init()
    const entries = store2.list({ kind: "memory" })
    expect(entries.map((entry) => entry.content)).toContain("El proyecto del usuario se llama L.U.N.E.S.")
    const result = retrieve(store2.list(), { query: "¿cómo se llama el proyecto?", tokenBudget: 500, halfLifeDays: 45, includeSoul: true })
    expect(result.entries.some((entry) => entry.content.includes("L.U.N.E.S."))).toBe(true)
    db2.close()
  })

  test("reimporta ediciones manuales del archivo", async () => {
    const { dir, dbPath } = workspace()
    const memoryDir = join(dir, "memory")
    const db = openDatabase({ path: dbPath })
    const store = new MemoryStore(db, { dir: memoryDir })
    await store.init()
    await Bun.write(join(memoryDir, "memory.md"), "# Memoria\n\n## manual\n- Usa PowerShell como shell principal.\n")
    const store2 = new MemoryStore(db, { dir: memoryDir })
    await store2.init()
    expect(store2.list({ kind: "memory" }).map((entry) => entry.content)).toContain("Usa PowerShell como shell principal.")
    db.close()
  })

  test("olvida, exporta e importa", async () => {
    const { dir, dbPath } = workspace()
    const db = openDatabase({ path: dbPath })
    const store = new MemoryStore(db, { dir: join(dir, "memory") })
    await store.init()
    store.save({ kind: "memory", content: "Dato efímero de prueba", section: "general" })
    const exported = store.export()
    expect(exported.entries).toHaveLength(1)
    expect(store.forget({ query: "efímero" })).toBe(1)
    expect(store.list({ kind: "memory" })).toHaveLength(0)
    expect(store.import({ entries: exported.entries })).toBe(1)
    db.close()
  })
})

describe("recuperación", () => {
  test("ordena por relevancia y respeta el presupuesto de tokens", () => {
    const base = {
      source: "test",
      createdAt: 0,
      updatedAt: Date.now(),
      lastAccessedAt: 0,
      accessCount: 0,
    }
    const entries = [
      { ...base, id: "1", kind: "memory" as const, section: "x", content: "El usuario programa en TypeScript y Bun.", importance: 0.5, hash: "a" },
      { ...base, id: "2", kind: "memory" as const, section: "x", content: "El usuario tiene un gato llamado Miso.", importance: 0.5, hash: "b" },
      { ...base, id: "3", kind: "soul" as const, section: "identidad", content: "Soy L.U.N.E.S., directa y precisa.", importance: 1, hash: "c" },
    ]
    const result = retrieve(entries, { query: "¿en qué lenguaje programo?", tokenBudget: 100, halfLifeDays: 45, includeSoul: true })
    expect(result.entries[0]!.hash).toBe("c")
    expect(result.entries[1]!.content).toContain("TypeScript")
    expect(formatMemoryBlock(result.entries)).toContain("## Alma")
    const tight = retrieve(entries, { query: "gato", tokenBudget: 12, halfLifeDays: 45, includeSoul: false })
    expect(tight.tokens).toBeLessThanOrEqual(16)
  })

  test("extrae candidatos de un turno", () => {
    const candidates = extractMemoryCandidates("Recuerda que prefiero Bun en vez de Node para scripts nuevos. También me llamo César.")
    expect(candidates.length).toBeGreaterThan(0)
    expect(candidates.some((candidate) => candidate.section === "identidad")).toBe(true)
  })

  test("extrae candidatos en inglés", () => {
    const candidates = extractMemoryCandidates(
      "Remember that the deploy uses Bun. I prefer Bun over Node for new scripts. My name is John.",
    )
    expect(candidates.some((candidate) => candidate.section === "general" && candidate.importance === 0.85)).toBe(true)
    expect(candidates.some((candidate) => candidate.section === "preferencias" && candidate.importance === 0.75)).toBe(true)
    expect(candidates.some((candidate) => candidate.section === "identidad" && candidate.importance === 0.9)).toBe(true)
    const project = extractMemoryCandidates("I use PowerShell daily for scripts.")
    expect(project.some((candidate) => candidate.section === "proyectos" && candidate.importance === 0.6)).toBe(true)
  })

  test("la extracción ignora preguntas, comandos, tareas de subagentes y secretos", () => {
    // Una pregunta que contiene «me llamo» no es un hecho (bug real observado).
    expect(extractMemoryCandidates("¿cómo me llamo?")).toEqual([])
    expect(extractMemoryCandidates("como me llamo?")).toEqual([])
    // Comandos slash y envoltorios de subagente nunca se minan.
    expect(extractMemoryCandidates("/swarm créame un juego donde siempre gane")).toEqual([])
    expect(extractMemoryCandidates("Tarea completa del usuario: créame un juego, quiero que siempre sea 3D")).toEqual([])
    expect(extractMemoryCandidates("Tu parte (subagente 1/3): recuerda que prefiero café")).toEqual([])
    // Pedidos puntuales («quiero que…», «…donde siempre») no son preferencias duraderas.
    expect(extractMemoryCandidates("Créame un juego y me lo dejas donde siempre")).toEqual([])
    expect(extractMemoryCandidates("Quiero que abras el bloc de notas")).toEqual([])
    // Secretos nunca se guardan.
    expect(extractMemoryCandidates("Recuerda que mi clave es sk-abcdef0123456789 para el proveedor")).toEqual([])
    // Lo explícito y declarativo sí pasa.
    const ok = extractMemoryCandidates("Recuerda que prefiero las respuestas cortas en español.")
    expect(ok.length).toBeGreaterThan(0)
    expect(ok[0]!.section).toBe("general")
    const identity = extractMemoryCandidates("Me llamo César David.")
    expect(identity.some((candidate) => candidate.section === "identidad")).toBe(true)
  })

  test("clasifica primero: gustos y reglas durables sí, tareas y proyecto efímero no", () => {
    // Gusto personal durable.
    const taste = classifyPromptForMemory("Odio las respuestas largas, prefiero listas cortas.")
    expect(taste.save).toBe(true)
    expect(taste.category).toBe("durable")
    // Regla propuesta por el usuario (permanente).
    const rule = classifyPromptForMemory("Nunca hagas commits sin pedírmelo antes.")
    expect(rule.save).toBe(true)
    const ruleCandidates = extractMemoryCandidates("Nunca hagas commits sin pedírmelo antes.")
    expect(ruleCandidates.some((candidate) => candidate.section === "reglas")).toBe(true)
    const conditional = classifyPromptForMemory("Siempre que crees un archivo, nómbralo en español.")
    expect(conditional.save).toBe(true)
    // Identidad durable.
    const identity = classifyPromptForMemory("Soy desarrollador web y vivo en Madrid.")
    expect(identity.save).toBe(true)
    expect(extractMemoryCandidates("Soy desarrollador web y vivo en Madrid.").some((c) => c.section === "identidad")).toBe(true)
    // Efímero de proyecto: una preferencia acotada al proyecto NO se guarda.
    expect(classifyPromptForMemory("En este proyecto prefiero tabs de 2 espacios.").save).toBe(false)
    expect(classifyPromptForMemory("Temporalmente usa el puerto 3000 en el server.").save).toBe(false)
    // Tarea puntual y pregunta: nada que guardar.
    expect(classifyPromptForMemory("Hazme un snake 3d y abre el bloc de notas").save).toBe(false)
    expect(classifyPromptForMemory("¿Prefieres café o té?").save).toBe(false)
    // Mixto: solo se extrae la frase durable, la tarea se descarta.
    const mixed = classifyPromptForMemory("Créame un juego de naves. Por cierto, recuerda que prefiero respuestas cortas.")
    expect(mixed.save).toBe(true)
    expect(mixed.category).toBe("mixed")
    expect(mixed.durableTexts).toHaveLength(1)
    expect(mixed.durableTexts[0]).toContain("prefiero respuestas cortas")
    const mixedCandidates = extractMemoryCandidates("Créame un juego de naves. Por cierto, recuerda que prefiero respuestas cortas.")
    expect(mixedCandidates).toHaveLength(1)
    expect(mixedCandidates[0]!.content).not.toContain("juego de naves")
  })

  test("la edad se guarda en cualquier forma y los intereses discretos también", () => {
    // Dígitos sin «años» y número en palabras: hechos de identidad durables.
    expect(classifyPromptForMemory("tengo 15").save).toBe(true)
    expect(classifyPromptForMemory("tengo quince años").save).toBe(true)
    expect(extractMemoryCandidates("tengo 15").some((candidate) => candidate.section === "identidad")).toBe(true)
    expect(extractMemoryCandidates("Cumplo quince este año.").some((candidate) => candidate.section === "identidad")).toBe(true)
    // Interés dicho de pasada, sin verbo de preferencia formal.
    expect(classifyPromptForMemory("Últimamente ando viciado al Factorio.").save).toBe(true)
    expect(extractMemoryCandidates("Últimamente ando viciado al Factorio.").some((candidate) => candidate.section === "intereses")).toBe(true)
    expect(extractMemoryCandidates("Mi juego favorito es el Hollow Knight.").some((candidate) => candidate.section === "intereses")).toBe(true)
    // Meta de aprendizaje en curso.
    expect(extractMemoryCandidates("Quiero aprender Rust este año.").some((candidate) => candidate.section === "objetivos")).toBe(true)
    // Regla con forma de prohibición.
    expect(classifyPromptForMemory("Nunca borres archivos sin avisarme.").save).toBe(true)
    expect(extractMemoryCandidates("Nunca borres archivos sin avisarme.").some((candidate) => candidate.section === "reglas")).toBe(true)
    // Saludos/triviales: nunca se minan.
    expect(classifyPromptForMemory("hola").save).toBe(false)
    expect(classifyPromptForMemory("vale, gracias").save).toBe(false)
    expect(extractMemoryCandidates("hola").length).toBe(0)
  })

  test("el perfil (identidad/reglas) se recupera siempre, aunque la consulta no solape", () => {
    const seat = {
      source: "test",
      createdAt: 0,
      updatedAt: Date.now(),
      lastAccessedAt: 0,
      accessCount: 0,
    }
    const entries = [
      { ...seat, id: "p1", kind: "memory" as const, section: "identidad", content: "El usuario tiene 15 años.", importance: 0.9, hash: "p1" },
      { ...seat, id: "p2", kind: "memory" as const, section: "general", content: "Receta de tortilla con cebolla.", importance: 0.5, hash: "p2" },
    ]
    const result = retrieve(entries, { query: "¿cuál es la receta de tortilla?", tokenBudget: 100, halfLifeDays: 45, includeSoul: false })
    expect(result.entries.map((entry) => entry.id)).toContain("p1")
    expect(formatMemoryBlock(result.entries)).toContain("## Perfil del usuario (siempre presente)")
    expect(formatMemoryBlock(result.entries)).toContain("El usuario tiene 15 años.")
  })

  test("consolidate poda la basura vieja y fusiona casi-duplicados", async () => {
    const { dir, dbPath } = workspace()
    const db = openDatabase({ path: dbPath })
    const store = new MemoryStore(db, { dir: join(dir, "memory") })
    await store.init()
    // Basura histórica tal cual entraba antes del clasificador.
    store.save({ kind: "memory", content: "Tarea completa del usuario: créame un juego de naves en 3d", section: "preferencias", source: "conversation" })
    store.save({ kind: "memory", content: "como me llamo?", section: "identidad", source: "conversation", importance: 0.9 })
    store.save({ kind: "memory", content: "Los pájaros deben ser grupos con esfera de cuerpo y ojos blancos.", section: "preferencias", source: "conversation" })
    // Duplicado de nombre por dos caminos (import salta el dedupe de save).
    store.import({
      entries: [
        { id: "x1", kind: "memory", section: "identidad", content: "El usuario se llama Cesar David Ciprian.", source: "agent", importance: 1, createdAt: 1, updatedAt: 2, lastAccessedAt: 0, accessCount: 0, hash: "x1hash" },
        { id: "x2", kind: "memory", section: "identidad", content: "me llamo Cesar David Ciprian", source: "conversation", importance: 0.95, createdAt: 1, updatedAt: 3, lastAccessedAt: 0, accessCount: 0, hash: "x2hash" },
      ] as never,
    })
    store.save({ kind: "memory", content: "Reglas de seguridad obligatorias: nunca entres en carpetas existentes de proyectos.", section: "preferencias", source: "agent", importance: 0.9 })
    const removed = consolidateMemories(store)
    const remaining = store.list({ kind: "memory" }).map((entry) => entry.content)
    expect(removed.length).toBeGreaterThanOrEqual(4)
    expect(remaining.some((content) => content.includes("Tarea completa"))).toBe(false)
    expect(remaining.some((content) => content === "como me llamo?")).toBe(false)
    expect(remaining.some((content) => content.includes("pájaros deben ser"))).toBe(false)
    expect(remaining.filter((content) => content.includes("Cesar David Ciprian"))).toHaveLength(1)
    expect(remaining.some((content) => content.includes("Reglas de seguridad"))).toBe(true)
    db.close()
  })

  test("save deduplica casi-duplicados por solape de palabras", async () => {
    const { dir, dbPath } = workspace()
    const db = openDatabase({ path: dbPath })
    const store = new MemoryStore(db, { dir: join(dir, "memory") })
    await store.init()
    const first = store.save({ kind: "memory", content: "El usuario se llama Cesar David Ciprian Nivar.", section: "identidad", importance: 0.9 })
    const second = store.save({ kind: "memory", content: "Cesar David Ciprian me llamo", section: "identidad", importance: 0.9 })
    expect(second.id).toBe(first.id)
    expect(store.list({ kind: "memory" })).toHaveLength(1)
    db.close()
  })

  test("hooks de inteligencia inyectan memoria y aprenden después del turno", async () => {
    const { dir, dbPath } = workspace()
    const db = openDatabase({ path: dbPath })
    const store = new MemoryStore(db, { dir: join(dir, "memory") })
    await store.init()
    const hooks = createMemoryHooks({ store, tokenBudget: 1000, halfLifeDays: 45, injectSoul: true })
    await hooks.afterTurn!({ sessionID: "s", prompt: "Recuerda que siempre uso pnpm en este proyecto.", response: "ok", messages: [] })
    const block = await hooks.systemPromptBlock!({ sessionID: "s", query: "¿qué gestor de paquetes uso?" })
    expect(block).toContain("pnpm")
    db.close()
  })

  test("herramientas de memoria", async () => {
    const { dir, dbPath } = workspace()
    const db = openDatabase({ path: dbPath })
    const store = new MemoryStore(db, { dir: join(dir, "memory") })
    await store.init()
    const tools = memoryTools(store)
    const save = tools.find((tool) => tool.id === "memory_save")!
    const search = tools.find((tool) => tool.id === "memory_search")!
    const ctx = { sessionID: "s", messageID: "m", directory: dir, abort: new AbortController().signal, agent: "build", askPermission: async () => true, progress: () => {} }
    await save.execute({ content: "El usuario vive en República Dominicana.", section: "identidad" }, ctx)
    const result = await search.execute({ query: "¿dónde vive?" }, ctx)
    expect(result.output).toContain("República Dominicana")
    db.close()
  })
})
