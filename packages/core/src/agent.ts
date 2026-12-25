/**
 * The agent runtime: one turn = user message → (stream → tool calls)* → final
 * answer, with permissions, cancellation, compaction, subagents and hooks for
 * the memory / auto-skill subsystems.
 */
import type { Database } from "bun:sqlite"
import type {
  AgentDefinition,
  ChatMessage,
  JsonSchema,
  Message,
  ModelInfo,
  Part,
  Provider,
  Session,
  Skill,
  TokenUsage,
  ToolCallPart,
  ToolContext,
  ToolDefinition,
  ToolResult,
} from "./types"
import type { LunesConfig } from "./config"
import type { EventBus } from "./events"
import { SessionStore } from "./session"
import { PermissionDeniedError, PermissionManager, READ_ONLY_TOOLS } from "./permissions"
import { ToolRegistry, TOOL_SEARCH_ID, validateArguments } from "./tools"
import { snapshotTargets, type SnapshotManager } from "./snapshots"
import { CODE_MODE_DESCRIPTION, runCodeMode } from "./codemode"
import { buildSystemPrompt } from "./prompt"
import { historyToChat } from "./provider"
import type { ReasoningEffort } from "./effort"
import { MAX_SWARM_CONCURRENCY, MAX_SWARM_SUBAGENTS, clampSwarmConcurrency, parseSwarmPlan, runWithConcurrency, type SwarmSubtask } from "./swarm"
import { estimateTokens, id, now, slugify, truncate } from "./util"

export { READ_ONLY_TOOLS } from "./permissions"

/** Native tool ids that are always sent in the provider schema. */
export const CORE_TOOL_IDS = new Set<string>([
  "read",
  "write",
  "edit",
  "patch",
  "glob",
  "grep",
  "list",
  "bash",
  "webfetch",
  "websearch",
  "todo_read",
  "todo_write",
  "memory_save",
  "memory_search",
  "memory_forget",
  "kanban_create",
  "kanban_list",
  "kanban_check",
  "kanban_move",
  "adia_read",
  "adia_write",
  "vcs_status",
  "vcs_diff",
  "vcs_log",
  "vcs_branch",
  "vcs_worktree",
  "question",
  "task",
  "execute",
  "skill_load",
  "tool_search",
])

/** Character budget for the serialized provider tool schemas. */
export const TOOL_SCHEMA_BUDGET = Number(process.env.LUNES_TOOL_SCHEMA_BUDGET ?? 24_000)
export const MAX_PROVIDER_TOOLS = 48
/** Output token cap for the /swarm planner and synthesis calls (reasoning counts as output). */
export const SWARM_MAX_OUTPUT_TOKENS = 32_768

export const DEFAULT_AGENTS: AgentDefinition[] = [
  {
    name: "build",
    description: "Agente principal con acceso completo a herramientas.",
    mode: "primary",
  },
  {
    name: "plan",
    description: "Agente de planificación: investiga y propone un plan sin modificar archivos.",
    mode: "primary",
    tools: READ_ONLY_TOOLS,
    prompt: "Tu trabajo es investigar y producir un plan accionable. No edites archivos ni ejecutes comandos que muten el sistema.",
  },
  {
    name: "general",
    description: "Subagente general para tareas delegadas.",
    mode: "subagent",
  },
  {
    name: "explore",
    description: "Subagente de exploración rápida de código.",
    mode: "subagent",
    tools: READ_ONLY_TOOLS,
    prompt: "Explora el código y responde con hallazgos concretos, rutas y símbolos. No modifiques nada.",
  },
]

export type RunEvent =
  | { type: "message.start"; sessionID: string; messageID: string }
  | { type: "text.delta"; sessionID: string; messageID: string; text: string }
  | { type: "reasoning.delta"; sessionID: string; messageID: string; text: string }
  | { type: "tool.start"; sessionID: string; messageID: string; callID: string; tool: string; input: Record<string, unknown> }
  | { type: "tool.end"; sessionID: string; messageID: string; callID: string; tool: string; output: string; isError: boolean }
  | { type: "step.finish"; sessionID: string; messageID: string; reason: string; usage?: TokenUsage }
  | { type: "permission.request"; sessionID: string; request: { tool: string; pattern: string; description: string } }
  | { type: "session.compacted"; sessionID: string; summaryTokens: number }
  | {
      type: "swarm.plan"
      sessionID: string
      total: number
      maxSubagents: number
      concurrency: number
      strategy?: string
      subtasks: Array<{ index: number; title: string; role: string; agent: string }>
    }
  | {
      type: "swarm.subtask.start"
      sessionID: string
      index: number
      total: number
      title: string
      role: string
      agent: string
      dynamicAgent: string
      childSessionID: string
    }
  | {
      type: "swarm.subtask.end"
      sessionID: string
      index: number
      total: number
      title: string
      role: string
      agent: string
      dynamicAgent: string
      childSessionID: string
      ok: boolean
      aborted: boolean
      steps: number
      ms: number
      preview: string
      error?: string
    }
  | { type: "swarm.done"; sessionID: string; total: number; ok: number; failed: number; messageID: string }
  | { type: "error"; sessionID: string; error: string }
  | { type: "done"; sessionID: string; messageID: string }

/**
 * First-line verdict on a user prompt, computed BEFORE the request is analyzed:
 * does it contain durable facts about the user (tastes, standing rules,
 * identity) or is it ephemeral project/task material? Memory extraction only
 * mines `durableTexts`.
 */
export interface MemoryClassification {
  /** True when at least one sentence is worth remembering. */
  save: boolean
  category: "durable" | "ephemeral" | "mixed"
  /** The exact sentences classified as durable (empty when save=false). */
  durableTexts: string[]
}

export interface IntelligenceHooks {
  /** Relevant memory + soul block injected into the system prompt. */
  systemPromptBlock?: (info: { sessionID: string; query: string }) => Promise<string | undefined>
  /** Classify the prompt BEFORE analysis: durable user facts vs ephemeral task material. */
  classifyPrompt?: (prompt: string) => MemoryClassification
  /** Called after a turn completes, for memory extraction and skill signals. */
  afterTurn?: (info: { sessionID: string; prompt: string; response: string; messages: Message[]; memoryClass?: MemoryClassification }) => Promise<void>
  /** Index of skills to advertise in the prompt. */
  skillsIndex?: () => Promise<Skill[]>
  /** Skills explicitly activated for this turn. */
  activeSkills?: (info: { sessionID: string; prompt: string }) => Promise<Skill[]>
  /** Load the full content of one skill on demand (skill_load). */
  loadSkill?: (name: string) => Promise<Skill | undefined>
}

export interface RuntimeHooks {
  toolBefore?: (context: {
    tool: string
    input: Record<string, unknown>
    sessionID: string
    messageID: string
    directory: string
    agent: string
  }) => Promise<{ denied?: string; input: Record<string, unknown> }>
  toolAfter?: (context: {
    tool: string
    input: Record<string, unknown>
    result: ToolResult
    sessionID: string
    messageID: string
    directory: string
  }) => Promise<ToolResult>
  sessionEnd?: (context: { sessionID: string; directory: string }) => Promise<void>
}

