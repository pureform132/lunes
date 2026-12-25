/**
 * `/swarm`: split one task across several specialized subagents.
 * Hard limits enforced everywhere: at most 15 subagents and at most 5
 * running at the same time.
 */
export const MAX_SWARM_SUBAGENTS = 15
export const MAX_SWARM_CONCURRENCY = 5

export interface SwarmSubtask {
  title: string
  /** Specialized role the orchestrator invented for this subtask. */
  role: string
  /** Base agent used as the starting point: "general" (full tools) or "explore" (read-only). */
  agent: "general" | "explore"
  /** Self-contained instructions for the subagent. */
  prompt: string
}

export interface SwarmPlan {
  strategy: string
  subtasks: SwarmSubtask[]
}

export function clampSwarmCount(count: unknown, max = MAX_SWARM_SUBAGENTS): number {
  const value = Number(count)
  if (!Number.isFinite(value) || value <= 0) return max
  return Math.max(1, Math.min(max, Math.floor(value)))
}

export function clampSwarmConcurrency(value: unknown, max = MAX_SWARM_CONCURRENCY): number {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return max
  return Math.max(1, Math.min(max, Math.floor(num)))
}

function stripFences(text: string): string {
  return text.replace(/```(?:json|javascript|js)?/gi, "").replace(/```/g, "")
}

function extractJson(text: string): unknown {
  const cleaned = stripFences(text).trim()
  const candidates: string[] = [cleaned]
  const firstBrace = cleaned.indexOf("{")
  const lastBrace = cleaned.lastIndexOf("}")
  if (firstBrace >= 0 && lastBrace > firstBrace) candidates.push(cleaned.slice(firstBrace, lastBrace + 1))
  const firstBracket = cleaned.indexOf("[")
  const lastBracket = cleaned.lastIndexOf("]")
  if (firstBracket >= 0 && lastBracket > firstBracket) candidates.push(cleaned.slice(firstBracket, lastBracket + 1))
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate)
    } catch {
      // try a lenient variant: trailing commas
      try {
        return JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1"))
      } catch {
        // continue
      }
    }
  }
  return undefined
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : value === undefined || value === null ? "" : String(value).trim()
}

/**
 * Parse the planner's answer into a normalized plan. Accepts
 * `{ "subtasks": [...] }`, `{ "tasks": [...] }`, `{ "plan": { "tasks": [...] } }`
 * or a bare array; items may be strings or objects with
 * title/name/description, prompt/instructions/task, role/expert/specialty and
 * agent. Never returns more than `max` (15) subtasks.
 */
export function parseSwarmPlan(text: string, max = MAX_SWARM_SUBAGENTS): SwarmPlan {
  const parsed = extractJson(text)
  let strategy = ""
  let rawList: unknown[] = []
  if (Array.isArray(parsed)) {
    rawList = parsed
  } else if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>
    strategy = asString(record.strategy ?? record.approach ?? record.summary)
    const nested = record.plan && typeof record.plan === "object" ? (record.plan as Record<string, unknown>) : undefined
    for (const key of ["subtasks", "tasks", "steps", "subagents", "items"]) {
      if (Array.isArray(record[key])) {
        rawList = record[key] as unknown[]
        break
      }
    }
    if (!rawList.length && nested) {
      for (const key of ["subtasks", "tasks", "steps", "subagents", "items"]) {
        if (Array.isArray(nested[key])) {
          rawList = nested[key] as unknown[]
          break
        }
      }
    }
  }
  const subtasks: SwarmSubtask[] = []
  for (const entry of rawList) {
    if (subtasks.length >= max) break
    if (typeof entry === "string") {
      const textValue = entry.trim()
      if (!textValue) continue
      subtasks.push({ title: textValue.split(/\r?\n/)[0]!.slice(0, 60), role: textValue.split(/\r?\n/)[0]!.slice(0, 60), agent: "general", prompt: textValue })
      continue
    }
    if (!entry || typeof entry !== "object") continue
    const record = entry as Record<string, unknown>
    const title = asString(record.title ?? record.name ?? record.task ?? record.tag ?? record.description)
    const prompt = asString(record.prompt ?? record.instructions ?? record.task ?? record.description ?? record.title)
    if (!prompt) continue
    const role = asString(record.role ?? record.expert ?? record.specialty ?? record.profile ?? title) || title || "especialista"
    const agentRaw = asString(record.agent ?? record.mode ?? record.kind).toLowerCase()
    const agent: SwarmSubtask["agent"] = agentRaw === "explore" || agentRaw === "explorar" || agentRaw === "readonly" ? "explore" : "general"
    subtasks.push({
      title: title || prompt.split(/\r?\n/)[0]!.slice(0, 60),
      role,
      agent,
      prompt,
    })
  }
  return { strategy, subtasks: subtasks.slice(0, max) }
}

/** Run `tasks` with at most `concurrency` in flight, preserving result order. */
export async function runWithConcurrency<T, R>(
  tasks: T[],
  concurrency: number,
  worker: (task: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(tasks.length)
  const limit = Math.max(1, Math.min(tasks.length || 1, Math.floor(concurrency) || 1))
  let next = 0
  const runners = Array.from({ length: limit }, async () => {
    while (true) {
      const index = next++
      if (index >= tasks.length) return
      results[index] = await worker(tasks[index]!, index)
    }
  })
  await Promise.all(runners)
  return results
}
