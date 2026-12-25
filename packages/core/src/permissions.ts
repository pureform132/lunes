/**
 * Permission engine: per tool, per pattern, allow / ask / deny, plus a
 * session permission mode (ask / intermediate / full).
 * First matching rule wins; an unmatched pattern under a rule list falls back
 * to "ask" so a broad allow can never be reached by accident.
 */
import type {
  PermissionAction,
  PermissionEntry,
  PermissionMode,
  PermissionModeInfo,
  PermissionRequest,
  PermissionsConfig,
} from "./types"
import { id, matchCommandPattern, now, splitShellSegments } from "./util"

export const READ_ONLY_TOOLS = [
  "read",
  "glob",
  "grep",
  "list",
  "webfetch",
  "websearch",
  "memory_search",
  "skill_list",
  "skill_load",
  "kanban_list",
  "adia_read",
  "todo_read",
  "question",
  "tool_search",
  "vcs_status",
  "vcs_diff",
  "vcs_log",
]

export const PERMISSION_MODES: PermissionModeInfo[] = [
  {
    id: "ask",
    label: "Preguntar siempre",
    description: "Pide confirmación en cada acción que no sea de solo lectura.",
  },
  {
    id: "intermediate",
    label: "Intermedio (solo los peligrosos)",
    description: "Lecturas, ediciones y comandos normales se ejecutan; lo peligroso o externo pide confirmación.",
  },
  {
    id: "full",
    label: "Completos",
    description: "Acceso completo: nunca pide confirmación (incluye comandos destructivos).",
  },
]

export type PermissionAsker = (request: PermissionRequest) => Promise<boolean | "always">

export interface PermissionCheckInput {
  sessionID: string
  tool: string
  /** File path, command line, URL, or "*" for tools without a variable input. */
  pattern: string
  description: string
}

export class PermissionDeniedError extends Error {
  constructor(
    readonly request: PermissionRequest,
    message = `Permiso denegado para ${request.tool}: ${request.pattern}`,
  ) {
    super(message)
    this.name = "PermissionDeniedError"
  }
}

const MCP_READ_VERBS = new Set([
  "get",
  "list",
  "read",
  "search",
  "find",
  "inspect",
  "view",
  "show",
  "status",
  "describe",
  "query",
  "check",
  "analyze",
  "analyse",
  "info",
  "open",
  "browse",
  "fetch",
  "lookup",
  "count",
  "health",
  "snapshot",
  "export",
  "diff",
  "tree",
  "resolve",
])

function isMcpReadTool(tool: string): boolean {
  return tool
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((segment) => MCP_READ_VERBS.has(segment))
}

const ACTION_RANK: Record<PermissionAction, number> = { allow: 0, ask: 1, deny: 2 }

function worstAction(a: PermissionAction, b: PermissionAction): PermissionAction {
  return ACTION_RANK[a] >= ACTION_RANK[b] ? a : b
}

function evaluateRules(entry: PermissionEntry | undefined, tool: string, pattern: string): PermissionAction {
  if (entry === undefined) return "ask"
  if (typeof entry === "string") return entry

  const isShell = tool === "bash" || tool === "shell"
  // Un comando de shell puede encadenar varios comandos (`echo ok && rm -rf /`,
  // `cmd /c rd /s /q …`, `powershell -Command "Remove-Item …"`): se evalúa la
  // cadena completa y cada subcomando, y gana la acción más restrictiva.
  const candidates = isShell ? splitShellSegments(pattern) : [pattern]
  let outcome: PermissionAction | undefined
  for (const candidate of candidates) {
    for (const rule of entry) {
      if (!rule.pattern || rule.pattern === "*") {
        outcome = outcome ? worstAction(outcome, rule.action) : rule.action
        break
      }
      if (isShell) {
        if (matchCommandPattern(rule.pattern, candidate)) {
          outcome = outcome ? worstAction(outcome, rule.action) : rule.action
          break
        }
      } else if (matchPathPattern(rule.pattern, candidate)) {
        outcome = outcome ? worstAction(outcome, rule.action) : rule.action
        break
      }
    }
  }
  return outcome ?? "ask"
}

export class PermissionManager {
  constructor(
    private readonly config: PermissionsConfig,
    private readonly asker?: PermissionAsker,
    /** Notified before asking so a UI can render the prompt. */
    private readonly onRequest?: (request: PermissionRequest) => void,
    /** Remembered session decisions: `${tool}\u0000${pattern}` → action. */
    private readonly remembered: Map<string, PermissionAction> = new Map(),
    private mode: PermissionMode = "intermediate",
  ) {}

  getMode(): PermissionMode {
    return this.mode
  }

  setMode(mode: PermissionMode): void {
    this.mode = mode
  }

  evaluate(tool: string, pattern: string): PermissionAction {
    const remembered = this.remembered.get(`${tool}\u0000${pattern}`)
    if (remembered) return remembered
    if (this.mode === "full") return "allow"

    const entry = this.config[tool]
    const base = evaluateRules(entry, tool, pattern)

    if (this.mode === "ask") {
      if (base === "deny") return "deny"
      if (READ_ONLY_TOOLS.includes(tool)) return "allow"
      return "ask"
    }

    // Modo intermedio: sin regla explícita, las herramientas de solo lectura
    // (tool_search, skill_load, lecture…) y las MCP con verbo de lectura se
    // permiten directamente; el resto sigue las reglas configuradas.
    if (entry === undefined) {
      if (READ_ONLY_TOOLS.includes(tool)) return "allow"
      if (tool.startsWith("mcp_") && isMcpReadTool(tool)) return "allow"
    }
    return base
  }

  remember(tool: string, pattern: string, action: PermissionAction): void {
    this.remembered.set(`${tool}\u0000${pattern}`, action)
  }

  /** Resolve a permission check; throws PermissionDeniedError when denied. */
  async check(input: PermissionCheckInput): Promise<PermissionRequest> {
    const action = this.evaluate(input.tool, input.pattern)
    const request: PermissionRequest = {
      id: id("per"),
      sessionID: input.sessionID,
      tool: input.tool,
      pattern: input.pattern,
      action,
      description: input.description,
      createdAt: now(),
    }
    if (action === "deny") throw new PermissionDeniedError(request)
    if (action === "ask") {
      this.onRequest?.(request)
      const allowed = this.asker ? await this.asker(request) : false
      if (!allowed) throw new PermissionDeniedError(request)
      if (allowed === "always") this.remember(input.tool, input.pattern, "allow")
    }
    return request
  }
}

function matchPathPattern(pattern: string, value: string): boolean {
  const normalizedPattern = pattern.replace(/\\/g, "/")
  const normalizedValue = value.replace(/\\/g, "/")
  const regex = new RegExp(
    "^" +
      normalizedPattern
        .split("**")
        .map((chunk) =>
          chunk
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*/g, "[^/]*")
            .replace(/\?/g, "[^/]"),
        )
        .join(".*") +
      "$",
    "i",
  )
  if (regex.test(normalizedValue)) return true
  // Bare names (e.g. "*.env") also match the basename.
  const base = normalizedValue.split("/").pop() ?? normalizedValue
  return regex.test(base)
}

/** Default asker for headless runs: deny, unless the run is non-interactive. */
export const denyAsker: PermissionAsker = async () => false
export const allowAsker: PermissionAsker = async () => true