export interface AgentRuntimeOptions {
  db: Database
  config: LunesConfig
  store: SessionStore
  provider: Provider
  model: ModelInfo
  /** Reasoning effort for new runs (undefined = provider default). */
  effort?: ReasoningEffort
  tools: ToolRegistry
  permissions: PermissionManager
  agents?: AgentDefinition[]
  bus?: EventBus
  onEvent?: (event: RunEvent) => void
  intelligence?: IntelligenceHooks
  hooks?: RuntimeHooks
  snapshots?: SnapshotManager
  enableSubagents?: boolean
  enableCodeMode?: boolean
  /** Interactive form: ask the user a question mid-turn (resolves undefined when unavailable). */
  askQuestion?: (info: {
    question: string
    options?: string[]
    sessionID: string
    messageID: string
  }) => Promise<string | undefined>
}

export interface RunInput {
  sessionID: string
  prompt: string
  agent?: string
  signal?: AbortSignal
  /** Local files attached to the user message (images become image_url parts). */
  files?: Array<{ path: string; mime?: string }>
  /** Nesting depth (0 = top-level turn). Subagents run with depth >= 1. */
  depth?: number
  /** Per-run overrides so concurrent sessions never affect each other. */
  provider?: Provider
  model?: ModelInfo
  effort?: ReasoningEffort
}

interface RunContext {
  depth: number
  provider: Provider
  model: ModelInfo
  effort?: ReasoningEffort
}

export interface RunResult {
  messageID: string
  text: string
  usage: TokenUsage
  cost: number
  steps: number
  error?: string
  aborted: boolean
}

export class AgentRuntime {
  readonly store: SessionStore
  private readonly agents = new Map<string, AgentDefinition>()
  private readonly registry: ToolRegistry
  private readonly runContexts = new WeakMap<ToolContext, RunContext>()
  private discovered = new Map<string, Set<string>>()

  constructor(private readonly options: AgentRuntimeOptions) {
    this.store = options.store
    for (const agent of options.agents ?? DEFAULT_AGENTS) this.agents.set(agent.name, agent)
    this.registry = options.tools
    if (options.enableSubagents !== false) this.registry.register(this.taskTool())
    if (options.enableCodeMode !== false) this.registry.register(this.codeModeTool())
    this.registry.register(this.questionTool(), this.toolSearchTool(), this.skillLoadTool())
  }

  /** Switch the provider/model used by subsequent runs (in-flight runs keep their snapshot). */
  setModel(provider: Provider, model: ModelInfo): void {
    this.options.provider = provider
    this.options.model = model
  }

  /** Change the reasoning effort for subsequent runs (undefined = provider default). */
  setEffort(effort?: ReasoningEffort): void {
    this.options.effort = effort
  }

  getEffort(): ReasoningEffort | undefined {
    return this.options.effort
  }

  /** Register an ad-hoc agent definition (used by /swarm for specialized subagents). */
  registerAgent(agent: AgentDefinition): void {
    this.agents.set(agent.name, agent)
  }

  removeAgent(name: string): void {
    this.agents.delete(name)
  }

  agent(name?: string): AgentDefinition {
    return this.agents.get(name ?? "build") ?? this.agents.get("build")!
  }

  listAgents(): AgentDefinition[] {
    return [...this.agents.values()]
  }

  private emit(event: RunEvent): void {
    this.options.onEvent?.(event)
    this.options.bus?.emit(`session.${event.type}`, event as unknown as Record<string, unknown>)
    if (event.type === "permission.request") {
      this.options.bus?.emit("permission.request", event as unknown as Record<string, unknown>)
    }
  }

  private toolsFor(agent: AgentDefinition, depth = 0): string[] | undefined {
    let filter = agent.tools ? [...agent.tools] : undefined
    if (depth > 0) filter = (filter ?? this.registry.list().map((tool) => tool.id)).filter((tool) => tool !== "task")
    return filter
  }

