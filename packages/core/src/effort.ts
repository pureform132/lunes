/**
 * Reasoning effort ("effort" / "variants" in the v2.5.1 reference): how much
 * thinking the model is asked to spend before answering. The values are sent to
 * OpenAI-compatible providers as `reasoning_effort`, mapped per provider when
 * one of them uses a different vocabulary (e.g. Google's `xhigh`).
 */
export type ReasoningEffort = "minimal" | "low" | "medium" | "high" | "max"

export interface EffortLevelInfo {
  id: ReasoningEffort
  /** Spanish label shown in the TUI / desktop. */
  label: string
  /** Short label for chips and status bars. */
  short: string
  description: string
}

export const REASONING_EFFORTS: EffortLevelInfo[] = [
  { id: "minimal", label: "Mínimo", short: "mín", description: "Razonamiento mínimo: respuestas rápidas para tareas simples." },
  { id: "low", label: "Bajo", short: "bajo", description: "Poco razonamiento: rápido, con algo de análisis." },
  { id: "medium", label: "Medio", short: "medio", description: "Equilibrio entre velocidad y profundidad." },
  { id: "high", label: "Alto", short: "alto", description: "Razonamiento profundo para tareas complejas." },
  { id: "max", label: "Máximo", short: "máx", description: "El máximo esfuerzo de razonamiento que admita el modelo." },
]

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === "string" && REASONING_EFFORTS.some((entry) => entry.id === value)
}

/** Human label ("por defecto" when no explicit effort is set). */
export function effortLabel(value?: ReasoningEffort | null): string {
  if (!value) return "por defecto"
  return REASONING_EFFORTS.find((entry) => entry.id === value)?.label ?? value
}

export function effortShortLabel(value?: ReasoningEffort | null): string {
  if (!value) return "def"
  return REASONING_EFFORTS.find((entry) => entry.id === value)?.short ?? value
}

/**
 * Map a L.U.N.E.S. effort level to the value accepted by a provider.
 * - Google (Gemini OpenAI-compatible): accepts minimal/low/medium/high/xhigh; `max` → `xhigh`.
 * - NVIDIA NIM: common OpenAI values; `max` → `high`.
 * - SubQ: accepts minimal/low/medium/high/max (and xhigh); sent as-is.
 */
export function effortForProvider(provider: { id?: string; baseURL?: string }, effort: ReasoningEffort): string {
  const baseURL = provider.baseURL ?? ""
  const isGoogle = /googleapis\.com/i.test(baseURL) || provider.id === "google"
  if (isGoogle) return effort === "max" ? "xhigh" : effort
  const isNvidia = /integrate\.api\.nvidia\.com/i.test(baseURL) || provider.id === "nvidia"
  if (isNvidia) return effort === "max" ? "high" : effort
  return effort
}
