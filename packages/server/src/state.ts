/** Runtime state for a server process: active runs and pending approvals. */
import type { EventBus, PermissionRequest } from "@lunes/core"
import { id, now } from "@lunes/core"

export interface RunRecord {
  runID: string
  sessionID: string
  startedAt: number
}

export class RunManager {
  private readonly runs = new Map<string, { controller: AbortController; sessionID: string; startedAt: number }>()

  constructor(private readonly bus?: EventBus) {}

  start(sessionID: string, task: (signal: AbortSignal) => Promise<unknown>): string {
    const runID = id("run")
    const controller = new AbortController()
    this.runs.set(runID, { controller, sessionID, startedAt: now() })
    this.bus?.emit("run.started", { runID, sessionID })
    void task(controller.signal)
      .catch((error: unknown) => {
        this.bus?.emit("run.error", { runID, sessionID, error: error instanceof Error ? error.message : String(error) })
      })
      .finally(() => {
        this.runs.delete(runID)
        this.bus?.emit("run.finished", { runID, sessionID })
      })
    return runID
  }

  abort(runID: string): boolean {
    const run = this.runs.get(runID)
    if (!run) return false
    run.controller.abort()
    return true
  }

  abortSession(sessionID: string): number {
    let count = 0
    for (const run of this.runs.values()) {
      if (run.sessionID === sessionID) {
        run.controller.abort()
        count++
      }
    }
    return count
  }

  list(): RunRecord[] {
    return [...this.runs.entries()].map(([runID, run]) => ({ runID, sessionID: run.sessionID, startedAt: run.startedAt }))
  }
}

interface PendingApproval {
  request: PermissionRequest
  resolve: (approved: boolean | "always") => void
  timer: ReturnType<typeof setTimeout>
}

/** Bridges agent permission prompts to the UI over the event bus. */
export class ApprovalBroker {
  private readonly pending = new Map<string, PendingApproval>()

  constructor(
    private readonly bus?: EventBus,
    private readonly timeoutMs = 120_000,
  ) {}

  ask = (request: PermissionRequest): Promise<boolean | "always"> => {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(request.id)
        this.bus?.emit("permission.timeout", request as unknown as Record<string, unknown>)
        resolve(false)
      }, this.timeoutMs)
      this.pending.set(request.id, { request, resolve, timer })
      this.bus?.emit("permission.request", request as unknown as Record<string, unknown>)
    })
  }

  decide(requestID: string, approved: boolean): boolean {
    const entry = this.pending.get(requestID)
    if (!entry) return false
    clearTimeout(entry.timer)
    this.pending.delete(requestID)
    entry.resolve(approved ? "always" : false)
    this.bus?.emit("permission.decided", { ...entry.request, approved } as unknown as Record<string, unknown>)
    return true
  }

  list(): PermissionRequest[] {
    return [...this.pending.values()].map((entry) => entry.request)
  }
}

export interface PendingQuestion {
  id: string
  question: string
  options?: string[]
  sessionID: string
  messageID: string
  createdAt: number
}

interface QuestionEntry extends PendingQuestion {
  resolve: (answer: string | undefined) => void
  timer: ReturnType<typeof setTimeout>
}

/** Interactive question bridge: the `question` tool asks the user through SSE. */
export class QuestionBroker {
  private readonly pending = new Map<string, QuestionEntry>()

  constructor(
    private readonly bus?: EventBus,
    private readonly timeoutMs = 300_000,
  ) {}

  ask = (info: { question: string; options?: string[]; sessionID: string; messageID: string }): Promise<string | undefined> => {
    return new Promise((resolve) => {
      const requestID = id("qst")
      const createdAt = now()
      const timer = setTimeout(() => {
        this.pending.delete(requestID)
        this.bus?.emit("question.timeout", { id: requestID, sessionID: info.sessionID })
        resolve(undefined)
      }, this.timeoutMs)
      this.pending.set(requestID, { id: requestID, ...info, createdAt, resolve, timer })
      this.bus?.emit("question.request", { id: requestID, ...info, createdAt })
    })
  }

  answer(requestID: string, answer: string): boolean {
    const entry = this.pending.get(requestID)
    if (!entry) return false
    clearTimeout(entry.timer)
    this.pending.delete(requestID)
    entry.resolve(answer)
    this.bus?.emit("question.answered", { id: requestID, sessionID: entry.sessionID, answer })
    return true
  }

  list(): PendingQuestion[] {
    return [...this.pending.values()].map(({ resolve: _resolve, timer: _timer, ...rest }) => rest)
  }
}
