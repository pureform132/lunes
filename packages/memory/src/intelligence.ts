/** Agent-facing memory tools and the intelligence hooks used by the runtime. */
import type { ToolDefinition } from "@lunes/core"
import type { IntelligenceHooks, MemoryClassification, MemoryEntry } from "@lunes/core"
import type { MemoryStore } from "./store"
import { formatMemoryBlock, retrieve } from "./retrieval"

const SECRET_RE = /\bsk-[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{10,}|gh[pousr]_[A-Za-z0-9]{10,}|Bearer\s+\S+/i

export function memoryTools(store: MemoryStore): ToolDefinition[] {
  return [
    {
      id: "memory_save",
      description:
        "Guarda un hecho duradero sobre el usuario o el proyecto en la memoria persistente. Úsalo cuando el usuario exprese una preferencia, corrección o dato estable.",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "Hecho a recordar, en una frase autocontenida." },
          section: { type: "string", description: "Categoría: identidad, preferencias, proyectos, correcciones, entorno." },
          importance: { type: "number", description: "0-1; cuán importante es recordarlo." },
        },
        required: ["content"],
      },
      execute: async (input) => {
        // Nunca archivar secretos (Hermes scrub-everything-to-provider): si huele
        // a credencial, no se guarda — ni siquiera en memoria "del agente".
        if (SECRET_RE.test(String(input.content ?? ""))) {
          return { output: "No guardo secretos ni credenciales en memoria.", title: "memory_save" }
        }
        const entry = store.save({
          kind: "memory",
          content: String(input.content),
          section: input.section ? String(input.section) : "general",
          importance: typeof input.importance === "number" ? input.importance : 0.6,
          source: "agent",
        })
        return { output: `Memoria guardada (${entry.id}).`, title: "memory_save" }
      },
    },
    {
      id: "memory_search",
      description: "Busca en la memoria persistente por relevancia.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Qué recordar, en lenguaje natural." },
          limit: { type: "number", description: "Máximo de entradas." },
        },
        required: ["query"],
      },
      execute: async (input) => {
        const entries = store.list({ kind: "memory" })
        const result = retrieve(entries, {
          query: String(input.query),
          tokenBudget: 4000,
          halfLifeDays: 45,
          includeSoul: false,
        })
        const limit = typeof input.limit === "number" ? input.limit : 10
        const selected = result.entries.slice(0, limit)
        store.markAccessed(selected)
        return {
          output: selected.length ? selected.map((entry) => `- [${entry.section}] ${entry.content}`).join("\n") : "Sin recuerdos relevantes.",
          title: "memory_search",
        }
      },
    },
    {
      id: "memory_forget",
      description: "Olvida entradas de memoria que coincidan con una consulta o un id.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Texto a olvidar." },
          id: { type: "string", description: "Id exacto de la entrada." },
        },
      },
      execute: async (input) => {
        const removed = store.forget({ id: input.id ? String(input.id) : undefined, query: input.query ? String(input.query) : undefined })
        return { output: `Entradas olvidadas: ${removed}.`, title: "memory_forget" }
      },
    },
  ]
}

/**
 * Heuristic extraction of durable facts from a user turn (deterministic, cheap).
 *
 * Pipeline: classify FIRST (`classifyPromptForMemory`, called by the runtime
 * before the request is analyzed), then extract only from durable sentences.
 *
 * Quality bar (only important, durable facts survive):
 * - Slash commands and swarm/subagent wrapper prompts are never mined: a task
 *   ("créame un juego", "organiza mi carpeta", "Tarea completa del usuario: …")
 *   is not a fact about the user.
 * - Questions are never facts ("¿cómo me llamo?" matched `me llamo` before).
 * - Loose triggers that fired on ordinary requests (`siempre`, `quiero que`,
 *   bare `soy`/`i am`, bare `uso` mid-sentence) were removed; what remains is
 *   explicit: remember-imperatives, stated preferences, identity statements,
 *   named projects and corrections.
 * - Anything that looks like a secret is dropped.
 */
const splitSentences = (text: string): string[] =>
  text.split(/(?<=[.!?\n])\s+/).map((sentence) => sentence.trim()).filter(Boolean)