  async run(input: RunInput): Promise<RunResult> {
    const session = this.store.get(input.sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${input.sessionID}`)
    const agent = this.agent(input.agent ?? session.agent)
    const { config } = this.options
    // Snapshot por ejecución: cambiar modelo/effort/agente mientras otras sesiones
    // trabajan no altera este turno.
    const provider = input.provider ?? this.options.provider
    const model = input.model ?? this.options.model
    const effort = input.effort ?? this.options.effort
    const depth = input.depth ?? 0
    const signal = input.signal ?? new AbortController().signal
    const toolFilter = this.toolsFor(agent, depth)
    const runContext: RunContext = { depth, provider, model, effort }
    this.discovered.set(session.id, new Set())
    // Primero clasificar, después analizar: ¿hay un gusto/regla durable del
    // usuario en este prompt o es material efímero del proyecto/tarea? El
    // veredicto viaja al afterTurn para que la memoria solo extraiga lo durable.
    let memoryClass: MemoryClassification | undefined
    if (depth === 0) {
      try {
        memoryClass = this.options.intelligence?.classifyPrompt?.(input.prompt)
      } catch {
        memoryClass = undefined
      }
    }

    if (session.title === "Nueva sesión" || session.title === "Nueva conversación") {
      const title = input.prompt.replace(/^\/swarm\s+/i, "").split(/\r?\n/)[0]!.slice(0, 60).trim() || "Sesión"
      this.store.update(session.id, { title })
      session.title = title
    }

    this.store.addMessage(
      session.id,
      "user",
      [
        { id: id("prt"), type: "text", text: input.prompt },
        ...(input.files ?? []).map((file) => ({ id: id("prt"), type: "file" as const, path: file.path, mime: file.mime })),
      ],
      {
        providerID: provider.id,
        modelID: model.id,
      },
    )

    // /swarm: el agente planifica y reparte la tarea entre subagentes especializados.
    if (depth === 0) {
      const swarmMatch = /^\/swarm(?:\s+([\s\S]*))?$/i.exec(input.prompt.trim())
      if (swarmMatch) {
        const task = (swarmMatch[1] ?? "").trim()
        let outcome: SwarmOutcome
        try {
          outcome = await this.runSwarm({ session, agent, provider, model, effort, config, task, signal })
        } catch (caught) {
          const message = caught instanceof Error ? caught.message : String(caught)
          this.emit({ type: "error", sessionID: session.id, error: message })
          const text = `No pude completar el enjambre: ${message}`
          outcome = {
            messageID: this.appendPlainAssistant(session.id, text, provider.id, model.id),
            text,
            usage: { input: 0, output: 0 },
            cost: 0,
            steps: 0,
            error: message,
            aborted: false,
            total: 0,
            ok: 0,
            failed: 0,
          }
        }
        this.store.touch(session.id)
        try {
          await this.options.intelligence?.afterTurn?.({
            sessionID: session.id,
            prompt: input.prompt,
            response: outcome.text,
            messages: this.lastTurnMessages(session.id),
            memoryClass,
          })
        } catch {
          // Intelligence hooks must never break a turn.
        }
        this.emit({ type: "swarm.done", sessionID: session.id, total: outcome.total, ok: outcome.ok, failed: outcome.failed, messageID: outcome.messageID })
        if (outcome.messageID) this.emit({ type: "done", sessionID: session.id, messageID: outcome.messageID })
        return {
          messageID: outcome.messageID,
          text: outcome.text,
          usage: outcome.usage,
          cost: outcome.cost,
          steps: outcome.steps,
          error: outcome.error,
          aborted: outcome.aborted,
        }
      }
    }

    const memoryBlock = await this.options.intelligence?.systemPromptBlock?.({ sessionID: session.id, query: input.prompt })
    const skills = (await this.options.intelligence?.skillsIndex?.()) ?? []
    const activeSkills = (await this.options.intelligence?.activeSkills?.({ sessionID: session.id, prompt: input.prompt })) ?? []

    const usageTotal: TokenUsage = { input: 0, output: 0 }
    let costTotal = 0
    let steps = 0
    let finalText = ""
    let finalMessageID = ""
    let error: string | undefined
    let aborted = false

    try {
      while (steps < config.agent.maxSteps) {
        if (signal.aborted) {
          aborted = true
          break
        }
        const { tools: providerTools, deferred } = this.selectProviderTools(toolFilter, session.id)
        const system = await buildSystemPrompt({
          directory: session.directory,
          agent,
          skills,
          activeSkills,
          memoryBlock,
          providerID: provider.id,
          modelID: model.id,
          deferredTools: deferred,
        })
        await this.maybeCompact(session, system, signal, provider, model)
        const history = this.store.history(session.id)
        const chat: ChatMessage[] = [{ role: "system", content: system }, ...historyToChat(history, { directory: session.directory })]
        const assistant = this.store.addMessage(session.id, "assistant", [], {
          providerID: provider.id,
          modelID: model.id,
        })
        finalMessageID = assistant.id
        this.emit({ type: "message.start", sessionID: session.id, messageID: assistant.id })

        let text = ""
        let reasoning = ""
        const calls = new Map<number, { id?: string; name?: string; args: string }>()
        let usage: TokenUsage = { input: 0, output: 0 }
        let finishReason = "stop"

        for await (const chunk of provider.stream({
          model: model.id,
          messages: chat,
          tools: providerTools,
          temperature: agent.temperature ?? config.agent.temperature,
          maxTokens: model.outputLimit,
          signal,
          effort,
        })) {
          switch (chunk.type) {
            case "text":
              text += chunk.text
              this.emit({ type: "text.delta", sessionID: session.id, messageID: assistant.id, text: chunk.text })
              break
            case "reasoning":
              reasoning += chunk.text
              this.emit({ type: "reasoning.delta", sessionID: session.id, messageID: assistant.id, text: chunk.text })
              break
            case "tool_call": {
              const entry = calls.get(chunk.index) ?? { args: "" }
              if (chunk.id) entry.id = chunk.id
              if (chunk.name) entry.name = chunk.name
              if (chunk.arguments) entry.args += chunk.arguments
              calls.set(chunk.index, entry)
              break
            }
            case "usage":
              usage = chunk.usage
              break
            case "finish":
              finishReason = chunk.reason
              break
            case "error":
              error = chunk.error
              finishReason = "error"
              this.emit({ type: "error", sessionID: session.id, error: chunk.error })
              break
          }
        }

        if (reasoning) this.store.appendPart(assistant.id, { id: id("prt"), type: "reasoning", text: reasoning })
        if (text) this.store.appendPart(assistant.id, { id: id("prt"), type: "text", text })

        const parsedCalls: ToolCallPart[] = []
        for (const [index, call] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
          if (!call.name) continue
          let args: Record<string, unknown> = {}
          try {
            args = call.args.trim() ? (JSON.parse(call.args) as Record<string, unknown>) : {}
          } catch {
            args = { __parseError: truncate(call.args, 500) }
          }
          const part: ToolCallPart = {
            id: id("prt"),
            type: "tool_call",
            callID: call.id ?? id("call"),
            name: call.name,
            arguments: args,
          }
          parsedCalls.push(part)
          this.store.appendPart(assistant.id, part)
        }

        for (const call of parsedCalls) {
          const result = await this.executeTool(session, assistant.id, call, signal, toolFilter, runContext)
          this.store.appendPart(assistant.id, {
            id: id("prt"),
            type: "tool_result",
            callID: call.callID,
            name: call.name,
            output: result.output,
            isError: result.isError,
            metadata: result.metadata,
          })
        }

        if (!usage.input && !usage.output) {
          usage = { input: estimateTokens(chat.map((message) => message.content ?? "").join(" ")), output: estimateTokens(text + reasoning) }
        }
        const cost = (usage.input * model.inputPrice + usage.output * model.outputPrice) / 1_000_000
        this.store.updateMessage(assistant.id, { tokens: usage, cost })
        this.store.addUsage(session.id, usage, cost)
        usageTotal.input += usage.input
        usageTotal.output += usage.output
        if (usage.cacheRead) usageTotal.cacheRead = (usageTotal.cacheRead ?? 0) + usage.cacheRead
        if (usage.cacheWrite) usageTotal.cacheWrite = (usageTotal.cacheWrite ?? 0) + usage.cacheWrite
        costTotal += cost
        this.store.appendPart(assistant.id, { id: id("prt"), type: "step_finish", reason: finishReason, tokens: usage, cost })
        this.emit({ type: "step.finish", sessionID: session.id, messageID: assistant.id, reason: finishReason, usage })

        if (text) finalText = text
        steps++

        if (finishReason === "aborted" || signal.aborted) {
          aborted = true
          break
        }
        if (error) break
        if (parsedCalls.length === 0) break
      }
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
      this.emit({ type: "error", sessionID: session.id, error })
    }

    this.store.touch(session.id)
    const response = finalText
    const allMessages = this.store.messages(session.id)
    let lastUserIndex = -1
    for (let index = allMessages.length - 1; index >= 0; index--) {
      if (allMessages[index]!.role === "user") {
        lastUserIndex = index
        break
      }
    }
    const turnMessages = lastUserIndex >= 0 ? allMessages.slice(lastUserIndex) : allMessages
    // La memoria y las auto-skills solo aprenden de turnos del usuario (profundidad 0):
    // los prompts internos de subagentes («Tarea completa del usuario: …») no son hechos.
    if (depth === 0) {
      try {
        await this.options.intelligence?.afterTurn?.({
          sessionID: session.id,
          prompt: input.prompt,
          response,
          messages: turnMessages,
          memoryClass,
        })
      } catch {
        // Intelligence hooks must never break a turn.
      }
    }
    if (finalMessageID) this.emit({ type: "done", sessionID: session.id, messageID: finalMessageID })

    return { messageID: finalMessageID, text: response, usage: usageTotal, cost: costTotal, steps, error, aborted }
  }

  private async executeTool(
    session: Session,
    messageID: string,
    call: ToolCallPart,
    signal: AbortSignal,
    toolFilter?: string[],
    runContext?: RunContext,
  ): Promise<ToolResult> {
    // A restricted agent (p. ej. plan/explore) cannot call tools outside its filter,
    // even if it learned their names through tool_search or code mode.
    if (toolFilter && !toolFilter.includes(call.name)) {
      return {
        output: `Herramienta no permitida para el agente "${session.agent}": ${call.name}`,
        isError: true,
        metadata: { denied: true },
      }
    }
    const tool = this.registry.get(call.name)
    if (!tool) return { output: `Herramienta desconocida: ${call.name}`, isError: true }
    const errors = validateArguments(tool.parameters, call.arguments)
    if (errors.length) return { output: `Argumentos inválidos: ${errors.join("; ")}`, isError: true }

    const pattern = permissionPattern(call.name, call.arguments)
    try {
      await this.options.permissions.check({
        sessionID: session.id,
        tool: call.name,
        pattern,
        description: `${call.name}: ${truncate(pattern, 120)}`,
      })
    } catch (caught) {
      if (caught instanceof PermissionDeniedError) {
        return { output: `Permiso denegado: ${caught.message}`, isError: true, metadata: { denied: true } }
      }
      throw caught
    }

    let toolInput = call.arguments
    if (this.options.hooks?.toolBefore) {
      const outcome = await this.options.hooks.toolBefore({
        tool: call.name,
        input: toolInput,
        sessionID: session.id,
        messageID,
        directory: session.directory,
        agent: session.agent,
      })
      if (outcome.denied) {
        return { output: `Bloqueado por plugin: ${outcome.denied}`, isError: true, metadata: { denied: true, plugin: true } }
      }
      toolInput = outcome.input
      const revalidated = validateArguments(tool.parameters, toolInput)
      if (revalidated.length) return { output: `Argumentos inválidos tras hooks: ${revalidated.join("; ")}`, isError: true }
    }

    if (this.options.snapshots) {
      const targets = snapshotTargets(call.name, toolInput)
      if (targets.length) {
        try {
          this.options.snapshots.capture(session.id, messageID, session.directory, targets)
        } catch (caught) {
          console.error("No se pudo capturar snapshot:", caught instanceof Error ? caught.message : caught)
        }
      }
    }

    this.emit({ type: "tool.start", sessionID: session.id, messageID, callID: call.callID, tool: call.name, input: toolInput })
    const ctx: ToolContext = {
      sessionID: session.id,
      messageID,
      directory: session.directory,
      abort: signal,
      agent: session.agent,
      askPermission: async (request) => {
        try {
          await this.options.permissions.check({ ...request, sessionID: session.id })
          return true
        } catch {
          return false
        }
      },
      progress: (message) => {
        this.emit({ type: "tool.start", sessionID: session.id, messageID, callID: call.callID, tool: call.name, input: { progress: message } })
      },
    }
    if (runContext) this.runContexts.set(ctx, runContext)

    let result: ToolResult
    try {
      result = await tool.execute(toolInput, ctx)
    } catch (caught) {
      result = { output: `Error ejecutando ${call.name}: ${caught instanceof Error ? caught.message : String(caught)}`, isError: true }
    }
    if (this.options.hooks?.toolAfter) {
      result = await this.options.hooks.toolAfter({
        tool: call.name,
        input: toolInput,
        result,
        sessionID: session.id,
        messageID,
        directory: session.directory,
      })
    }
    this.emit({
      type: "tool.end",
      sessionID: session.id,
      messageID,
      callID: call.callID,
      tool: call.name,
      output: truncate(result.output, 2000),
      isError: result.isError ?? false,
    })
    return result
  }

  private async maybeCompact(session: Session, system: string, signal: AbortSignal, provider: Provider, model: ModelInfo): Promise<void> {
    const threshold = this.options.config.agent.compactionThreshold
    if (threshold >= 1) return
    const history = this.store.history(session.id)
    const estimated = history.reduce(
      (sum, message) => sum + message.parts.reduce((inner, part) => inner + estimateTokens(JSON.stringify(part)), 0),
      0,
    ) + estimateTokens(system)
    if (estimated < model.contextWindow * threshold) return
    if (history.length < 4) return

    const transcript = history
      .map((message) => `${message.role.toUpperCase()}: ${truncate(message.parts.map((part) => (part.type === "text" ? part.text : part.type === "tool_call" ? `[tool ${part.name} ${JSON.stringify(part.arguments)}]` : part.type === "tool_result" ? `[resultado ${part.name}: ${truncate(part.output, 500)}]` : "")).join("\n"), 2000)}`)
      .join("\n\n")
    const summaryChat: ChatMessage[] = [
      {
        role: "system",
        content:
          "Eres un compactador de contexto. Resume la conversación en español conservando: objetivo, hechos, decisiones, archivos tocados, comandos ejecutados, resultados y pendientes. Máximo 700 palabras. No inventes nada.",
      },
      { role: "user", content: transcript },
    ]
    let summary = ""
    for await (const chunk of provider.stream({
      model: model.id,
      messages: summaryChat,
      temperature: 0,
      maxTokens: 2048,
      signal,
    })) {
      if (chunk.type === "text") summary += chunk.text
      if (chunk.type === "error") return
    }
    if (!summary.trim()) return
    this.store.compact(session.id, summary, provider.id, model.id)
    this.emit({ type: "session.compacted", sessionID: session.id, summaryTokens: estimateTokens(summary) })
  }

  /**
   * Pick the tool schemas sent to the provider for this step. Native tools and
   * tools discovered through tool_search are always included; the rest are
   * included only when they fit in the count and character budgets.
   */
  selectProviderTools(
    toolFilter: string[] | undefined,
    sessionID: string,
  ): {
    tools: Array<{ name: string; description: string; parameters: JsonSchema }>
    deferred: Array<{ name: string; description: string }>
  } {
    const all = this.registry.list(toolFilter).filter((tool) => tool.id !== TOOL_SEARCH_ID)
    const discovered = this.discovered.get(sessionID) ?? new Set<string>()
    const core = all.filter((tool) => CORE_TOOL_IDS.has(tool.id) || discovered.has(tool.id))
    const external = all
      .filter((tool) => !CORE_TOOL_IDS.has(tool.id) && !discovered.has(tool.id))
      .sort((a, b) => a.id.localeCompare(b.id))

    const schemaSize = (tool: { id: string; description: string; parameters: JsonSchema }): number =>
      JSON.stringify({ name: tool.id, description: tool.description, parameters: tool.parameters }).length
    const coreChars = core.reduce((sum, tool) => sum + schemaSize(tool), 0)
    const externalChars = external.reduce((sum, tool) => sum + schemaSize(tool), 0)
    const includeAllExternal =
      core.length + external.length <= MAX_PROVIDER_TOOLS && coreChars + externalChars <= TOOL_SCHEMA_BUDGET

    const included = [...core, ...(includeAllExternal ? external : [])]
    const deferred = includeAllExternal
      ? []
      : external.map((tool) => ({ name: tool.id, description: tool.description }))

    const searchTool = this.registry.get(TOOL_SEARCH_ID) ?? this.toolSearchTool()
    included.push(searchTool)

    const tools = included
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((tool) => ({ name: tool.id, description: tool.description, parameters: tool.parameters }))
    return { tools, deferred }
  }

  private toolSearchTool(): ToolDefinition {
    return {
      id: TOOL_SEARCH_ID,
      description:
        "Busca herramientas disponibles (incluidas MCP y plugins) por nombre o descripción y devuelve su descripción y esquema de parámetros. Úsala cuando necesites una herramienta que no esté en tu lista inicial.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Nombre o texto a buscar." },
          limit: { type: "number", description: "Máximo de resultados (1-10)." },
        },
        required: ["query"],
      },
      execute: async (input, ctx) => {
        const rawQuery = String(input.query ?? "").trim()
        const query = rawQuery.toLowerCase()
        const rawLimit = Number(input.limit ?? 5)
        const limit = Number.isFinite(rawLimit) ? Math.min(10, Math.max(1, Math.trunc(rawLimit))) : 5

        const session = this.store.get(ctx.sessionID)
        const depth = this.runContexts.get(ctx)?.depth ?? 0
        const toolFilter = session ? this.toolsFor(this.agent(session.agent), depth) : undefined
        const scored: Array<{ tool: ToolDefinition; score: number }> = []
        for (const tool of this.registry.list(toolFilter)) {
          const idLower = tool.id.toLowerCase()
          const haystack = `${idLower} ${tool.description.toLowerCase()}`
          let score = 0
          if (query && idLower === query) score = 100
          else if (query && idLower.includes(query)) score = 50
          else if (query && haystack.includes(query)) score = 10
          if (score > 0) scored.push({ tool, score })
        }
        scored.sort((a, b) => b.score - a.score || a.tool.id.localeCompare(b.tool.id))
        const selected = scored.slice(0, limit).map((entry) => entry.tool)

        if (selected.length === 0) {
          return { output: `Sin herramientas para «${rawQuery}». Prueba con otro término.`, title: "tool_search" }
        }

        let discovered = this.discovered.get(ctx.sessionID)
        if (!discovered) {
          discovered = new Set<string>()
          this.discovered.set(ctx.sessionID, discovered)
        }
        const available: string[] = []
        for (const tool of selected) {
          if (CORE_TOOL_IDS.has(tool.id)) continue
          if (discovered.size >= 10) continue
          discovered.add(tool.id)
          available.push(tool.id)
        }

        const header = available.length
          ? `Estas herramientas quedan disponibles en tu siguiente paso. Añadidas: ${available.join(", ")}.`
          : "No se añadieron nuevas herramientas al esquema en este paso (límite de 10 por turno); igualmente puedes llamarlas por su nombre exacto."
        const output = [
          header,
          ...selected.map(
            (tool) => `${tool.id}: ${tool.description}\n  parámetros: ${truncate(JSON.stringify(tool.parameters), 2500)}`,
          ),
        ].join("\n\n")
        return { output, title: "tool_search" }
      },
    }
  }

  private skillLoadTool(): ToolDefinition {
    return {
      id: "skill_load",
      description: "Carga el contenido completo de una skill por su nombre.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Nombre de la skill." },
        },
        required: ["name"],
      },
      execute: async (input) => {
        const name = String(input.name ?? "")
        const skill = await this.options.intelligence?.loadSkill?.(name)
        if (!skill) return { output: `Skill no encontrada: ${name}`, isError: true, title: "skill_load" }
        return {
          output: `<skill name="${skill.name}">\n${skill.description}\n\n${truncate(skill.content, 12000)}\n</skill>`,
          title: skill.name,
        }
      },
    }
  }

  private codeModeTool(): ToolDefinition {
    return {
      id: "execute",
      description: CODE_MODE_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "Programa JavaScript (puede usar await y las herramientas como funciones)." },
        },
        required: ["code"],
      },
      execute: async (input, ctx) => {
        const session = this.store.get(ctx.sessionID)
        if (!session) return { output: "Sesión inexistente", isError: true }
        const parentContext = this.runContexts.get(ctx)
        const depth = parentContext?.depth ?? 0
        const toolFilter = this.toolsFor(this.agent(session.agent), depth)
        const outcome = await runCodeMode(String(input.code ?? ""), {
          toolNames: () => this.registry.list(toolFilter).map((tool) => tool.id),
          abort: ctx.abort,
          callTool: async (name, args) => {
            if (name === "execute") return { output: "No se permite anidar execute.", isError: true }
            const call: ToolCallPart = { id: id("prt"), type: "tool_call", callID: id("call"), name, arguments: args }
            return this.executeTool(session, ctx.messageID, call, ctx.abort, toolFilter, parentContext)
          },
        })
        return { output: outcome.output, isError: outcome.isError, title: "execute" }
      },
    }
  }

  private questionTool(): ToolDefinition {
    return {
      id: "question",
      description:
        "Pregunta al usuario cuando falta una decisión, un dato o una preferencia que no se puede deducir. Devuelve la respuesta (o un error si no hay usuario disponible).",
      parameters: {
        type: "object",
        properties: {
          question: { type: "string", description: "Pregunta clara y concreta." },
          options: { type: "array", items: { type: "string" }, description: "Opciones sugeridas (opcional)." },
        },
        required: ["question"],
      },
      execute: async (input, ctx) => {
        const ask = this.options.askQuestion
        if (!ask) return { output: "No hay un usuario disponible para responder la pregunta.", isError: true }
        const question = String(input.question ?? "").trim()
        if (!question) return { output: "Pregunta vacía.", isError: true }
        const options = Array.isArray(input.options) ? input.options.map(String) : undefined
        try {
          const answer = await ask({ question, options, sessionID: ctx.sessionID, messageID: ctx.messageID })
          if (answer === undefined || answer === "") return { output: "El usuario no respondió la pregunta.", isError: true }
          return { output: answer, title: "question" }
        } catch (error) {
          return { output: `No se pudo preguntar: ${error instanceof Error ? error.message : String(error)}`, isError: true }
        }
      },
    }
  }

  private taskTool(): ToolDefinition {
    return {
      id: "task",
      description:
        "Delega una subtarea a un subagente con su propia sesión. Úsalo para exploraciones o trabajo independiente en paralelo. Devuelve el informe final del subagente.",
      parameters: {
        type: "object",
        properties: {
          description: { type: "string", description: "Título corto de la subtarea." },
          prompt: { type: "string", description: "Instrucciones completas y autosuficientes para el subagente." },
          agent: { type: "string", description: "Subagente a usar: general o explore." },
        },
        required: ["description", "prompt"],
      },
      execute: async (input, ctx) => {
        const child = await this.runSubagent(
          {
            description: String(input.description),
            prompt: String(input.prompt),
            agent: input.agent ? String(input.agent) : "general",
          },
          { sessionID: ctx.sessionID, abort: ctx.abort, runContext: this.runContexts.get(ctx) },
        )
        return child
      },
    }
  }

  async runSubagent(
    input: { description: string; prompt: string; agent?: string },
    parentCtx: { sessionID: string; abort: AbortSignal; runContext?: RunContext },
  ): Promise<ToolResult> {
    const parentRun = parentCtx.runContext
    const depth = parentRun?.depth ?? 0
    if (depth >= 1) return { output: "No se permite anidar subagentes.", isError: true }
    const parent = this.store.get(parentCtx.sessionID)
    const agentName = input.agent && this.agents.has(input.agent) ? input.agent : "general"
    const provider = parentRun?.provider ?? this.options.provider
    const model = parentRun?.model ?? this.options.model
    const child = this.store.create({
      title: input.description,
      directory: parent?.directory ?? process.cwd(),
      parentID: parentCtx.sessionID,
      agent: agentName,
      providerID: provider.id,
      modelID: model.id,
    })
    try {
      const result = await this.run({
        sessionID: child.id,
        prompt: input.prompt,
        agent: agentName,
        signal: parentCtx.abort,
        depth: depth + 1,
        provider,
        model,
        effort: parentRun?.effort,
      })
      return {
        title: input.description,
        output: result.text || (result.error ? `Error del subagente: ${result.error}` : "(sin respuesta)"),
        metadata: { sessionID: child.id, steps: result.steps },
        isError: Boolean(result.error),
      }
    } finally {
      // nada que limpiar: la profundidad viaja por contexto, no por estado compartido
    }
  }

  /** Summarize a session and store the compaction marker. */
  async compact(sessionID: string): Promise<{ summary: string }> {
    const session = this.store.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const provider = this.options.provider
    const model = this.options.model
    const history = this.store.history(sessionID)
    const transcript = history
      .map((message) => `${message.role.toUpperCase()}: ${truncate(message.parts.map((part) => (part.type === "text" ? part.text : part.type)).join(" "), 1500)}`)
      .join("\n\n")
    let summary = ""
    for await (const chunk of provider.stream({
      model: model.id,
      messages: [
        { role: "system", content: "Resume la conversación conservando objetivo, hechos, decisiones, archivos y pendientes. Español, máx 700 palabras." },
        { role: "user", content: transcript },
      ],
      temperature: 0,
      maxTokens: 2048,
      effort: this.options.effort,
    })) {
      if (chunk.type === "text") summary += chunk.text
      if (chunk.type === "error") throw new Error(chunk.error)
    }
    this.store.compact(sessionID, summary, provider.id, model.id)
    return { summary }
  }

  // ── /swarm ───────────────────────────────────────────────────────────────

  private appendPlainAssistant(sessionID: string, text: string, providerID: string, modelID: string): string {
    const message = this.store.addMessage(sessionID, "assistant", [{ id: id("prt"), type: "text", text }], { providerID, modelID })
    return message.id
  }

  private lastTurnMessages(sessionID: string): Message[] {
    const allMessages = this.store.messages(sessionID)
    let lastUserIndex = -1
    for (let index = allMessages.length - 1; index >= 0; index--) {
      if (allMessages[index]!.role === "user") {
        lastUserIndex = index
        break
      }
    }
    return lastUserIndex >= 0 ? allMessages.slice(lastUserIndex) : allMessages
  }

  /**
   * Orchestrates `/swarm <tarea>`:
   *  1. A planner call splits the task into 1..15 specialized subtasks.
   *  2. Each subtask gets its own child session + specialized agent definition.
   *  3. Up to 5 subagents run at the same time (hard cap).
   *  4. A final synthesis call merges the reports into the answer stored in
   *     the parent session.
   */
  private async runSwarm(ctx: {
    session: Session
    agent: AgentDefinition
    provider: Provider
    model: ModelInfo
    effort?: ReasoningEffort
    config: LunesConfig
    task: string
    signal: AbortSignal
  }): Promise<SwarmOutcome> {
    const { session, provider, model, effort, config, task, signal } = ctx
    const concurrency = clampSwarmConcurrency(config.agent.swarmConcurrency ?? MAX_SWARM_CONCURRENCY)
    if (!task) {
      const text = [
        "Uso: /swarm <tarea>",
        "",
        `Reparte la tarea entre hasta ${MAX_SWARM_SUBAGENTS} subagentes especializados que creo para la ocasión, con un máximo de ${MAX_SWARM_CONCURRENCY} trabajando a la vez, e integra los resultados en una sola respuesta.`,
        "",
        "Ejemplo: /swarm crea un juego de snake en 3D en un solo HTML y pruébalo",
      ].join("\n")
      const messageID = this.appendPlainAssistant(session.id, text, provider.id, model.id)
      return { messageID, text, usage: { input: 0, output: 0 }, cost: 0, steps: 1, aborted: false, total: 0, ok: 0, failed: 0 }
    }

    const usageTotal: TokenUsage = { input: 0, output: 0 }
    let costTotal = 0
    let steps = 0
    /** Accumulate into the run totals; only the parent's own calls are billed to the parent session. */
    const addUsage = (usage: TokenUsage, addToSession = true): void => {
      usageTotal.input += usage.input
      usageTotal.output += usage.output
      if (usage.reasoning) usageTotal.reasoning = (usageTotal.reasoning ?? 0) + usage.reasoning
      if (usage.cacheRead) usageTotal.cacheRead = (usageTotal.cacheRead ?? 0) + usage.cacheRead
      if (usage.cacheWrite) usageTotal.cacheWrite = (usageTotal.cacheWrite ?? 0) + usage.cacheWrite
      const cost = (usage.input * model.inputPrice + usage.output * model.outputPrice) / 1_000_000
      costTotal += cost
      if (addToSession) this.store.addUsage(session.id, usage, cost)
    }

    if (signal.aborted) {
      const text = "Enjambre cancelado antes de empezar."
      const messageID = this.appendPlainAssistant(session.id, text, provider.id, model.id)
      return { messageID, text, usage: usageTotal, cost: costTotal, steps: 0, aborted: true, total: 0, ok: 0, failed: 0 }
    }

    // 1. Plan from the main model.
    const plannerPrompt = [
      `Tarea del usuario: ${task}`,
      "",
      "Eres el planificador de un enjambre de subagentes de L.U.N.E.S. Divide la tarea en el número de subtareas independientes que haga falta (entre 1 y 15). " +
        "Cada subtarea la ejecutará un subagente especializado en su propia sesión, compartiendo el mismo directorio de trabajo.",
      "",
      "Reglas:",
      `- Máximo ${MAX_SWARM_SUBAGENTS} subtareas; como mucho ${MAX_SWARM_CONCURRENCY} se ejecutan a la vez.`,
      "- Si la tarea es simple o atómica, usa 1 subtarea. Si implica crear o cambiar algo con varias responsabilidades (por ejemplo un juego: diseño visual, motor 3D, lógica, controles/UI, pruebas), divide en 3-8 subtareas claras y especializadas.",
      "- Asigna a cada subtarea un rol especializado distinto y un prompt autosuficiente (incluye contexto, archivos concretos que posee, qué debe entregar y cómo verificarlo).",
      "- Evita que dos subtareas escriban el mismo archivo a la vez: si comparten un archivo, dale a cada una archivos parciales distintos o responsabilidades de solo lectura, y que una integre al final.",
      '- Usa "agent":"explore" solo para investigación de solo lectura; "general" para trabajo con herramientas.',
      "",
      "Responde SOLO con JSON válido, sin texto alrededor, con esta forma:",
      '{"strategy":"una frase con el reparto","subtasks":[{"title":"título corto","role":"especialidad","agent":"general","prompt":"instrucciones completas"}]}',
    ].join("\n")

    let planText = ""
    let plannerUsage: TokenUsage = { input: 0, output: 0 }
    for await (const chunk of provider.stream({
      model: model.id,
      messages: [
        { role: "system", content: "Planificas enjambres de subagentes. Devuelves JSON válido." },
        { role: "user", content: plannerPrompt },
      ],
      temperature: 0.2,
      maxTokens: Math.min(model.outputLimit, SWARM_MAX_OUTPUT_TOKENS),
      signal,
      effort,
    })) {
      if (chunk.type === "text") planText += chunk.text
      else if (chunk.type === "usage") plannerUsage = chunk.usage
      else if (chunk.type === "error") throw new Error(chunk.error)
      else if (chunk.type === "finish" && chunk.reason === "aborted") break
    }
    if (!plannerUsage.input && !plannerUsage.output) {
      plannerUsage = { input: estimateTokens(plannerPrompt), output: estimateTokens(planText) }
    }
    addUsage(plannerUsage)
    steps++

    let plan = parseSwarmPlan(planText, MAX_SWARM_SUBAGENTS)
    if (plan.subtasks.length === 0) {
      // Segundo intento con un recordatorio corto: un modelo con mucho razonamiento puede
      // agotar el presupuesto de salida antes de escribir el JSON.
      let retryText = ""
      let retryUsage: TokenUsage = { input: 0, output: 0 }
      try {
        for await (const chunk of provider.stream({
          model: model.id,
          messages: [
            { role: "system", content: "Planificas enjambres de subagentes. Devuelves SOLO JSON válido, sin texto ni markdown." },
            {
              role: "user",
              content: `Tarea: ${task}\n\nDevuelve SOLO JSON válido con esta forma exacta (máx. ${MAX_SWARM_SUBAGENTS} subtareas; usa 3-8 si hay varias responsabilidades):\n{"strategy":"...","subtasks":[{"title":"...","role":"...","agent":"general","prompt":"..."}]}`,
            },
          ],
          temperature: 0.2,
          maxTokens: Math.min(model.outputLimit, SWARM_MAX_OUTPUT_TOKENS),
          signal,
          effort,
        })) {
          if (chunk.type === "text") retryText += chunk.text
          else if (chunk.type === "usage") retryUsage = chunk.usage
          else if (chunk.type === "error") break
          else if (chunk.type === "finish" && chunk.reason === "aborted") break
        }
      } catch {
        // Si el segundo intento falla se usa el plan de respaldo.
      }
      if (retryText.trim()) {
        if (!retryUsage.input && !retryUsage.output) {
          retryUsage = { input: estimateTokens(task), output: estimateTokens(retryText) }
        }
        addUsage(retryUsage)
        steps++
        plan = parseSwarmPlan(retryText, MAX_SWARM_SUBAGENTS)
      }
    }
    if (plan.subtasks.length === 0) {
      // Fallback: si el planificador no devuelve JSON válido, un único subagente hace la tarea completa.
      plan = {
        strategy: "Plan de respaldo: un solo subagente ejecuta la tarea completa.",
        subtasks: [{ title: task.slice(0, 60), role: "generalista", agent: "general", prompt: task }],
      }
    }
    const subtasks: SwarmSubtask[] = plan.subtasks.slice(0, MAX_SWARM_SUBAGENTS)

    this.emit({
      type: "swarm.plan",
      sessionID: session.id,
      total: subtasks.length,
      maxSubagents: MAX_SWARM_SUBAGENTS,
      concurrency,
      strategy: plan.strategy || undefined,
      subtasks: subtasks.map((subtask, index) => ({ index: index + 1, title: subtask.title, role: subtask.role, agent: subtask.agent })),
    })

    // 2. Child sessions + specialized agent definitions.
    const dynamicAgents: string[] = []
    const children: Array<{ id: string; index: number; subtask: SwarmSubtask; agentName: string }> = []
    for (let i = 0; i < subtasks.length; i++) {
      const subtask = subtasks[i]!
      const index = i + 1
      const safeSlug = slugify(subtask.role || subtask.title).slice(0, 24) || `agente-${index}`
      let agentName = `swarm-${index}-${safeSlug}`
      while (this.agents.has(agentName)) agentName = `${agentName}-${Math.floor(Math.random() * 1000)}`
      this.agents.set(agentName, {
        name: agentName,
        description: `Subagente del enjambre: ${subtask.role}`,
        mode: "subagent",
        tools: subtask.agent === "explore" ? READ_ONLY_TOOLS : undefined,
        prompt:
          `Eres un subagente especializado creado por L.U.N.E.S. para un enjambre. Tu especialidad: ${subtask.role}. ` +
          "Trabajas en tu propia sesión sobre el mismo directorio que el resto del enjambre: limítate a tu parte, no pises archivos de otras subtareas y entrega el resultado concreto. " +
          "Al terminar responde con un informe breve: qué hiciste, archivos creados/modificados y cómo lo comprobaste.",
      })
      dynamicAgents.push(agentName)
      const child = this.store.create({
        title: `⚡ ${index}/${subtasks.length} · ${subtask.title}`.slice(0, 90),
        directory: session.directory,
        parentID: session.id,
        agent: agentName,
        providerID: provider.id,
        modelID: model.id,
        metadata: {
          swarm: true,
          swarmParent: session.id,
          swarmIndex: index,
          swarmTotal: subtasks.length,
          swarmRole: subtask.role,
          swarmTask: task,
        },
      })
      children.push({ id: child.id, index, subtask, agentName })
    }

    const updateParentMeta = (patch: Record<string, unknown>): void => {
      const fresh = this.store.get(session.id)
      if (!fresh) return
      this.store.update(session.id, { metadata: { ...fresh.metadata, ...patch } })
    }
    const childIDs = children.map((child) => child.id)
    updateParentMeta({ swarm: { active: true, startedAt: now(), total: subtasks.length, concurrency, strategy: plan.strategy, childIDs } })

    // 3. Run up to `concurrency` (max 5) subtasks at a time.
    const results = await runWithConcurrency(children, concurrency, async (child) => {
      const { index, subtask, id: childID, agentName } = child
      this.emit({
        type: "swarm.subtask.start",
        sessionID: session.id,
        index,
        total: subtasks.length,
        title: subtask.title,
        role: subtask.role,
        agent: subtask.agent,
        dynamicAgent: agentName,
        childSessionID: childID,
      })
      const startedAt = Date.now()
      const childPrompt = [
        `Tarea completa del usuario: ${task}`,
        "",
        `Tu parte (subagente ${index}/${subtasks.length} · ${subtask.role}):`,
        subtask.prompt,
        "",
        "Instrucciones del enjambre:",
        "- Eres uno de varios subagentes que trabajan a la vez en el mismo directorio: quédate en tu parte y no modifiques archivos reservados a otras subtareas.",
        "- Si la tarea pide creación de archivos, créalos con rutas concretas y verifica que funcionan antes de responder.",
        "- Tu respuesta final debe ser un informe concreto de lo entregado (archivos + verificación).",
      ].join("\n")
      try {
        const result = await this.run({
          sessionID: childID,
          prompt: childPrompt,
          agent: child.agentName,
          signal,
          depth: 1,
          provider,
          model,
          effort,
        })
        // La sesión hija ya sumó su uso a sí misma; aquí solo se acumulan los totales del turno.
        addUsage(result.usage, false)
        steps += result.steps
        const ok = !result.error && !result.aborted
        const failure = result.aborted ? "cancelado" : result.error
        this.emit({
          type: "swarm.subtask.end",
          sessionID: session.id,
          index,
          total: subtasks.length,
          title: subtask.title,
          role: subtask.role,
          agent: subtask.agent,
          dynamicAgent: agentName,
          childSessionID: childID,
          ok,
          aborted: result.aborted,
          steps: result.steps,
          ms: Date.now() - startedAt,
          preview: truncate(result.text.replace(/\s+/g, " ").trim(), 240),
          ...(failure ? { error: failure } : {}),
        })
        return { index, title: subtask.title, role: subtask.role, ok, aborted: result.aborted, text: result.text, error: failure, sessionID: childID, steps: result.steps }
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught)
        this.emit({
          type: "swarm.subtask.end",
          sessionID: session.id,
          index,
          total: subtasks.length,
          title: subtask.title,
          role: subtask.role,
          agent: subtask.agent,
          dynamicAgent: agentName,
          childSessionID: childID,
          ok: false,
          aborted: signal.aborted,
          steps: 0,
          ms: Date.now() - startedAt,
          preview: message,
          error: message,
        })
        return { index, title: subtask.title, role: subtask.role, ok: false, aborted: signal.aborted, text: "", error: message, sessionID: childID, steps: 0 }
      }
    })

    const okCount = results.filter((result) => result.ok).length
    const failedCount = results.length - okCount
    const aborted = signal.aborted || results.some((result) => result.aborted)

    // 4. Synthesis: the main model merges the reports into the final answer.
    // If the user cancelled the swarm, don't spend another model call: leave a clear summary.
    const synthesisPrompt = [
      `Tarea original del usuario: ${task}`,
      "",
      plan.strategy ? `Estrategia del enjambre: ${plan.strategy}` : "",
      "",
      `Resultados de ${results.length} subagentes (${okCount} correctos, ${failedCount} con error):`,
      ...results.map((result) =>
        [
          `── Subagente ${result.index}/${results.length}: ${result.title} (${result.role}) · ${result.ok ? "OK" : "ERROR"} · sesión ${result.sessionID} · ${result.steps} pasos`,
          result.ok ? truncate(result.text || "(sin texto)", 6000) : `ERROR: ${result.error ?? "falló sin detalle"}`,
        ].join("\n"),
      ),
      "",
      "Integra todos los resultados en una respuesta final única para el usuario, en su idioma y con tu voz. " +
        "Verifica que lo entregado cumple la tarea original, resume qué se hizo, lista los archivos y comandos concretos y señala con claridad cualquier parte que haya fallado o quede pendiente. No inventes nada.",
    ]
      .filter((line) => line !== undefined)
      .join("\n")

    let synthesis = ""
    let synthesisUsage: TokenUsage = { input: 0, output: 0 }
    if (!aborted) {
      try {
        for await (const chunk of provider.stream({
          model: model.id,
          messages: [
            { role: "system", content: "Eres L.U.N.E.S. y respondes al usuario tras coordinar un enjambre de subagentes. Sintetiza los resultados con tu personalidad." },
            { role: "user", content: synthesisPrompt },
          ],
          temperature: config.agent.temperature,
          maxTokens: Math.min(model.outputLimit, SWARM_MAX_OUTPUT_TOKENS),
          signal,
          effort,
        })) {
          if (chunk.type === "text") synthesis += chunk.text
          else if (chunk.type === "usage") synthesisUsage = chunk.usage
          else if (chunk.type === "error") throw new Error(chunk.error)
          else if (chunk.type === "finish" && chunk.reason === "aborted") break
        }
      } catch (caught) {
        synthesis =
          `No pude sintetizar los resultados con el modelo (${caught instanceof Error ? caught.message : String(caught)}). Resultados de los subagentes:\n\n` +
          results
            .map((result) => `${result.index}. ${result.ok ? "✓" : "✗"} ${result.title}: ${result.ok ? truncate(result.text || "(sin texto)", 400) : result.aborted ? "cancelado" : result.error}`)
            .join("\n")
      }
    }
    if (!synthesis.trim()) {
      synthesis = [
        aborted
          ? `Enjambre cancelado: ${okCount}/${results.length} subagentes completaron antes de cancelar.`
          : `Enjambre completado: ${okCount}/${results.length} subagentes correctos.`,
        ...results.map(
          (result) =>
            `${result.index}. ${result.ok ? "✓" : "✗"} ${result.title}${
              result.ok
                ? ` — ${truncate(result.text.replace(/\s+/g, " ").trim(), 200) || "(sin texto)"}`
                : ` — ${result.aborted ? "cancelado" : result.error ?? "error"}`
            }`,
        ),
      ].join("\n")
    }
    if (!synthesisUsage.input && !synthesisUsage.output) {
      synthesisUsage = { input: estimateTokens(synthesisPrompt), output: estimateTokens(synthesis) }
    }
    addUsage(synthesisUsage)
    steps++

    const finalMessage = this.store.addMessage(session.id, "assistant", [{ id: id("prt"), type: "text", text: synthesis }], {
      providerID: provider.id,
      modelID: model.id,
    })
    const synthesisCost = (synthesisUsage.input * model.inputPrice + synthesisUsage.output * model.outputPrice) / 1_000_000
    this.store.updateMessage(finalMessage.id, { tokens: synthesisUsage, cost: synthesisCost })
    updateParentMeta({
      swarm: {
        active: false,
        finishedAt: now(),
        aborted,
        total: subtasks.length,
        ok: okCount,
        failed: failedCount,
        concurrency,
        strategy: plan.strategy,
        childIDs,
      },
    })

    // Limpia las definiciones dinámicas de agentes una vez terminado el enjambre.
    for (const name of dynamicAgents) this.removeAgent(name)

    return {
      messageID: finalMessage.id,
      text: synthesis,
      usage: usageTotal,
      cost: costTotal,
      steps,
      aborted,
      total: subtasks.length,
      ok: okCount,
      failed: failedCount,
    }
  }
}

interface SwarmOutcome {
  messageID: string
  text: string
  usage: TokenUsage
  cost: number
  steps: number
  error?: string
  aborted: boolean
  total: number
  ok: number
  failed: number
}

export function permissionPattern(tool: string, input: Record<string, unknown>): string {
  switch (tool) {
    case "read":
    case "write":
    case "edit":
      return String(input.path ?? "*")
    case "patch":
      return "*"
    case "bash":
      return String(input.command ?? "*")
    case "webfetch":
      return String(input.url ?? "*")
    case "grep":
    case "glob":
      return String(input.pattern ?? "*")
    case "task":
      return String(input.description ?? "*")
    default:
      return "*"
  }
}
