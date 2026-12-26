/** Relevance retrieval with recency decay, usage boost and a token budget. */
import type { MemoryEntry } from "@lunes/core"
import { estimateTokens } from "@lunes/core"

const STOPWORDS = new Set(
  "de la que el en y a los las un una unos unas por con para sin sobre entre cuando donde como mas pero sus le les me mi yo tu te se lo al del es son fue ser esta este esto eso esos esas hay muy también o u ni ya sí no of the and to in is it that with for on as at be this from or an by".split(
    /\s+/,
  ),
)

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9_]+/)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token))
}

export interface RetrievalOptions {
  query: string
  tokenBudget: number
  halfLifeDays: number
  includeSoul?: boolean
}

export interface RetrievalResult {
  entries: MemoryEntry[]
  tokens: number
  scores: Array<{ id: string; score: number; relevance: number }>
}

export function retrieve(entries: MemoryEntry[], options: RetrievalOptions): RetrievalResult {
  const queryTokens = tokenize(options.query)
  const querySet = new Set(queryTokens)
  const candidates = entries
  const documentTokens = candidates.map((entry) => new Set(tokenize(entry.content)))
  const documentFrequency = new Map<string, number>()
  for (const tokens of documentTokens) {
    for (const token of tokens) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1)
  }
  const total = candidates.length || 1
  const nowMs = Date.now()
  const halfLifeMs = options.halfLifeDays * 24 * 60 * 60 * 1000

  const scored = candidates.map((entry, index) => {
    const tokens = documentTokens[index]!
    let relevance = 0
    if (querySet.size > 0) {
      for (const token of querySet) {
        const exact = tokens.has(token)
        // Light stemming: "programo" matches "programa" via a shared stem.
        const stemmed = !exact && token.length >= 5 && [...tokens].some((candidate) => candidate.length >= 5 && (candidate.startsWith(token.slice(0, 5)) || token.startsWith(candidate.slice(0, 5))))
        if (!exact && !stemmed) continue
        const df = documentFrequency.get(token) ?? 1
        relevance += Math.log(1 + total / df)
      }
      relevance /= Math.sqrt(tokens.size || 1)
    }
    const ageMs = Math.max(0, nowMs - (entry.lastAccessedAt || entry.updatedAt))
    const recency = Math.exp((-Math.LN2 * ageMs) / halfLifeMs)
    const usage = Math.min(1, Math.log1p(entry.accessCount) / Math.log(4))
    const isSoul = entry.kind === "soul"
    // User-profile entries (identity + standing rules) are always relevant —
    // the model must know who the user is even when the query doesn't mention it
    // (Hermes-style always-injected USER profile). Boosted below soul, and exempt
    // from the zero-relevance skip in selection.
    const isProfile = entry.kind === "memory" && (entry.section === "identidad" || entry.section === "reglas")
    const score =
      (isSoul && options.includeSoul ? 10 : 0) +
      (isProfile ? 5 : 0) +
      relevance * 0.55 +
      entry.importance * 0.2 +
      recency * 0.15 +
      usage * 0.1
    return { entry, score, relevance }
  })

  scored.sort((a, b) => b.score - a.score)

  const selected: MemoryEntry[] = []
  const scores: RetrievalResult["scores"] = []
  let tokens = 0
  const seen = new Set<string>()
  for (const item of scored) {
    if (seen.has(item.entry.hash)) continue
    seen.add(item.entry.hash)
    const cost = estimateTokens(item.entry.content) + 4
    // The soul always fits; other entries respect the budget.
    if (item.entry.kind !== "soul" && tokens + cost > options.tokenBudget) continue
    const isProfile = item.entry.kind === "memory" && (item.entry.section === "identidad" || item.entry.section === "reglas")
    if (item.relevance === 0 && item.entry.kind !== "soul" && !isProfile && selected.length > 0) continue
    selected.push(item.entry)
    scores.push({ id: item.entry.id, score: item.score, relevance: item.relevance })
    tokens += cost
    if (tokens >= options.tokenBudget) break
  }
  return { entries: selected, tokens, scores }
}

export function formatMemoryBlock(entries: MemoryEntry[]): string {
  if (!entries.length) return ""
  const soul = entries.filter((entry) => entry.kind === "soul")
  const memory = entries.filter((entry) => entry.kind === "memory")
  const profile = memory.filter((entry) => entry.section === "identidad" || entry.section === "reglas")
  const episodic = memory.filter((entry) => entry.section !== "identidad" && entry.section !== "reglas")
  const parts: string[] = []
  if (soul.length) parts.push(`## Alma\n${soul.map((entry) => entry.content).join("\n")}`)
  if (profile.length) parts.push(`## Perfil del usuario (siempre presente)\n${profile.map((entry) => `- ${entry.content}`).join("\n")}`)
  if (episodic.length) parts.push(`## Memoria relevante\n${episodic.map((entry) => `- ${entry.content}`).join("\n")}`)
  return parts.join("\n\n")
}