const AGE_WORDS_ES = "doce|trece|catorce|quince|dieciséis|diecisiete|dieciocho|diecinueve|veinte|veintiuno|veintidós|veintitrés|veinticuatro|veinticinco|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa"
const AGE_WORDS_EN = "twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety"

/** Strong durable signals (remember-imperatives, name, standing rules, hard identity facts): +2 each. */
const DURABLE_STRONG: RegExp[] = [
  /\b(recuerda|memoriza|no olvides|ten en cuenta|ten presente|apúntate|guarda esto|remember|keep in mind|don't forget|do not forget|from now on|a partir de ahora|desde ahora)\b/i,
  /\b(me llamo|mi nombre es|llámame|llamame|my name is|call me)\b/i,
  /\b(la regla es|mi regla|nunca hagas|no vuelvas a|don't ever|never do|siempre que|whenever you)\b/i,
  // Edad: con dígitos (con o sin «años») o en palabras — «tengo 15» ES un hecho durable.
  new RegExp(`\\b(tengo|cumplo)\\s+(\\d{1,3}|${AGE_WORDS_ES})\\b`, "i"),
  new RegExp(`\\bi(?:'m| am)\\s+(\\d{1,3}|${AGE_WORDS_EN})\\b`, "i"),
  /\b(vivo en|i live in|mi (perro|gato|mascota) se llama|mi cumpleaños es|my (dog|cat|pet) is called|my birthday is)\b/i,
]
/** Soft durable signals (taste, identity, habits): +1 each. */
const DURABLE_SOFT: RegExp[] = [
  /\b(me gusta|me gustan|me encanta|me apetece|prefiero|odio|detesto|no me gusta|no me gustan|i like|i love|i prefer|i hate)\b/i,
  /\bsoy\b[^.!?]{0,40}\b(desarrollador\w*|programador\w*|diseñador\w*|ingeniero\w*|estudiante\w*|profesor\w*|freelance|autónomo|emprendedor\w*|médico|abogado|arquitecto\w*)\b/i,
  /\bi am (a|an)\s+(developer|programmer|designer|engineer|student|teacher|freelancer|doctor|lawyer|architect)\b/i,
  // Intereses expresados sin formalidad («ando viciado a…», «me flipa…», «mi juego favorito es…»).
  /\b(me flipa|me mola|ando\b[^.!?]{0,40}\b(viciado|viciada|enganchado|enganchada|jugando)\b|estoy (viciado|viciada|enganchado|enganchada)|no paro de|fan de|mi (juego|serie|película|pelicula|anime|libro|deporte|comida) favorit[oa]\b|hooked on|addicted to|can't stop playing)\b/i,
  // Metas y aprendizaje en curso (durables, no tareas puntuales).
  /\b(quiero ser|quiero aprender|mi objetivo es|mi meta es|estoy aprendiendo|mi sueño es|my goal is|i want to learn|i'm learning)\b/i,
  // Reglas permanentes con forma de prohibición («nunca borres…», «no sobrescribas…»).
  /\b(nunca|no)\s+(hagas|borres|borrar|sobrescribas|sobreescribas|entres|muevas|modifiques|elimines|toques|vuelvas|uses|digas)\w*\b/i,
  /\breglas? (de seguridad|obligatorias|del usuario|mías|mias)\b/i,
  /\bmi (editor|ide|shell|terminal|sistema operativo|so|portátil|ordenador|pc|teclado) es\b|\bmy (editor|shell|terminal|operating system) is\b/i,
  /^(yo\s+)?(uso|utilizo|trabajo con)\b/i,
  /^i (use|am using|work with)\b/i,
  /\b(por defecto|by default)\b/i,
  /\b(mi proyecto|la app se llama|el proyecto se llama|the app is called|my project is called)\b/i,
]
/** Ephemeral signals: task imperatives, project-scoped, time-bound, questions. */
const EPHEMERAL_STRONG: RegExp[] = [
  /\b(en este proyecto|para este proyecto|en esta app|en esta aplicación|en este repo|temporalmente|por ahora|solo por hoy|esta vez|de momento|for this project|for now|temporarily|just for)\b/i,
]
const EPHEMERAL_SOFT: RegExp[] = [
  /^(haz|hazme|crea|créame|crea|genera|generame|diseña|diseñame|escribe|implementa|arregla|corrige|depura|organiza|ordena|abre|ábreme|abreme|cierra|busca|búscame|descarga|instala|configura|actualiza|elimina|borra|mueve|convierte|traduce|explica|resume|analiza|compara|lista|muestra|pon|quita|añade|agrega|modifica|cambia|renombra|exporta|importa|ejecuta|lanza|arranca)(me|te|se|lo|la|le|les|las|los)?\b/i,
  /\b(quiero|necesito|hay que|tengo que) que\b/i,
  /\b(hoy|ahora mismo|esta semana|este fin de semana|en un rato|right now|today|this week)\b/i,
  /[\w./\\-]+\.(?:ts|tsx|js|jsx|html|css|json|md|py|rs|go|png|jpe?g|gif|mp3|mp4)\b/i,
]
const QUESTION_RE = /^(¿|cómo|cómo|quién|qué|cuál|dónde|cuándo|por qué|para qué|how|what|who|where|when|why)\b/i

function scoreSentence(sentence: string): { durable: number; ephemeral: number } {
  let durable = 0
  let ephemeral = 0
  for (const re of DURABLE_STRONG) if (re.test(sentence)) durable += 2
  for (const re of DURABLE_SOFT) if (re.test(sentence)) durable++
  for (const re of EPHEMERAL_STRONG) if (re.test(sentence)) ephemeral += 2
  for (const re of EPHEMERAL_SOFT) if (re.test(sentence)) ephemeral++
  if (sentence.endsWith("?") || QUESTION_RE.test(sentence)) ephemeral += 2
  return { durable, ephemeral }
}

/**
 * FIRST-LINE classification of a prompt (runs before the request is analyzed):
 * - "durable": the user states a taste, a standing rule or an identity fact.
 * - "ephemeral": a task, a question, or project-scoped/one-off material.
 * - "mixed": both; only the durable sentences are mined.
 * A sentence is durable when it has durable signal and is not outweighed by
 * ephemeral signal (strong durable, or any durable signal with zero ephemeral).
 */
export function classifyPromptForMemory(prompt: string): MemoryClassification {
  const trimmed = prompt.trim()
  const ephemeral: MemoryClassification = { save: false, category: "ephemeral", durableTexts: [] }
  if (!trimmed || trimmed.startsWith("/")) return ephemeral
  if (/tarea completa del usuario:/i.test(trimmed) || /tu parte \(subagente/i.test(trimmed)) return ephemeral
  // Gate de prompts triviales (idea de Hermes): saludos/acks sin señal semántica
  // no se minan ni disparan recuperación que desvíe la respuesta.
  if (/^(hola|hey|buenas|gracias|vale|ok|okay|sure|sí|si|no|genial|perfecto|entendido|hello|hi|thanks|thank you|cool|nice|great|done|continue|continúa|sigue|yo|sup|yep|nope|yeah|nah|lgtm)[\s!?.:;,¡!¿?]*$/i.test(trimmed)) return ephemeral
  const sentences = splitSentences(trimmed)
  const durableTexts: string[] = []
  for (const sentence of sentences) {
    const { durable, ephemeral: eph } = scoreSentence(sentence)
    if (durable > 0 && durable >= eph && (durable >= 2 || eph === 0)) durableTexts.push(sentence)
  }
  if (!durableTexts.length) return ephemeral
  return {
    save: true,
    category: durableTexts.length === sentences.length ? "durable" : "mixed",
    durableTexts,
  }
}

export function extractMemoryCandidates(
  prompt: string,
  classification?: MemoryClassification,
): Array<{ content: string; section: string; importance: number }> {
  const trimmed = prompt.trim()
  if (!trimmed || trimmed.startsWith("/")) return []
  if (/tarea completa del usuario:/i.test(trimmed) || /tu parte \(subagente/i.test(trimmed)) return []
  // Gate: only sentences classified as durable user facts are mined. A task
  // ("créame un juego donde siempre…") or project-scoped chatter never reaches patterns.
  const sentences = (classification ?? classifyPromptForMemory(trimmed)).durableTexts
  const candidates: Array<{ content: string; section: string; importance: number }> = []
  const patterns: Array<{ regex: RegExp; section: string; importance: number }> = [
    { regex: /\b(no,? (es|era|así)|te equivocaste|incorrecto|en realidad es)\b/i, section: "correcciones", importance: 0.9 },
    { regex: /\b(nunca hagas|no vuelvas a|la regla es|mi regla|siempre que|never do|don't ever)\b|\b(nunca|no)\s+(hagas|borres|borrar|sobrescribas|sobreescribas|entres|muevas|modifiques|elimines|toques|vuelvas|uses|digas)\w*\b|\breglas? (de seguridad|obligatorias|del usuario)\b/i, section: "reglas", importance: 0.85 },
    { regex: /\b(recuerda|memoriza|no olvides|ten en cuenta|desde ahora|a partir de ahora)\b/i, section: "general", importance: 0.85 },
    { regex: /\b(me llamo|mi nombre es)\b/i, section: "identidad", importance: 0.9 },
    { regex: /\bsoy\b[^.!?]{0,40}\b(desarrollador\w*|programador\w*|diseñador\w*|ingeniero\w*|estudiante\w*|profesor\w*|freelance|autónomo|emprendedor\w*|médico|abogado|arquitecto\w*)\b/i, section: "identidad", importance: 0.8 },
    { regex: /\bi am (a|an)\s+(developer|programmer|designer|engineer|student|teacher|freelancer|doctor|lawyer|architect)\b/i, section: "identidad", importance: 0.8 },
    { regex: new RegExp(`\\b(tengo|cumplo)\\s+(\\d{1,3}|${AGE_WORDS_ES})\\b`, "i"), section: "identidad", importance: 0.9 },
    { regex: new RegExp(`\\bi(?:'m| am)\\s+(\\d{1,3}|${AGE_WORDS_EN})\\b`, "i"), section: "identidad", importance: 0.9 },
    { regex: /\b(vivo en|tengo \d{1,3} años|mi cumpleaños|i live in)\b/i, section: "identidad", importance: 0.75 },
    { regex: /\bmi (editor|ide|shell|terminal|sistema operativo|so) es\b|\bmy (editor|shell|terminal|operating system) is\b/i, section: "entorno", importance: 0.7 },
    { regex: /\b(prefiero|me gusta|me gustan|me encanta|odio|detesto|no me gusta|por defecto)\b/i, section: "preferencias", importance: 0.75 },
    { regex: /\b(me flipa|me mola|ando\b[^.!?]{0,40}\b(viciado|viciada|enganchado|enganchada|jugando)\b|estoy (viciado|viciada|enganchado|enganchada)|no paro de|fan de|mi (juego|serie|película|pelicula|anime|libro|deporte|comida) favorit[oa]\b|hooked on|addicted to|can't stop playing)\b/i, section: "intereses", importance: 0.6 },
    { regex: /\b(quiero ser|quiero aprender|mi objetivo es|mi meta es|estoy aprendiendo|mi sueño es|my goal is|i want to learn|i'm learning)\b/i, section: "objetivos", importance: 0.65 },
    { regex: /\b(mi proyecto|estoy trabajando en|la app se llama|el proyecto se llama)\b/i, section: "proyectos", importance: 0.6 },
    { regex: /^(yo\s+)?(uso|utilizo|trabajo con)\b/i, section: "proyectos", importance: 0.6 },
    { regex: /\b(remember|keep in mind|don't forget|from now on)\b/i, section: "general", importance: 0.85 },
    { regex: /\b(i prefer|i like|i love|i hate|by default)\b/i, section: "preferencias", importance: 0.75 },
    { regex: /\b(my name is)\b/i, section: "identidad", importance: 0.9 },
    { regex: /\b(my project|i'm working on)\b/i, section: "proyectos", importance: 0.6 },
    { regex: /^i (use|am using|work with)\b/i, section: "proyectos", importance: 0.6 },
  ]
  for (const sentence of sentences) {
    // ≥8: identidades cortas («tengo 15») también son hechos durables.
    if (sentence.length < 8 || sentence.length > 400) continue
    // Una pregunta nunca es un hecho durable (el clasificador ya las marca efímeras).
    if (sentence.endsWith("?") || QUESTION_RE.test(sentence)) continue
    if (SECRET_RE.test(sentence)) continue
    // Una frase puede traer dos hechos («tengo 15 años y ando viciado al baloncesto»):
    // se recoge el primer match y, como mucho, un segundo de sección «hecho»
    // (identidad/intereses/objetivos/reglas), nunca un duplicado genérico.
    const sectionsUsed = new Set<string>()
    for (const pattern of patterns) {
      if (sectionsUsed.has(pattern.section)) continue
      if (sectionsUsed.size >= 1 && !["identidad", "reglas", "intereses", "objetivos"].includes(pattern.section)) continue
      if (pattern.regex.test(sentence)) {
        candidates.push({ content: sentence.replace(/\s+/g, " "), section: pattern.section, importance: pattern.importance })
        sectionsUsed.add(pattern.section)
        if (sectionsUsed.size >= 2) break
      }
    }
    if (candidates.length >= 3) break
  }
  return candidates
}

/**
 * Baseline junk predicate for consolidation (Hermes-style periodic memory review):
 * slash tasks, subagent wrappers and question-shaped "facts" are always junk;
 * conversation-extracted entries are additionally junk when the CURRENT
 * classifier says they carry no durable fact. Agent/manual entries the user or
 * the agent deliberately saved keep the shape-only rules.
 */
export function isJunkMemoryEntry(entry: MemoryEntry): boolean {
  const content = entry.content.trim()
  if (!content || content.startsWith("/") || content.endsWith("?")) return true
  if (/tarea completa del usuario:/i.test(content) || /tu parte \(subagente/i.test(content)) return true
  if (entry.source !== "conversation") return false
  return !classifyPromptForMemory(content).save
}

/** Run one consolidation pass over the store; returns removed entry ids. */
export function consolidateMemories(store: MemoryStore): string[] {
  return store.consolidate(isJunkMemoryEntry)
}

export interface MemoryHookOptions {
  store: MemoryStore
  tokenBudget: number
  halfLifeDays: number
  injectSoul: boolean
  onLearned?: (info: { content: string; section: string }) => void
}

export function createMemoryHooks(options: MemoryHookOptions): IntelligenceHooks {
  const { store } = options
  // Limpieza de arranque (una pasada): la basura vieja no debe seguir ocupando
  // el prompt. Nunca puede romper el arranque.
  try {
    consolidateMemories(store)
  } catch {
    /* consolidación best-effort */
  }
  return {
    classifyPrompt: (prompt) => classifyPromptForMemory(prompt),
    systemPromptBlock: async ({ query }) => {
      const entries = store.list()
      const result = retrieve(entries, {
        query,
        tokenBudget: options.tokenBudget,
        halfLifeDays: options.halfLifeDays,
        includeSoul: options.injectSoul,
      })
      // Perfil siempre presente: identidad y reglas del usuario se inyectan
      // aunque la consulta no solape (el modelo siempre sabe quién es y qué
      // reglas tiene; la recuperación episódica rellena el resto del presupuesto).
      const profile = entries
        .filter((entry) => entry.kind === "memory" && (entry.section === "identidad" || entry.section === "reglas") && entry.importance >= 0.75)
        .filter((entry) => !result.entries.some((hit) => hit.id === entry.id))
        .slice(0, 12)
      const merged = [...profile, ...result.entries]
      store.markAccessed(merged.filter((entry) => entry.kind === "memory"))
      return formatMemoryBlock(merged)
    },
    afterTurn: async ({ prompt, memoryClass }) => {
      const classification = memoryClass ?? classifyPromptForMemory(prompt)
      if (!classification.save) return
      for (const candidate of extractMemoryCandidates(prompt, classification)) {
        store.save({
          kind: "memory",
          content: candidate.content,
          section: candidate.section,
          importance: candidate.importance,
          source: "conversation",
        })
        options.onLearned?.({ content: candidate.content, section: candidate.section })
      }
    },
  }
}
