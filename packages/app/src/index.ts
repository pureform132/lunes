/**
 * Composition root: wires the agent runtime with memory, auto-skills, kanban,
 * adia and MCP. Both the desktop server and the TUI build on this class.
 */
import type { Database } from "bun:sqlite"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import type { AgentRuntime, ApiKeyStatus, ChatMessage, CommandOutcome, EventBus, KanbanCard, LunesConfig, McpServerConfig, McpServerState, ModelInfo, PermissionAsker, PermissionMode, PermissionModeInfo, PermissionRequest, Provider, ProviderConfig, ReasoningEffort, RunEvent, RunResult, Session, Skill, TokenUsage, ToolCallPart, ToolRegistry } from "@lunes/core"
import {
  AgentRuntime as Runtime,
  AutomationStore,
  BUILTIN_COMMANDS,
  EventBus as Bus,
  MAX_SWARM_CONCURRENCY,
  MAX_SWARM_SUBAGENTS,
  McpManager,
  McpOAuth,
  PERMISSION_MODES,
  PermissionManager,
  PluginManager,
  REASONING_EFFORTS,
  SessionStore,
  SkillStore,
  SnapshotManager,
  ToolRegistry as Registry,
  apiKeyStatus,
  commandHelpLines,
  createProvider,
  databasePath,
  deleteApiKey as deleteStoredApiKey,
  denyAsker,
  discoverSkills,
  effortLabel,
  ensureLunesDirs,
  estimateTokens,
  events as globalEvents,
  expandCommand,
  findBuiltinCommand,
  globalConfigPath,
  historyToChat,
  isReasoningEffort,
  loadCommands,
  loadConfig,
  lunesHome,
  memoryDir,
  now,
  openDatabase,
  parseSlashCommand,
  patchGlobalConfig,
  personaPath,
  queryAll,
  queryOne,
  run,
  saveApiKey,
  schemaVersion,
  id,
  skillsDir,
  skillsPromptIndex,
  builtinTools,
  todoTools,
  vcsDiff,
  vcsStatus,
  vcsTools,
  vcsWorktrees,
} from "@lunes/core"
import { MemoryStore, consolidateMemories, createMemoryHooks, memoryTools } from "@lunes/memory"
import { AutoSkillCurator } from "@lunes/autoskills"
import { KanbanBoard, KanbanDispatcher, kanbanTools, type KanbanExecOutcome } from "@lunes/kanban"
import { AidaBridge, adiaTools } from "@lunes/adia"

export interface LunesAppOptions {
  directory?: string
  config?: LunesConfig
  asker?: PermissionAsker
  onPermissionRequest?: (request: PermissionRequest) => void
  onEvent?: (event: RunEvent) => void
  bus?: EventBus
  startMcp?: boolean
  startKanban?: boolean
  enableSubagents?: boolean
  database?: Database
  /** Test/demo injection: bypass provider construction. */
  provider?: Provider
  model?: ModelInfo
  /** Interactive question handler for the `question` tool. */
  askQuestion?: (info: { question: string; options?: string[]; sessionID: string; messageID: string }) => Promise<string | undefined>
}

// ── Prompt inbox (queue + steer) ───────────────────────────────────────────

export type InboxStatus = "pending" | "running" | "done" | "error" | "cancelled"

export interface InboxItem {
  id: string
  sessionID: string
  prompt: string
  agent?: string
  mode: "queue" | "steer"
  status: InboxStatus
  result?: string
  files?: Array<{ path: string; mime?: string }>
  attempts?: number
  /** PID of the process that owns the running item (used by crash recovery). */
  ownerPID?: number
  createdAt: number
  startedAt?: number
  finishedAt?: number
}

interface InboxRow {
  id: string
  session_id: string
  prompt: string
  agent: string | null
  mode: "queue" | "steer"
  status: InboxStatus
  result: string | null
  files: string | null
  attempts: number
  owner_pid: number | null
  heartbeat_at: number | null
  created_at: number
  started_at: number | null
  finished_at: number | null
}

/** True when a PID belongs to a live process (EPERM = exists but another user). */
function isProcessAlive(pid?: number | null): boolean {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: string }).code === "EPERM"
  }
}

function mapInboxItem(row: InboxRow): InboxItem {
  let files: Array<{ path: string; mime?: string }> | undefined
  try {
    const parsed = JSON.parse(row.files || "[]") as Array<{ path: string; mime?: string }>
    if (parsed.length > 0) files = parsed
  } catch {
    files = undefined
  }
  return {
    id: row.id,
    sessionID: row.session_id,
    prompt: row.prompt,
    agent: row.agent ?? undefined,
    mode: row.mode,
    status: row.status,
    result: row.result ?? undefined,
    files,
    attempts: row.attempts ?? 0,
    ownerPID: row.owner_pid ?? undefined,
    createdAt: row.created_at,
    startedAt: row.started_at ?? undefined,
    finishedAt: row.finished_at ?? undefined,
  }
}

export class LunesApp {
  /** Base working directory for NEW sessions (changeable live via setWorkdir). */
  directory: string
  readonly config: LunesConfig
  readonly bus: EventBus
  readonly db: Database
  readonly store: SessionStore
  provider: Provider
  model: ModelInfo
  models: ModelInfo[]
  readonly tools: ToolRegistry
  readonly permissions: PermissionManager
  readonly memory: MemoryStore
  readonly skills: SkillStore
  readonly curator: AutoSkillCurator
  readonly kanban: KanbanBoard
  readonly adia: AidaBridge
  readonly runtime: AgentRuntime
  readonly plugins: PluginManager
  readonly snapshots: SnapshotManager
  readonly automations: AutomationStore
  mcp?: McpManager
  mcpOAuth: McpOAuth
  private mcpConnecting?: Promise<void>
  private dispatcher?: KanbanDispatcher
  /** Remote + configured model catalog per provider (merged on every refresh). */
  private readonly catalog = new Map<string, ModelInfo[]>()
  private catalogUpdatedAt = 0
  private catalogRefreshing?: Promise<void>
  private readonly activeSessions = new Set<string>()
  private readonly inboxWaiters = new Map<string, Array<{ resolve: (result: RunResult) => void; reject: (error: unknown) => void }>>()
  private automationScheduler?: ReturnType<typeof setInterval>

  private constructor(parts: {
    directory: string
    config: LunesConfig
    bus: EventBus
    db: Database
    store: SessionStore
    provider: Provider
    model: ModelInfo
    models: ModelInfo[]
    tools: ToolRegistry
    permissions: PermissionManager
    memory: MemoryStore
    skills: SkillStore
    curator: AutoSkillCurator
    kanban: KanbanBoard
    adia: AidaBridge
    runtime: AgentRuntime
    plugins: PluginManager
    snapshots: SnapshotManager
    automations: AutomationStore
    mcp?: McpManager
    mcpOAuth: McpOAuth
  }) {
    this.directory = parts.directory
    this.config = parts.config
    this.bus = parts.bus
    this.db = parts.db
    this.store = parts.store
    this.provider = parts.provider
    this.model = parts.model
    this.models = parts.models
    this.tools = parts.tools
    this.permissions = parts.permissions
    this.memory = parts.memory
    this.skills = parts.skills
    this.curator = parts.curator
    this.kanban = parts.kanban
    this.adia = parts.adia
    this.runtime = parts.runtime
    this.plugins = parts.plugins
    this.snapshots = parts.snapshots
    this.automations = parts.automations
    this.mcp = parts.mcp
    this.mcpOAuth = parts.mcpOAuth
  }

  static async create(options: LunesAppOptions = {}): Promise<LunesApp> {
    const initialDirectory = options.directory ?? process.cwd()
    const config = options.config ?? (await loadConfig(initialDirectory))
    // Persisted preferred workdir (desktop picker / LUNES_WORKDIR): unless the
    // caller pinned a directory explicitly, new sessions work there — like
    // launching the harness from that folder, and it survives app restarts.
    const preferred = !options.directory && config.workdir ? resolve(initialDirectory, config.workdir) : initialDirectory
    const directory = existsSync(preferred) && statSync(preferred).isDirectory() ? preferred : initialDirectory
    ensureLunesDirs()
    const bus = options.bus ?? globalEvents
    const db = options.database ?? openDatabase()
    const store = new SessionStore(db)

    const providerConfig = config.providers[config.provider]
    if (!providerConfig && !options.provider) throw new Error(`Proveedor no configurado: ${config.provider}`)
    const provider = options.provider ?? createProvider(providerConfig!, { retries: config.agent.retries })
    // Modelos configurados primero (arranque inmediato); el catálogo remoto se
    // refresca en segundo plano para no bloquear la TUI ni el servidor.
    const configuredModels: ModelInfo[] = Object.entries(providerConfig?.models ?? {}).map(([modelID, info]) => ({
      id: modelID,
      providerID: provider.id,
      name: info.name ?? modelID,
      contextWindow: info.contextWindow ?? 131072,
      outputLimit: info.outputLimit ?? 16384,
      supportsTools: info.supportsTools ?? true,
      supportsReasoning: info.supportsReasoning ?? false,
      inputPrice: info.inputPrice ?? 0,
      outputPrice: info.outputPrice ?? 0,
    }))
    const useConfiguredFirst = !options.provider && options.model === undefined && configuredModels.length > 0
    const models = useConfiguredFirst ? configuredModels : await provider.models()
    const model =
      options.model ??
      models.find((entry) => entry.id === config.model) ??
      models[0] ?? {
        id: config.model,
        providerID: provider.id,
        name: config.model,
        contextWindow: 131072,
        outputLimit: 16384,
        supportsTools: true,
        supportsReasoning: false,
        inputPrice: 0,
        outputPrice: 0,
      }

    const tools = new Registry().register(...builtinTools())
    const permissions = new PermissionManager(
      config.permissions,
      options.asker ?? denyAsker,
      options.onPermissionRequest,
      new Map(),
      config.permissionMode,
    )

    const memory = new MemoryStore(db, { dir: memoryDir() })
    await memory.init()
    const memoryHooks = createMemoryHooks({
      store: memory,
      tokenBudget: config.memory.tokenBudget,
      halfLifeDays: config.memory.decayHalfLifeDays,
      injectSoul: config.memory.enabled && config.memory.injectSoul,
    })

    const skills = new SkillStore(db)
    await discoverSkills({ directory, store: skills, extraPaths: config.skills.paths })
    const curator = new AutoSkillCurator({
      db,
      store: skills,
      registry: tools,
      skillsDir: skillsDir(),
      approval: config.skills.approval,
      minOccurrences: config.skills.minOccurrences,
      bus,
    })

    const kanban = new KanbanBoard(db)
    const adia = new AidaBridge({
      baseURL: config.adia.baseURL,
      token: process.env[config.adia.tokenEnv],
      timeoutMs: config.adia.timeoutMs,
    })
    tools.register(...memoryTools(memory), ...kanbanTools(kanban), ...adiaTools(adia), ...todoTools(db), ...vcsTools())

    const plugins = new PluginManager({
      directory,
      bus,
      extraPaths: config.plugins?.paths ?? [],
    })
    if (config.plugins?.enabled !== false) {
      await plugins.load()
      tools.register(...plugins.tools())
    }
    const snapshots = new SnapshotManager(db)
    const automations = new AutomationStore(db)

    const mcpOAuth = new McpOAuth()
    let mcp: McpManager | undefined
    if (options.startMcp === true && Object.keys(config.mcp.servers).length > 0) {
      mcp = new McpManager(config.mcp.servers, bus, mcpOAuth, () => {
        if (mcp) tools.register(...mcp.tools())
      })
      await mcp.start()
      tools.register(...mcp.tools())
    }

    const runtime = new Runtime({
      db,
      config,
      store,
      provider,
      model,
      effort: config.effort,
      tools,
      permissions,
      bus,
      onEvent: options.onEvent,
      enableSubagents: options.enableSubagents,
      askQuestion: options.askQuestion,
      snapshots,
      hooks: {
        toolBefore: (context) => plugins.runToolBefore(context),
        toolAfter: (context) => plugins.runToolAfter(context),
        sessionEnd: (context) => plugins.runSessionEnd(context),
      },
      intelligence: {
        systemPromptBlock: memoryHooks.systemPromptBlock,
        skillsIndex: async () => skillsPromptIndex(skills.list()),
        activeSkills: async ({ prompt }) => activateMatchingSkills(skills, prompt),
        loadSkill: async (name) => {
          const skill = skills.list({ status: "active" }).find((entry) => entry.name.toLowerCase() === name.trim().toLowerCase())
          if (!skill) return undefined
          skills.recordUsage(skill.name)
          return skill
        },
        afterTurn: async (info) => {
          await memoryHooks.afterTurn?.(info)
          if (config.skills.autoCreate) curator.observe(info)
        },
      },
    })

    const app = new LunesApp({
      directory,
      config,
      bus,
      db,
      store,
      provider,
      model,
      models,
      tools,
      permissions,
      memory,
      skills,
      curator,
      kanban,
      adia,
      runtime,
      plugins,
      snapshots,
      automations,
      mcp,
      mcpOAuth,
    })
    if (options.startKanban) app.startKanban()
    app.catalog.set(provider.id, mergeModelLists(configuredModels, models))
    if (!options.provider) {
      // Refresca el catálogo remoto de TODOS los proveedores sin bloquear el arranque.
      void app.refreshCatalog(true).catch(() => {})
    }
    return app
  }

  /**
   * Loads the model list of every enabled provider (`/models`) and merges it
   * into the catalog, so NVIDIA's ~30 models and Google's ~75 all show up,
   * not just the configured ones. Cached for 60 s unless `force` is true.
   */
  async refreshCatalog(force = false): Promise<void> {
    if (!force && Date.now() - this.catalogUpdatedAt < 60_000) return
    if (this.catalogRefreshing) return this.catalogRefreshing
    this.catalogRefreshing = (async () => {
      const providerConfigs = Object.values(this.config.providers).filter((entry) => entry.enabled !== false)
      await Promise.all(
        providerConfigs.map(async (providerConfig) => {
          try {
            const provider =
              providerConfig.id === this.provider.id
                ? this.provider
                : createProvider(providerConfig, { retries: 0 })
            const fetched = await provider.models()
            const configured = configuredModelInfos(providerConfig)
            const previous = this.catalog.get(providerConfig.id) ?? []
            this.catalog.set(providerConfig.id, mergeModelLists(configured, fetched, previous))
          } catch {
            // Un proveedor caído no tumba el catálogo de los demás.
          }
        }),
      )
      this.catalogUpdatedAt = Date.now()
      const count = [...this.catalog.values()].reduce((sum, list) => sum + list.length, 0)
      this.bus.emit("models.refreshed", { providerID: this.provider.id, count })
    })().finally(() => {
      this.catalogRefreshing = undefined
    })
    return this.catalogRefreshing
  }

  /** Known models of one provider (configured + remote catalog, deduplicated). */
  catalogModels(providerID: string): ModelInfo[] {
    const providerConfig = this.config.providers[providerID]
    if (!providerConfig) return []
    const configured = configuredModelInfos(providerConfig)
    const active = providerConfig.id === this.provider.id ? this.models : []
    return mergeModelLists(configured, active, this.catalog.get(providerID) ?? [])
  }

  // ── Scheduled automations ────────────────────────────────────────────────

  startAutomations(tickMs?: number): void {
    this.stopAutomations()
    const interval = Math.max(500, tickMs ?? this.config.automations?.tickMs ?? 15_000)
    this.automationScheduler = setInterval(() => void this.tickAutomations(), interval)
    void this.tickAutomations()
    this.bus.emit("automation.scheduler", { state: "started", tickMs: interval })
  }

  stopAutomations(): void {
    if (this.automationScheduler) clearInterval(this.automationScheduler)
    this.automationScheduler = undefined
  }

  /** Run every automation whose nextRunAt is due; returns the ids claimed. */
  async tickAutomations(at: number = now()): Promise<string[]> {
    const claimed: string[] = []
    for (const candidate of this.automations.due(at)) {
      const claimedAutomation = this.automations.claim(candidate.id, at)
      if (!claimedAutomation) continue
      claimed.push(claimedAutomation.id)
      this.bus.emit("automation.run", { id: claimedAutomation.id, name: claimedAutomation.name })
      void this.executeAutomation(claimedAutomation)
    }
    return claimed
  }

  /** Execute one automation as a fresh agent session. */
  async executeAutomation(automation: ReturnType<AutomationStore["get"]> & object): Promise<void> {
    const session = this.createSession({ title: `Automatización: ${automation.name}`, agent: automation.agent ?? this.config.kanban.dispatcherAgent })
    try {
      const result = await this.runPrompt({ sessionID: session.id, prompt: automation.prompt, agent: automation.agent })
      this.automations.finish(automation.id, { status: result.error ? `error: ${result.error}` : "ok", sessionID: session.id })
      this.bus.emit("automation.finished", { id: automation.id, sessionID: session.id, ok: !result.error })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.automations.finish(automation.id, { status: `error: ${message}`, sessionID: session.id })
      this.bus.emit("automation.finished", { id: automation.id, sessionID: session.id, ok: false, error: message })
    }
  }

  /** Re-scan plugin directories and register their tools again. */
  async reloadPlugins(): Promise<ReturnType<PluginManager["list"]>> {
    const list = await this.plugins.load()
    this.tools.register(...this.plugins.tools())
    return list
  }

  /**
   * Switch provider/model at runtime (provider must exist in config.providers).
   * When `sessionID` is given, that session records the new provider/model;
   * runs already in flight keep their own snapshot.
   */
  async setModel(providerID: string, modelID: string, sessionID?: string): Promise<ModelInfo> {
    const providerConfig = this.config.providers[providerID]
    if (!providerConfig) throw new Error(`Proveedor no configurado: ${providerID}`)
    const provider = createProvider(providerConfig, { retries: this.config.agent.retries })
    const configured = configuredModelInfos(providerConfig)
    const cached = this.catalog.get(providerID) ?? []
    // Si el modelo ya está en el catálogo (configurado o remoto cacheado) no hace falta
    // esperar a /models: el cambio es inmediato y no falla si el proveedor no responde.
    let models = mergeModelLists(configured, providerID === this.provider.id ? this.models : [], cached)
    if (!models.some((entry) => entry.id === modelID)) {
      const remote = await provider.models()
      models = mergeModelLists(configured, remote, models)
    }
    const model = models.find((entry) => entry.id === modelID)
    if (!model) throw new Error(`Modelo no encontrado en ${providerConfig.name}: ${modelID}`)
    this.catalog.set(providerID, mergeModelLists(models, cached))
    this.provider = provider
    this.model = model
    this.models = models
    this.runtime.setModel(provider, model)
    // Persist as the startup default (like effort): the last model you picked
    // is the one you come back to in TUI and desktop, no re-selecting needed.
    try {
      patchGlobalConfig({ provider: providerID, model: modelID })
      this.config.provider = providerID
      this.config.model = modelID
    } catch {
      // Persistence must never break a model switch.
    }
    if (sessionID) {
      const session = this.store.get(sessionID)
      if (session) this.store.update(sessionID, { providerID, modelID })
    }
    this.bus.emit("model.changed", { providerID, modelID, model, sessionID })
    return model
  }

  /** Full catalog for the model selector: every provider's configured + remote models. */
  listAllModels(): Array<{ providerID: string; providerName: string; id: string; name: string; contextWindow: number; supportsTools: boolean; supportsReasoning: boolean; active: boolean }> {
    const out: Array<{ providerID: string; providerName: string; id: string; name: string; contextWindow: number; supportsTools: boolean; supportsReasoning: boolean; active: boolean }> = []
    for (const providerConfig of Object.values(this.config.providers)) {
      if (providerConfig.enabled === false) continue
      const configured = configuredModelInfos(providerConfig)
      const active = providerConfig.id === this.provider.id ? this.models : []
      const catalog = this.catalog.get(providerConfig.id) ?? []
      for (const model of mergeModelLists(configured, active, catalog)) {
        out.push({
          providerID: providerConfig.id,
          providerName: providerConfig.name,
          id: model.id,
          name: model.name,
          contextWindow: model.contextWindow,
          supportsTools: model.supportsTools,
          supportsReasoning: model.supportsReasoning,
          active: providerConfig.id === this.provider.id && model.id === this.model.id,
        })
      }
    }
    return out
  }

  createSession(input: { title?: string; directory?: string; agent?: string; parentID?: string } = {}): Session {
    return this.store.create({
      title: input.title ?? "Nueva sesión",
      directory: input.directory ?? this.directory,
      agent: input.agent ?? "build",
      parentID: input.parentID,
      providerID: this.provider.id,
      modelID: this.model.id,
    })
  }

  /** Slash commands and skills offered in the clients' command menu. */
  async listCommands(): Promise<Array<{ name: string; description: string; kind: "command" | "skill"; template?: string; usage?: string; category?: string; aliases?: string[]; args?: boolean; builtin?: boolean }>> {
    const custom = await loadCommands(this.directory)
    return [
      ...BUILTIN_COMMANDS.map((command) => ({
        name: command.name,
        description: command.description,
        kind: "command" as const,
        usage: command.usage,
        category: command.category,
        aliases: command.aliases,
        args: command.args,
        builtin: true,
      })),
      ...custom.map((command) => ({
        name: command.name,
        description: command.description || `Comando /${command.name}`,
        kind: "command" as const,
        template: command.template,
        usage: `/${command.name}`,
        category: "Personalizados",
        args: true,
        builtin: false,
      })),
      ...this.skills.list({ status: "active" }).map((skill) => ({
        name: `skill ${skill.name}`,
        description: skill.description,
        kind: "skill" as const,
        usage: `/skill ${skill.name}`,
        category: "Skills",
        builtin: false,
      })),
    ]
  }

  /** Expand a custom `/command args` prompt using `.lunes/commands/*.md`. */
  async expandPrompt(prompt: string): Promise<string> {
    const match = /^\/([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(prompt)
    if (!match) return prompt
    const name = match[1]!
    if (name === "skill") return prompt
    const commands = await loadCommands(this.directory)
    const command = commands.find((entry) => entry.name.toLowerCase() === name.toLowerCase())
    if (!command) return prompt
    return expandCommand(command.template, match[2] ?? "")
  }

  async runPrompt(input: {
    sessionID: string
    prompt: string
    agent?: string
    signal?: AbortSignal
    mode?: "queue" | "steer"
    files?: Array<{ path: string; mime?: string }>
  }): Promise<RunResult> {
    const expanded = await this.expandPrompt(input.prompt)
    const mode: "queue" | "steer" = input.mode === "steer" ? "steer" : "queue"
    const itemID = id("inb")
    const busy = this.activeSessions.has(input.sessionID)
    run(
      this.db,
      "INSERT INTO session_inbox(id, session_id, prompt, agent, mode, status, files, created_at, owner_pid, heartbeat_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      itemID,
      input.sessionID,
      expanded,
      input.agent ?? null,
      mode,
      busy ? "pending" : "running",
      JSON.stringify(input.files ?? []),
      now(),
      process.pid,
      now(),
    )
    this.bus.emit("session.inbox.enqueued", { sessionID: input.sessionID, itemID, mode, queued: busy })
    if (busy) return this.waitForInboxItem(itemID, input.signal)
    this.activeSessions.add(input.sessionID)
    try {
      return await this.runInboxItem(itemID, input.sessionID, expanded, input.agent, input.signal, input.files)
    } finally {
      // El resto de la cola sigue en segundo plano; la sesión permanece "activa" hasta vaciarla.
      // Se comprueba de forma síncrona antes de borrar la marca para no perder un prompt
      // que llegue justo entre el último drain y el delete.
      void this.drainInbox(input.sessionID)
        .then(() => {
          const pending = queryOne<{ id: string }>(
            this.db,
            "SELECT id FROM session_inbox WHERE session_id = ? AND status = 'pending' LIMIT 1",
            input.sessionID,
          )
          if (pending) void this.drainInbox(input.sessionID).finally(() => this.releaseSession(input.sessionID))
          else this.releaseSession(input.sessionID)
        })
        .catch(() => this.releaseSession(input.sessionID))
    }
  }

  private releaseSession(sessionID: string): void {
    const pending = queryOne<{ id: string }>(
      this.db,
      "SELECT id FROM session_inbox WHERE session_id = ? AND status = 'pending' LIMIT 1",
      sessionID,
    )
    if (pending) {
      void this.drainInbox(sessionID).finally(() => {
        if (!this.activeSessions.has(sessionID)) return
        this.releaseSession(sessionID)
      })
      return
    }
    this.activeSessions.delete(sessionID)
  }

  /** True when a session has a turn running (or queued). */
  isSessionActive(sessionID: string): boolean {
    return this.activeSessions.has(sessionID)
  }

  /** Inbox items for a session (queue + steer), oldest first. */
  listInbox(sessionID: string, options: { pendingOnly?: boolean } = {}): InboxItem[] {
    const rows = queryAll<InboxRow>(
      this.db,
      `SELECT * FROM session_inbox WHERE session_id = ? ${options.pendingOnly ? "AND status IN ('pending','running')" : ""} ORDER BY created_at, rowid`,
      sessionID,
    )
    return rows.map(mapInboxItem)
  }

  /** Cancel a pending inbox item (a running item is stopped with /abort). */
  cancelInboxItem(sessionID: string, itemID: string): boolean {
    const result = run(
      this.db,
      "UPDATE session_inbox SET status = 'cancelled', finished_at = ?, owner_pid = NULL, heartbeat_at = NULL WHERE id = ? AND session_id = ? AND status = 'pending'",
      now(),
      itemID,
      sessionID,
    )
    if (result.changes === 0) return false
    this.bus.emit("session.inbox.cancelled", { sessionID, itemID })
    for (const waiter of this.inboxWaiters.get(itemID) ?? []) waiter.reject(new Error("cancelado"))
    this.inboxWaiters.delete(itemID)
    return true
  }

  private waitForInboxItem(itemID: string, signal?: AbortSignal): Promise<RunResult> {
    return new Promise<RunResult>((resolve, reject) => {
      const list = this.inboxWaiters.get(itemID) ?? []
      list.push({ resolve, reject })
      this.inboxWaiters.set(itemID, list)
      if (!signal) return
      const onAbort = (): void => {
        run(this.db, "UPDATE session_inbox SET status = 'cancelled', finished_at = ?, owner_pid = NULL, heartbeat_at = NULL WHERE id = ? AND status = 'pending'", now(), itemID)
        reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"))
      }
      if (signal.aborted) onAbort()
      else signal.addEventListener("abort", onAbort, { once: true })
    })
  }

  private async runInboxItem(
    itemID: string,
    sessionID: string,
    prompt: string,
    agent?: string,
    signal?: AbortSignal,
    files?: Array<{ path: string; mime?: string }>,
  ): Promise<RunResult> {
    run(
      this.db,
      "UPDATE session_inbox SET status = 'running', started_at = ?, attempts = attempts + 1, owner_pid = ?, heartbeat_at = ? WHERE id = ?",
      now(),
      process.pid,
      now(),
      itemID,
    )
    try {
      const result = await this.runtime.run({ sessionID, prompt, agent, signal, files })
      run(
        this.db,
        "UPDATE session_inbox SET status = ?, finished_at = ?, result = ?, owner_pid = NULL, heartbeat_at = NULL WHERE id = ?",
        result.error ? "error" : "done",
        now(),
        result.text.slice(0, 2000),
        itemID,
      )
      for (const waiter of this.inboxWaiters.get(itemID) ?? []) waiter.resolve(result)
      this.inboxWaiters.delete(itemID)
      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      run(this.db, "UPDATE session_inbox SET status = 'error', finished_at = ?, result = ?, owner_pid = NULL, heartbeat_at = NULL WHERE id = ?", now(), message, itemID)
      for (const waiter of this.inboxWaiters.get(itemID) ?? []) waiter.reject(error)
      this.inboxWaiters.delete(itemID)
      throw error
    }
  }

  private async drainInbox(sessionID: string): Promise<void> {
    while (true) {
      const next = queryOne<InboxRow>(
        this.db,
        "SELECT * FROM session_inbox WHERE session_id = ? AND status = 'pending' ORDER BY CASE mode WHEN 'steer' THEN 0 ELSE 1 END, created_at, rowid LIMIT 1",
        sessionID,
      )
      if (!next) return
      let files: Array<{ path: string; mime?: string }> | undefined
      try {
        const parsed = JSON.parse(next.files || "[]") as Array<{ path: string; mime?: string }>
        if (parsed.length > 0) files = parsed
      } catch {
        files = undefined
      }
      try {
        await this.runInboxItem(next.id, sessionID, next.prompt, next.agent ?? undefined, undefined, files)
      } catch {
        // Un elemento con error no detiene la cola.
      }
    }
  }

  /**
   * Startup recovery: inbox items left "running" by a crashed process are
   * re-queued (up to maxAttempts) and drained in the background; items that
   * exhausted their attempts are marked as error.
   */
  async recoverInbox(maxAttempts = 3): Promise<{ recovered: InboxItem[]; failed: InboxItem[]; skipped: InboxItem[] }> {
    const rows = queryAll<InboxRow>(this.db, "SELECT * FROM session_inbox WHERE status = 'running' ORDER BY created_at, rowid")
    const recovered: InboxItem[] = []
    const failed: InboxItem[] = []
    const skipped: InboxItem[] = []
    const sessions = new Set<string>()
    for (const row of rows) {
      // Si el proceso que lo está ejecutando sigue vivo (p. ej. la TUI abierta mientras
      // arranca el servidor del escritorio), no se toca: evita ejecutar el turno dos veces.
      if (row.owner_pid !== null && row.owner_pid !== undefined && isProcessAlive(row.owner_pid)) {
        skipped.push(mapInboxItem(row))
        continue
      }
      if ((row.attempts ?? 0) >= maxAttempts) {
        run(
          this.db,
          "UPDATE session_inbox SET status = 'error', finished_at = ?, result = ?, owner_pid = NULL, heartbeat_at = NULL WHERE id = ?",
          now(),
          "recuperación: máximo de intentos alcanzado",
          row.id,
        )
        failed.push(mapInboxItem({ ...row, status: "error" }))
        continue
      }
      run(this.db, "UPDATE session_inbox SET status = 'pending', started_at = NULL, owner_pid = NULL, heartbeat_at = NULL WHERE id = ?", row.id)
      recovered.push(mapInboxItem({ ...row, status: "pending" }))
      sessions.add(row.session_id)
    }
    for (const sessionID of sessions) {
      if (this.activeSessions.has(sessionID)) continue
      this.activeSessions.add(sessionID)
      this.bus.emit("session.inbox.recovered", {
        sessionID,
        items: recovered.filter((item) => item.sessionID === sessionID).map((item) => item.id),
      })
      void this.drainInbox(sessionID).finally(() => this.activeSessions.delete(sessionID))
    }
    return { recovered, failed, skipped }
  }

  startKanban(intervalMs?: number): KanbanDispatcher {
    this.dispatcher?.stop()
    this.dispatcher = new KanbanDispatcher({
      db: this.db,
      bus: this.bus,
      intervalMs: intervalMs ?? this.config.kanban.intervalMs,
      concurrency: this.config.kanban.concurrency,
      maxAttempts: this.config.kanban.maxAttempts,
      executor: (card, signal) => this.executeCard(card, signal),
    })
    this.dispatcher.start()
    return this.dispatcher
  }

  kanbanDispatcher(): KanbanDispatcher | undefined {
    return this.dispatcher
  }

  stopKanban(): void {
    this.dispatcher?.stop()
    this.dispatcher = undefined
  }

  /** Execute one kanban card as a real agent session and gather evidence. */
  async executeCard(card: KanbanCard, signal: AbortSignal): Promise<KanbanExecOutcome> {
    const session = this.createSession({ title: `Kanban: ${card.title}`, agent: this.config.kanban.dispatcherAgent })
    this.kanban.setSession(card.id, session.id)
    this.bus.emit("kanban.card.session", { cardID: card.id, sessionID: session.id })
    const result = await this.runtime.run({
      sessionID: session.id,
      prompt: card.prompt || card.description || card.title,
      agent: this.config.kanban.dispatcherAgent,
      signal,
    })
    const messages = this.store.messages(session.id)
    const toolResults = messages.flatMap((message) => message.parts).filter((part) => part.type === "tool_result")
    const failures = toolResults.filter((part) => part.isError && (part.name === "bash" || part.name === "write" || part.name === "edit"))
    const bashFailures = failures.filter((part) => part.name === "bash")
    const artifacts = messages
      .flatMap((message) => message.parts)
      .filter((part): part is ToolCallPart => part.type === "tool_call")
      .filter((part) => part.name === "write" || part.name === "edit")
      .map((part) => ({ name: part.name, path: String(part.arguments.path ?? "") }))
      .filter((artifact) => artifact.path)
    if (result.error || result.aborted) {
      return { ok: false, error: result.error ?? "abortado", summary: result.text.slice(0, 400), sessionID: session.id, artifacts }
    }
    return {
      ok: true,
      summary: result.text.slice(0, 400) || "Ejecución completada sin texto final.",
      sessionID: session.id,
      testsPassed: bashFailures.length === 0 ? undefined : false,
      artifacts,
    }
  }

  // ── Effort, agent mode, undo/redo ────────────────────────────────────────

  getEffort(): ReasoningEffort | undefined {
    return this.config.effort
  }

  listEfforts(): typeof REASONING_EFFORTS {
    return REASONING_EFFORTS
  }

  /** Change the reasoning effort (persisted in ~/.lunes/config.json; undefined/null = provider default). */
  setEffort(effort?: ReasoningEffort | null): ReasoningEffort | undefined {
    const raw = effort === null || effort === undefined ? "" : String(effort).trim().toLowerCase()
    const normalized: ReasoningEffort | undefined =
      raw === "" || raw === "default" || raw === "auto" ? undefined : (raw as ReasoningEffort)
    if (normalized !== undefined && !isReasoningEffort(normalized)) {
      throw new Error(`Esfuerzo inválido: ${String(effort)} (usa minimal, low, medium, high, max o default)`)
    }
    patchGlobalConfig({ effort: normalized })
    this.config.effort = normalized
    this.runtime.setEffort(normalized)
    this.bus.emit("effort.changed", { effort: normalized ?? null })
    return normalized
  }

  /**
   * Set the preferred working directory for new sessions (desktop picker).
   * Persisted in ~/.lunes/config.json (`workdir`) so it survives closing and
   * reopening the app/server. Existing conversations keep their directory
   * (use /cd to move one); automations and Kanban sessions inherit the new dir.
   */
  setWorkdir(directoryInput: string): string {
    const raw = String(directoryInput ?? "").trim()
    if (!raw) throw new Error("Directorio vacío")
    const target = resolve(this.directory, raw)
    if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error(`Directorio inexistente: ${target}`)
    patchGlobalConfig({ workdir: target })
    this.config.workdir = target
    this.directory = target
    this.bus.emit("workdir.changed", { directory: target })
    return target
  }

  /** One-shot memory cleanup (junk prune + near-duplicate merge). Returns removed ids. */
  consolidateMemory(): string[] {
    return consolidateMemories(this.memory)
  }

  private parseEffortArg(raw: string): ReasoningEffort | undefined {
    const value = raw.trim().toLowerCase()
    if (!value || value === "default" || value === "por defecto" || value === "defecto" || value === "auto" || value === "off") return undefined
    if (!isReasoningEffort(value)) throw new Error(`Esfuerzo inválido: ${raw} (usa minimal, low, medium, high, max o default)`)
    return value
  }

  /** Switch the agent (build/plan/general/explore) of one conversation. */
  setSessionAgent(sessionID: string, agentName: string): Session {
    const session = this.store.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const name = agentName.trim().toLowerCase()
    const available = this.runtime.listAgents().map((entry) => entry.name)
    if (!available.includes(name)) throw new Error(`Agente desconocido: ${agentName} (disponibles: ${available.join(", ")})`)
    this.store.update(sessionID, { agent: name })
    this.bus.emit("session.agent.changed", { sessionID, agent: name })
    return this.store.get(sessionID)!
  }

  /** Change the working directory of a conversation (used by `/cd`). */
  setSessionDirectory(sessionID: string, directory: string): Session {
    const session = this.store.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const target = resolve(session.directory, directory.trim())
    if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error(`Directorio inexistente: ${target}`)
    this.store.update(sessionID, { directory: target })
    this.bus.emit("session.updated", { sessionID, directory: target })
    return this.store.get(sessionID)!
  }

  /** /undo: revert the last user message, its assistant work and its file snapshots. */
  async undoSession(sessionID: string): Promise<{
    ok: boolean
    message: string
    removed: number
    userText?: string
    files: { restored: string[]; removed: string[]; snapshots: number }
  }> {
    const session = this.store.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    if (this.activeSessions.has(sessionID)) throw new Error("La conversación está trabajando: espera o cancela el turno antes de deshacer.")
    const outcome = this.store.undo(sessionID)
    if (!outcome.ok) {
      return { ok: false, message: "No hay nada que deshacer.", removed: 0, files: { restored: [], removed: [], snapshots: 0 } }
    }
    let files: { restored: string[]; removed: string[]; snapshots: number } = { restored: [], removed: [], snapshots: 0 }
    try {
      const assistantIDs = outcome.messages.filter((message) => message.role === "assistant").map((message) => message.id)
      files = this.snapshots.revertMessages(sessionID, session.directory, assistantIDs)
    } catch {
      // Si los snapshots fallan, los mensajes ya se deshicieron igualmente.
    }
    this.bus.emit("session.undone", { sessionID, removed: outcome.removed, messageID: outcome.messageID, files })
    const fileNote =
      files.restored.length + files.removed.length > 0
        ? ` · ${files.restored.length} archivo(s) restaurado(s), ${files.removed.length} eliminado(s)`
        : ""
    return { ok: true, message: `Deshecho: ${outcome.removed} mensaje(s)${fileNote}`, removed: outcome.removed, userText: outcome.userText, files }
  }

  /** /redo: restore the messages removed by the last /undo. */
  async redoSession(sessionID: string): Promise<{ ok: boolean; message: string; restored: number }> {
    const session = this.store.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    if (this.activeSessions.has(sessionID)) throw new Error("La conversación está trabajando: espera o cancela el turno antes de rehacer.")
    const outcome = this.store.redo(sessionID)
    if (!outcome.ok) return { ok: false, message: "No hay nada que rehacer.", restored: 0 }
    const restored = outcome.restored ?? 0
    this.bus.emit("session.redone", { sessionID, restored })
    return { ok: true, restored, message: `Rehecho: ${restored} mensaje(s) restaurado(s)` }
  }

  /**
   * /btw: one-shot side question with the session context. Uses the provider
   * directly and never stores the question or the answer in the database.
   */
  async askAside(sessionID: string, question: string): Promise<{ answer: string; usage: TokenUsage }> {
    const session = this.store.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const q = question.trim()
    if (!q) throw new Error("Uso: /btw <pregunta>")
    const history = this.store.history(sessionID)
    const provider = this.provider
    const model = this.model
    const messages: ChatMessage[] = [
      {
        role: "system",
        content:
          "Eres L.U.N.E.S. y respondes a una pregunta rápida (/btw) sobre la conversación anterior. Usa el contexto disponible, no ejecutes herramientas, no modifiques archivos y no añadas nada al historial. Responde breve, claro y con tu voz.",
      },
      ...historyToChat(history, { directory: session.directory }),
      {
        role: "user",
        content: `/btw ${q}\n\n(Nota: esto es una pregunta aparte; no forma parte de la conversación y no se guardará.)`,
      },
    ]
    let answer = ""
    let usage: TokenUsage = { input: 0, output: 0 }
    for await (const chunk of provider.stream({
      model: model.id,
      messages,
      temperature: this.config.agent.temperature,
      maxTokens: Math.min(model.outputLimit, 4096),
      effort: this.getEffort(),
    })) {
      if (chunk.type === "text") answer += chunk.text
      else if (chunk.type === "usage") usage = chunk.usage
      else if (chunk.type === "error") throw new Error(chunk.error)
    }
    return { answer: answer.trim() || "(sin respuesta)", usage }
  }

  // ── /init, /share, /terminal, /reload ─────────────────────────────────────

  /** /init: create AGENTS.md (or append the L.U.N.E.S. section) in the project directory. */
  async initProject(sessionID?: string): Promise<{ path: string; created: boolean; updated: boolean; lines: string[] }> {
    const session = sessionID ? this.store.get(sessionID) : undefined
    const directory = session?.directory ?? this.directory
    const path = join(directory, "AGENTS.md")
    const name = basename(directory) || "proyecto"
    let entries: string[] = []
    try {
      entries = readdirSync(directory).slice(0, 30)
    } catch {
      entries = []
    }
    let scripts: Array<[string, string]> = []
    try {
      const pkg = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as { scripts?: Record<string, string> }
      scripts = Object.entries(pkg.scripts ?? {}).map(([key, value]) => [key, String(value)])
    } catch {
      scripts = []
    }
    const marker = "<!-- lunes:init -->"
    const section = [
      marker,
      `## L.U.N.E.S. · guía del proyecto ${name}`,
      "",
      "Guía para agentes de IA (L.U.N.E.S.) que trabajen en este proyecto.",
      "",
      "### Proyecto",
      `- Nombre: ${name}`,
      `- Directorio: ${directory}`,
      `- Archivos en la raíz: ${entries.join(", ") || "(vacío)"}`,
      scripts.length
        ? `- Scripts del proyecto:\n${scripts.map(([key, value]) => `  - \`${key}\`: \`${value}\``).join("\n")}`
        : "- Scripts del proyecto: (sin package.json o sin scripts)",
      "",
      "### Reglas para agentes",
      "- Responde en el idioma del usuario (por defecto español), claro y directo.",
      "- Lee antes de editar y no destruyas trabajo previo del usuario.",
      "- Ejecuta los tests o comprobaciones antes de dar una tarea por terminada.",
      "- Documenta los comandos ejecutados y los archivos tocados.",
      "",
    ].join("\n")
    if (!existsSync(path)) {
      writeFileSync(path, `# AGENTS.md · ${name}\n\n${section}`, "utf8")
      return { path, created: true, updated: false, lines: [`Creado: ${path}`, "", ...section.split("\n")] }
    }
    const current = readFileSync(path, "utf8")
    if (current.includes(marker)) {
      return { path, created: false, updated: false, lines: [`AGENTS.md ya tiene la sección de L.U.N.E.S.: ${path}`, "No se ha modificado nada."] }
    }
    writeFileSync(path, `${current.trimEnd()}\n\n${section}`, "utf8")
    return { path, created: false, updated: true, lines: [`Actualizado: ${path}`, "Se añadió la sección de L.U.N.E.S. al final."] }
  }

  /** /share: local share (JSON + Markdown copy under ~/.lunes/shares). Never uploads anything. */
  shareSession(sessionID: string): { path: string; markdownPath: string; url: string } {
    const session = this.store.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const dir = join(lunesHome(), "shares")
    mkdirSync(dir, { recursive: true })
    const base = `${session.slug || "sesion"}-${session.id}`
    const jsonPath = join(dir, `${base}.json`)
    const mdPath = join(dir, `${base}.md`)
    const payload = this.store.exportSession(sessionID)
    writeFileSync(jsonPath, JSON.stringify(payload, null, 2), "utf8")
    const markdown = [
      `# ${session.title}`,
      "",
      `- Sesión: ${session.id}`,
      `- Modelo: ${session.providerID}/${session.modelID}`,
      `- Exportada: ${new Date().toISOString()}`,
      "",
      ...payload.messages.flatMap((message) => {
        const text = message.parts
          .filter((part): part is Extract<typeof part, { type: "text" }> => part.type === "text")
          .map((part) => part.text)
          .join("\n")
        return [`## ${message.role === "user" ? "Usuario" : "L.U.N.E.S."}`, "", text || "(sin texto)", ""]
      }),
    ].join("\n")
    writeFileSync(mdPath, markdown, "utf8")
    const url = `file:///${jsonPath.replace(/\\/g, "/")}`
    this.store.update(sessionID, { metadata: { ...session.metadata, shared: { at: now(), path: jsonPath, markdownPath: mdPath, url } } })
    this.bus.emit("session.shared", { sessionID, path: jsonPath, markdownPath: mdPath, url })
    return { path: jsonPath, markdownPath: mdPath, url }
  }

  /** /unshare: remove the local share copy and the shared flag. */
  unshareSession(sessionID: string): { removed: boolean; files: string[] } {
    const session = this.store.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const shared = session.metadata?.shared as { path?: string; markdownPath?: string } | undefined
    const files: string[] = []
    for (const file of [shared?.path, shared?.markdownPath]) {
      if (file && existsSync(file)) {
        try {
          rmSync(file)
          files.push(file)
        } catch {
          // ignore
        }
      }
    }
    const metadata = { ...session.metadata }
    delete metadata.shared
    this.store.update(sessionID, { metadata })
    this.bus.emit("session.unshared", { sessionID, files })
    return { removed: Boolean(shared), files }
  }

  /** /terminal: run one shell command in the conversation directory (60 s max). */
  async runTerminal(sessionID: string | undefined, command: string): Promise<{ exitCode: number; output: string; timedOut: boolean }> {
    const session = sessionID ? this.store.get(sessionID) : undefined
    const cwd = session?.directory ?? this.directory
    const cmd = command.trim()
    if (!cmd) throw new Error("Uso: /terminal <comando>")
    const isWindows = process.platform === "win32"
    const argv = isWindows
      ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", cmd]
      : ["/bin/sh", "-c", cmd]
    const proc = Bun.spawn({ cmd: argv, cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env } })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      proc.kill()
    }, 60_000)
    try {
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ])
      const output = [stdout, stderr ? `[stderr]\n${stderr}` : "", timedOut ? "[timeout 60s]" : ""].filter(Boolean).join("\n")
      return { exitCode, timedOut, output: output.length > 12_000 ? `${output.slice(0, 12_000)}\n… (truncado)` : output }
    } finally {
      clearTimeout(timer)
    }
  }

  /** /reload y /restart: re-read config from disk and apply it live. */
  async reloadRuntime(): Promise<{
    provider: string
    model: string
    effort: ReasoningEffort | null
    permissionMode: PermissionMode
    skills: number
    plugins: number
    mcp: number
    models: number
  }> {
    const fresh = await loadConfig(this.directory)
    const providerConfig = fresh.providers[fresh.provider]
    if (!providerConfig) throw new Error(`Proveedor no configurado: ${fresh.provider}`)
    Object.assign(this.config, fresh)
    const provider = createProvider(providerConfig, { retries: fresh.agent.retries })
    const configured = configuredModelInfos(providerConfig)
    const currentID = this.model.id
    const model =
      configured.find((entry) => entry.id === fresh.model) ??
      configured.find((entry) => entry.id === currentID) ??
      configured[0] ??
      this.model
    this.provider = provider
    this.model = model
    this.models = mergeModelLists(configured, this.catalog.get(provider.id) ?? [])
    this.runtime.setModel(provider, model)
    this.runtime.setEffort(fresh.effort)
    this.permissions.setMode(fresh.permissionMode)
    await discoverSkills({ directory: this.directory, store: this.skills, extraPaths: fresh.skills.paths })
    await this.reloadPlugins()
    const servers = await this.reloadMcp()
    this.catalogUpdatedAt = 0
    void this.refreshCatalog(true).catch(() => {})
    const summary = {
      provider: provider.id,
      model: model.id,
      effort: fresh.effort ?? null,
      permissionMode: fresh.permissionMode,
      skills: this.skills.list({ status: "active" }).length,
      plugins: this.plugins.list().length,
      mcp: servers.length,
      models: this.listAllModels().length,
    }
    this.bus.emit("config.reloaded", summary)
    return summary
  }

  // ── Slash command execution ──────────────────────────────────────────────

  /**
   * Executes a built-in slash command (`/effort high`, `/plan`, `/undo`,
   * `/status`, `/help`…). Returns `handled: false` for ` /swarm`, custom
   * commands, skills and plain prompts so the client sends them as a turn.
   */
  async executeCommand(input: { sessionID?: string; text: string }): Promise<CommandOutcome> {
    const parsed = parseSlashCommand(input.text)
    if (!parsed) return { handled: false, ok: false, message: "" }
    const definition = findBuiltinCommand(parsed.name)
    if (!definition) {
      return { handled: false, ok: false, command: parsed.name, message: `/${parsed.name} no es un comando interno` }
    }
    const command = definition.name
    const args = parsed.args
    const session = input.sessionID ? this.store.get(input.sessionID) : undefined
    const missingSession = (): CommandOutcome | undefined =>
      session ? undefined : { handled: true, ok: false, command, message: `/${command} necesita una conversación abierta.` }
    const detail = (title: string, lines: string[], message?: string, extra: Partial<CommandOutcome> = {}): CommandOutcome => ({
      handled: true,
      ok: true,
      command,
      message: message ?? title,
      action: "detail",
      title,
      lines,
      ...extra,
    })
    const fail = (message: string, lines?: string[]): CommandOutcome => ({
      handled: true,
      ok: false,
      command,
      message,
      ...(lines ? { action: "detail", title: `/${command}`, lines } : {}),
    })
    const openView = (view: string, message: string): CommandOutcome => ({
      handled: true,
      ok: true,
      command,
      message,
      action: "open-view",
      view,
    })
    const modeLabel = (mode: PermissionMode): string => PERMISSION_MODES.find((entry) => entry.id === mode)?.label ?? mode

    switch (command) {
      case "swarm":
        return { handled: false, ok: true, command, message: "El enjambre se ejecuta como turno del agente." }

      case "help": {
        const help = commandHelpLines(args || undefined)
        return detail(help.title, help.lines, "Ayuda de comandos")
      }

      case "new":
        return { handled: true, ok: true, command, message: "Nueva conversación", action: "new-session" }

      case "clear":
        return { handled: true, ok: true, command, message: "Cerrando la pestaña actual y abriendo una conversación nueva", action: "clear-session" }

      case "sessions":
      case "open":
        return { handled: true, ok: true, command, message: "Conversaciones", action: "open-sessions" }

      case "rename": {
        const missing = missingSession()
        if (missing) return missing
        if (!args) return fail("Uso: /rename <título>")
        const title = args.slice(0, 120)
        this.store.update(session!.id, { title })
        this.bus.emit("session.renamed", { sessionID: session!.id, title })
        return { handled: true, ok: true, command, message: `Conversación renombrada: ${title}` }
      }

      case "fork": {
        const missing = missingSession()
        if (missing) return missing
        const forked = this.store.fork(session!.id)
        this.bus.emit("session.forked", { sessionID: forked.id, parentID: session!.id })
        return {
          handled: true,
          ok: true,
          command,
          message: `Sesión ramificada: ${forked.title}`,
          action: "open-session",
          data: { session: forked as unknown as Record<string, unknown> },
        }
      }

      case "undo": {
        const missing = missingSession()
        if (missing) return missing
        try {
          const result = await this.undoSession(session!.id)
          return { handled: true, ok: result.ok, command, message: result.message, data: { ...result } }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "redo": {
        const missing = missingSession()
        if (missing) return missing
        try {
          const result = await this.redoSession(session!.id)
          return { handled: true, ok: result.ok, command, message: result.message, data: { ...result } }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "compact": {
        const missing = missingSession()
        if (missing) return missing
        try {
          const result = await this.runtime.compact(session!.id)
          return { handled: true, ok: true, command, message: `Contexto compactado (${estimateTokens(result.summary)} tokens de resumen)` }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "export": {
        const missing = missingSession()
        if (missing) return missing
        const payload = this.store.exportSession(session!.id)
        const dir = join(lunesHome(), "exports")
        mkdirSync(dir, { recursive: true })
        const path = join(dir, `${session!.slug || "sesion"}-${session!.id}.json`)
        writeFileSync(path, JSON.stringify(payload, null, 2), "utf8")
        return { handled: true, ok: true, command, message: `Exportado: ${path}`, data: { path, messages: payload.messages.length } }
      }

      case "copy": {
        const missing = missingSession()
        if (missing) return missing
        const messages = this.store.messages(session!.id)
        let text = ""
        for (let index = messages.length - 1; index >= 0; index--) {
          const message = messages[index]!
          if (message.role !== "assistant") continue
          const candidate = message.parts
            .filter((part): part is Extract<typeof part, { type: "text" }> => part.type === "text")
            .map((part) => part.text)
            .join("\n")
            .trim()
          if (candidate) {
            text = candidate
            break
          }
        }
        if (!text) return fail("No hay ninguna respuesta de L.U.N.E.S. que copiar.")
        return { handled: true, ok: true, command, message: "Última respuesta copiada al portapapeles", action: "copy", data: { text } }
      }

      case "find": {
        const missing = missingSession()
        if (missing) return missing
        if (!args) return fail("Uso: /find <texto>")
        const needle = args.toLowerCase()
        const lines: string[] = []
        this.store.messages(session!.id).forEach((message, index) => {
          const text = message.parts
            .filter((part): part is Extract<typeof part, { type: "text" }> => part.type === "text")
            .map((part) => part.text)
            .join("\n")
          const position = text.toLowerCase().indexOf(needle)
          if (position < 0) return
          const start = Math.max(0, position - 40)
          const snippet = text.slice(start, position + args.length + 100).replace(/\s+/g, " ")
          lines.push(`${index + 1}. [${message.role === "user" ? "Tú" : "L.U.N.E.S."}] …${snippet}…`)
        })
        return detail(
          `Buscar · ${args}`,
          lines.length ? lines : [`Sin coincidencias para «${args}».`],
          `${lines.length} coincidencia(s) para «${args}»`,
        )
      }

      case "timeline": {
        const missing = missingSession()
        if (missing) return missing
        const lines = this.store
          .messages(session!.id)
          .filter((message) => message.role === "user" && !message.metadata?.compaction)
          .map((message, index) => {
            const text = message.parts
              .filter((part): part is Extract<typeof part, { type: "text" }> => part.type === "text")
              .map((part) => part.text)
              .join(" ")
              .replace(/\s+/g, " ")
              .slice(0, 160)
            return `${index + 1}. [${new Date(message.createdAt).toLocaleTimeString()}] ${text}`
          })
        return detail("Línea de tiempo", lines.length ? lines : ["Todavía no hay mensajes del usuario."], `${lines.length} mensaje(s) del usuario`)
      }

      case "btw": {
        const missing = missingSession()
        if (missing) return missing
        if (!args) return fail("Uso: /btw <pregunta>")
        try {
          const result = await this.askAside(session!.id, args)
          return detail("Pregunta aparte (/btw)", result.answer.split(/\r?\n/), "Respuesta recibida (no se guardó en la conversación)")
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "editor":
        return { handled: true, ok: true, command, message: "Editando el mensaje…", action: "editor" }

      case "abort":
        return { handled: true, ok: true, command, message: "Interrumpiendo el turno…", action: "abort" }

      case "models":
        return { handled: true, ok: true, command, message: "Selector de modelos", action: "open-models" }

      case "model": {
        if (!args) return { handled: true, ok: true, command, message: "Selector de modelos", action: "open-models" }
        const [specRaw, effortRaw] = args.split("#")
        const spec = (specRaw ?? "").trim()
        if (!spec) return fail("Uso: /model <proveedor/modelo[#effort]>")
        const all = this.listAllModels()
        let candidates: typeof all
        const slash = spec.indexOf("/")
        if (slash > 0) {
          const providerID = spec.slice(0, slash).toLowerCase()
          const modelID = spec.slice(slash + 1).toLowerCase()
          candidates = all.filter((entry) => entry.providerID.toLowerCase() === providerID && entry.id.toLowerCase() === modelID)
        } else {
          candidates = all.filter((entry) => entry.id.toLowerCase() === spec.toLowerCase() || entry.name.toLowerCase() === spec.toLowerCase())
          if (candidates.length > 1) {
            const active = candidates.filter((entry) => entry.providerID === this.provider.id)
            if (active.length) candidates = active
          }
        }
        if (!candidates.length) {
          return fail(`Modelo no encontrado: ${spec}`, [
            "Usa /models para ver el catálogo completo.",
            "Formato: /model proveedor/modelo[#effort]",
            "Ejemplos: /model subq/subq-savant-1.5 · /model google/gemini-2.5-flash#high",
          ])
        }
        const chosen = candidates[0]!
        try {
          const model = await this.setModel(chosen.providerID, chosen.id, session?.id)
          let effortNote = ""
          if (effortRaw !== undefined) {
            const applied = this.parseEffortArg(effortRaw)
            this.setEffort(applied)
            effortNote = ` · effort ${effortLabel(applied)}`
          }
          return {
            handled: true,
            ok: true,
            command,
            message: `Modelo activo: ${model.name} (${chosen.providerID})${effortNote}`,
            data: { providerID: chosen.providerID, modelID: chosen.id, effort: this.getEffort() ?? null },
          }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "agents": {
        const activeAgent = session?.agent ?? "build"
        const lines = this.runtime
          .listAgents()
          .filter((entry) => !entry.name.startsWith("swarm-"))
          .map(
            (entry) =>
              `${entry.name === activeAgent ? "❀" : "○"} ${entry.name} · ${entry.mode} · ${entry.description}${entry.tools ? ` · ${entry.tools.length} tools` : ""}`,
          )
        lines.push("", `Agente activo en esta conversación: ${activeAgent}`, "Cambia con /agent <nombre>, /plan, /build o el botón Build/Plan.")
        return detail("Agentes", lines, `Agente activo: ${activeAgent}`)
      }

      case "agent": {
        const missing = missingSession()
        if (missing) return missing
        if (!args) return fail("Uso: /agent <build|plan|general|explore>")
        const name = args.split(/\s+/)[0]!.toLowerCase()
        try {
          this.setSessionAgent(session!.id, name)
          return { handled: true, ok: true, command, message: `Agente de la conversación: ${name}` }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "plan":
      case "build": {
        const missing = missingSession()
        if (missing) return missing
        this.setSessionAgent(session!.id, command)
        return {
          handled: true,
          ok: true,
          command,
          message: command === "plan" ? "Modo Plan activado (solo lectura)" : "Modo Build activado (acceso completo)",
        }
      }

      case "effort": {
        if (!args) {
          return {
            handled: true,
            ok: true,
            command,
            message: `Esfuerzo actual: ${effortLabel(this.getEffort())}`,
            action: "open-effort",
          }
        }
        try {
          const effort = this.parseEffortArg(args)
          this.setEffort(effort)
          return {
            handled: true,
            ok: true,
            command,
            message: `Esfuerzo: ${effortLabel(effort)}`,
            data: { effort: effort ?? null },
          }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "usage": {
        const missing = missingSession()
        if (missing) return missing
        const fresh = this.store.get(session!.id)!
        const messages = this.store.messages(fresh.id)
        const last = [...messages].reverse().find((message) => message.role === "assistant" && (message.tokens?.input ?? 0) > 0)?.tokens
        const lines = [
          `Sesión: ${fresh.title} (${fresh.id})`,
          `Modelo de la sesión: ${fresh.providerID}/${fresh.modelID} · agente ${fresh.agent}`,
          `Mensajes: ${messages.length}`,
          `Tokens acumulados: ${fresh.tokens.input.toLocaleString()} entrada + ${fresh.tokens.output.toLocaleString()} salida`,
          `Caché: ${(fresh.tokens.cacheRead ?? 0).toLocaleString()} leídos · ${(fresh.tokens.cacheWrite ?? 0).toLocaleString()} escritos`,
          `Última petición: ${
            last
              ? `${last.input.toLocaleString()} entrada · ${(last.cacheRead ?? 0).toLocaleString()} caché (${last.input ? (((last.cacheRead ?? 0) / last.input) * 100).toFixed(1) : "0.0"}%)`
              : "sin datos"
          }`,
          `Coste acumulado: $${fresh.cost.toFixed(4)}`,
          `Pasos para /redo: ${this.store.redoDepth(fresh.id)}`,
        ]
        return detail(
          "Uso de la conversación",
          lines,
          `Acumulado: ${fresh.tokens.input.toLocaleString()} + ${fresh.tokens.output.toLocaleString()} tokens · $${fresh.cost.toFixed(4)}`,
        )
      }

      case "stats": {
        const totals =
          queryOne<{ n: number; input: number; output: number; cacheRead: number; cost: number }>(
            this.db,
            "SELECT COUNT(*) AS n, COALESCE(SUM(tokens_input),0) AS input, COALESCE(SUM(tokens_output),0) AS output, COALESCE(SUM(tokens_cache_read),0) AS cacheRead, COALESCE(SUM(cost),0) AS cost FROM sessions WHERE parent_id IS NULL",
          ) ?? { n: 0, input: 0, output: 0, cacheRead: 0, cost: 0 }
        const childCount = queryOne<{ n: number }>(this.db, "SELECT COUNT(*) AS n FROM sessions WHERE parent_id IS NOT NULL")?.n ?? 0
        const messageCount = queryOne<{ n: number }>(this.db, "SELECT COUNT(*) AS n FROM messages")?.n ?? 0
        const lines = [
          `Conversaciones: ${totals.n} (+${childCount} subsesiones)`,
          `Mensajes: ${messageCount}`,
          `Tokens: ${Number(totals.input).toLocaleString()} entrada · ${Number(totals.output).toLocaleString()} salida · ${Number(totals.cacheRead).toLocaleString()} caché`,
          `Coste: $${Number(totals.cost).toFixed(4)}`,
          `Skills activas: ${this.skills.list({ status: "active" }).length} · propuestas: ${this.curator.listProposals().length}`,
          `Memoria: ${this.memory.list().length} entradas`,
          `MCP: ${this.mcp ? this.mcp.states().filter((entry) => entry.status === "connected").length : 0}/${this.mcp?.states().length ?? 0} conectados`,
          `Proveedor activo: ${this.provider.id} · modelo ${this.model.id} · effort ${effortLabel(this.getEffort())}`,
          `Enjambre: máx. ${MAX_SWARM_SUBAGENTS} subagentes · máx. ${MAX_SWARM_CONCURRENCY} a la vez`,
        ]
        return detail("Estadísticas", lines, `Estadísticas globales · ${totals.n} conversación(es)`)
      }

      case "context": {
        const fresh = session ? this.store.get(session.id) : undefined
        const messages = fresh ? this.store.messages(fresh.id) : []
        const last = [...messages].reverse().find((message) => message.role === "assistant" && (message.tokens?.input ?? 0) > 0)?.tokens
        const ctx = last?.input ?? 0
        const cache = last?.cacheRead ?? 0
        const lines = [
          `Proveedor: ${this.provider.name} (${this.provider.id})`,
          `Modelo: ${this.model.name} (${this.model.id})`,
          `Esfuerzo de razonamiento: ${effortLabel(this.getEffort())}`,
          `Ventana de contexto: ${this.model.contextWindow.toLocaleString()} tokens`,
          `Contexto de la última petición: ${ctx.toLocaleString()} tokens (${this.model.contextWindow ? ((ctx / this.model.contextWindow) * 100).toFixed(1) : "0.0"}%)`,
          `Tokens servidos desde caché: ${cache.toLocaleString()} (${ctx ? ((cache / ctx) * 100).toFixed(1) : "0.0"}%)`,
          `Tokens acumulados de la sesión: ${fresh ? (fresh.tokens.input + fresh.tokens.output).toLocaleString() : "0"}`,
          `Coste acumulado: $${(fresh?.cost ?? 0).toFixed(4)}`,
          "",
          `Herramientas registradas: ${this.tools.list().length}`,
          `Skills activas: ${this.skills.list({ status: "active" }).length}`,
          `Memoria a largo plazo: ${this.memory.list().length} entradas`,
          `Modo de permisos: ${modeLabel(this.permissions.getMode())}`,
        ]
        return detail("Contexto y caché", lines, `Contexto: ${ctx.toLocaleString()} tokens · caché ${ctx ? ((cache / ctx) * 100).toFixed(0) : 0}%`)
      }

      case "mcps":
        return openView("mcp", "Servidores MCP")

      case "skills":
        return openView("skills", "Skills")

      case "memory":
        return openView("memory", "Memoria a largo plazo")

      case "kanban":
        return openView("kanban", "Tablero Kanban")

      case "details":
        return { handled: true, ok: true, command, message: "Tarjetas de herramientas y razonamiento", action: "toggle-details" }

      case "status": {
        const fresh = session ? this.store.get(session.id) : undefined
        const messages = fresh ? this.store.messages(fresh.id) : []
        const last = [...messages].reverse().find((message) => message.role === "assistant" && (message.tokens?.input ?? 0) > 0)?.tokens
        const currentMode = modeLabel(this.permissions.getMode())
        const lines = [
          `L.U.N.E.S. v0.1.0 · ${process.platform}/${process.arch}`,
          `Proveedor: ${this.provider.name} (${this.provider.id})`,
          `Modelo: ${this.model.name} (${this.model.id}) · contexto ${this.model.contextWindow.toLocaleString()}`,
          `Esfuerzo (effort): ${effortLabel(this.getEffort())}`,
          fresh ? `Conversación: ${fresh.title} (${fresh.id})` : "Conversación: ninguna abierta",
          fresh ? `Modo: ${fresh.agent} · directorio ${fresh.directory}` : "Modo global: build",
          `Permisos: ${currentMode}`,
          fresh
            ? `Mensajes: ${messages.length} · tokens acumulados ${(fresh.tokens.input + fresh.tokens.output).toLocaleString()} · $${fresh.cost.toFixed(4)}`
            : "Mensajes: 0",
          last
            ? `Último contexto: ${last.input.toLocaleString()} tokens · caché ${(last.cacheRead ?? 0).toLocaleString()} (${last.input ? (((last.cacheRead ?? 0) / last.input) * 100).toFixed(1) : "0.0"}%)`
            : "Último contexto: sin datos",
          `Conversaciones: ${this.store.list().length} · skills ${this.skills.list({ status: "active" }).length} · memoria ${this.memory.list().length}`,
          `MCP: ${this.mcp ? this.mcp.states().map((entry) => `${entry.name}=${entry.status}`).join(", ") || "ninguno" : "no conectado"}`,
          `Tools registradas: ${this.tools.list().length}`,
        ]
        return detail(
          "Estado",
          lines,
          `Estado: ${this.provider.id}/${this.model.id} · effort ${effortLabel(this.getEffort())} · ${fresh?.agent ?? "build"} · permisos ${currentMode}`,
        )
      }

      case "permissions": {
        if (!args) {
          const current = this.permissions.getMode()
          return {
            handled: true,
            ok: true,
            command,
            message: `Modo de permisos actual: ${modeLabel(current)}`,
            action: "open-view",
            view: "permissions",
          }
        }
        try {
          const applied = this.setPermissionMode(args.trim().toLowerCase() as PermissionMode)
          return { handled: true, ok: true, command, message: `Modo de permisos: ${modeLabel(applied)}` }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "connect":
        return openView("keys", "Claves API y conexión con proveedores")

      case "themes":
        return { handled: true, ok: true, command, message: "Cambiando tema", action: "toggle-theme" }

      case "settings": {
        const lines = [
          `Configuración: ${globalConfigPath()}`,
          `Base de datos: ${databasePath()}`,
          `Personalidad: ${personaPath()}`,
          `Proveedor: ${this.config.provider} · modelo: ${this.config.model}`,
          `Esfuerzo (effort): ${effortLabel(this.config.effort)}`,
          `Modo de permisos: ${modeLabel(this.config.permissionMode)}`,
          `Memoria: ${this.config.memory.enabled ? "activada" : "desactivada"} · presupuesto ${this.config.memory.tokenBudget} tokens`,
          `Skills: auto-creación ${this.config.skills.autoCreate ? "activada" : "desactivada"} · aprobación ${this.config.skills.approval}`,
          `Kanban: ${this.config.kanban.enabled ? "activado" : "desactivado"} · cada ${this.config.kanban.intervalMs} ms · concurrencia ${this.config.kanban.concurrency}`,
          `Enjambre: concurrencia ${Math.min(MAX_SWARM_CONCURRENCY, this.config.agent.swarmConcurrency ?? MAX_SWARM_CONCURRENCY)} · máx. ${MAX_SWARM_SUBAGENTS} subagentes`,
          `Servidor: http://${this.config.server.hostname}:${this.config.server.port}`,
          `Proveedores configurados: ${Object.values(this.config.providers).map((entry) => entry.id).join(", ")}`,
          "",
          "Edita ~/.lunes/config.json y usa /reload para aplicar los cambios.",
        ]
        return detail("Ajustes", lines, "Ajustes actuales")
      }

      case "reload":
      case "restart": {
        try {
          const summary = await this.reloadRuntime()
          return {
            handled: true,
            ok: true,
            command,
            message: `Configuración recargada: ${summary.provider}/${summary.model} · effort ${effortLabel(summary.effort ?? undefined)} · permisos ${summary.permissionMode} · ${summary.skills} skills · ${summary.mcp} MCP`,
            data: { ...summary },
          }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "debug": {
        const lines = [
          `L.U.N.E.S. v0.1.0 · Bun ${Bun.version} · ${process.platform} ${process.arch}`,
          `Directorio de trabajo: ${this.directory}`,
          `Home: ${lunesHome()}`,
          `Config: ${globalConfigPath()}${existsSync(globalConfigPath()) ? "" : " (no existe)"}`,
          `Base de datos: ${databasePath()} · esquema v${schemaVersion(this.db)}`,
          `Personalidad: ${personaPath()}`,
          `Proveedor: ${this.provider.id} (${this.provider.kind}) · modelo ${this.model.id} · effort ${effortLabel(this.getEffort())}`,
          `Catálogo: ${this.listAllModels().length} modelos · ${Object.keys(this.config.providers).length} proveedores`,
          `Tools: ${this.tools.list().length} registradas · agentes: ${this.runtime.listAgents().filter((entry) => !entry.name.startsWith("swarm-")).map((entry) => entry.name).join(", ")}`,
          `Skills: ${this.skills.list().length} · memoria: ${this.memory.list().length} · sesiones: ${this.store.list().length}`,
          `MCP: ${this.mcp ? this.mcp.states().map((entry) => `${entry.name}:${entry.status}`).join(", ") || "ninguno" : "no conectado"}`,
          `Plugins: ${this.plugins.list().length}`,
          `Permisos: ${this.permissions.getMode()} · swarm concurrencia ${Math.min(MAX_SWARM_CONCURRENCY, this.config.agent.swarmConcurrency ?? MAX_SWARM_CONCURRENCY)}`,
        ]
        return detail("Debug", lines, "Información de depuración")
      }

      case "plugins": {
        const list = this.plugins.list()
        const lines = list.length
          ? list.map(
              (plugin) =>
                `${plugin.error ? "✕" : "❀"} ${plugin.name} · ${plugin.scope} · ${plugin.tools.length} tools · hooks: ${plugin.hooks.join(", ") || "ninguno"}${plugin.error ? ` · error: ${plugin.error}` : ""}\n   ${plugin.path}`,
            )
          : ["Sin plugins cargados (.lunes/plugins o ~/.lunes/plugins)."]
        return detail("Plugins", lines, `${list.length} plugin(s) cargados`)
      }

      case "diff": {
        const dir = session?.directory ?? this.directory
        const status = vcsStatus(dir)
        if (!status.isRepo) return fail(`No es un repositorio git: ${dir}`)
        const diff = vcsDiff(dir, { path: args || undefined })
        const lines = [
          `Rama: ${status.branch ?? "(detached)"} · HEAD ${status.head?.slice(0, 8) ?? "—"}${status.dirty ? " · con cambios" : " · limpio"}`,
          ...(status.ahead !== undefined || status.behind !== undefined ? [`ahead ${status.ahead ?? 0} · behind ${status.behind ?? 0}`] : []),
          ...status.files.slice(0, 40).map((file) => `${file.status} ${file.path}`),
          "",
          ...(diff ? diff.split(/\r?\n/) : ["(sin diff)"]),
        ]
        return detail(args ? `Diff · ${args}` : "Diff de git", lines.slice(0, 400), status.dirty ? `${status.files.length} archivo(s) con cambios` : "Sin cambios")
      }

      case "cd": {
        const missing = missingSession()
        if (missing) return missing
        if (!args) return fail("Uso: /cd <directorio>")
        try {
          const updated = this.setSessionDirectory(session!.id, args)
          return { handled: true, ok: true, command, message: `Directorio de la conversación: ${updated.directory}` }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "worktrees": {
        const dir = session?.directory ?? this.directory
        const worktrees = vcsWorktrees(dir)
        if (!worktrees.length) {
          return detail("Worktrees", [`Sin worktrees de git en ${dir} (o no es un repositorio).`], "Sin worktrees")
        }
        const lines = worktrees.map((tree) => `${tree.path}${tree.branch ? ` · ${tree.branch}` : ""}${tree.head ? ` · ${tree.head.slice(0, 8)}` : ""}`)
        return detail("Worktrees de git", lines, `${worktrees.length} worktree(s)`)
      }

      case "terminal": {
        if (!args) return fail("Uso: /terminal <comando>")
        try {
          const result = await this.runTerminal(session?.id, args)
          return detail(
            `Terminal · ${args}`,
            result.output ? result.output.split(/\r?\n/) : ["(sin salida)"],
            `Comando terminado con código ${result.exitCode}${result.timedOut ? " (timeout)" : ""}`,
          )
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "share": {
        const missing = missingSession()
        if (missing) return missing
        try {
          const result = this.shareSession(session!.id)
          return detail(
            "Compartir conversación",
            ["Copia local generada (no se ha subido nada a internet):", "", `JSON: ${result.path}`, `Markdown: ${result.markdownPath}`, `URL: ${result.url}`],
            `Compartida en local: ${result.markdownPath}`,
            { data: { ...result } },
          )
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "unshare": {
        const missing = missingSession()
        if (missing) return missing
        try {
          const result = this.unshareSession(session!.id)
          return {
            handled: true,
            ok: true,
            command,
            message: result.removed ? `Copia de compartir eliminada (${result.files.length} archivo(s))` : "Esta conversación no estaba compartida",
          }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "init": {
        try {
          const result = await this.initProject(session?.id)
          return detail(
            "Inicializar proyecto (AGENTS.md)",
            result.lines,
            result.created ? `Creado ${result.path}` : result.updated ? `Actualizado ${result.path}` : `AGENTS.md ya estaba listo: ${result.path}`,
          )
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      }

      case "pair": {
        const url = `http://${this.config.server.hostname}:${this.config.server.port}`
        return detail(
          "Conectar clientes (pair)",
          [
            `API local: ${url}`,
            `Salud: ${url}/api/health`,
            `OpenAPI: ${url}/openapi.json`,
            `Eventos SSE: ${url}/api/events`,
            "",
            `Arranca el servidor con: lunes serve --port ${this.config.server.port}`,
            `La app de escritorio se conecta por defecto a ${url}`,
            this.config.server.password ? "Autenticación: X-Lunes-Token requerido" : "Autenticación: sin contraseña (solo 127.0.0.1)",
          ],
          `URL del servidor local: ${url}`,
        )
      }

      case "update": {
        const before = this.listAllModels().length
        await this.refreshCatalog(true)
        const after = this.listAllModels().length
        return detail(
          "Actualizar",
          [
            "L.U.N.E.S. v0.1.0 (versión local; actualizaciones manuales desde https://github.com/pureform132/lunes-agent)",
            `Catálogo de modelos refrescado: ${before} → ${after} modelos`,
            `Proveedor activo: ${this.provider.id}/${this.model.id} · effort ${effortLabel(this.getEffort())}`,
            "Usa /reload para recargar la configuración desde disco.",
          ],
          `Catálogo actualizado: ${after} modelos`,
        )
      }

      case "highlights": {
        const lines = [
          "L.U.N.E.S. v0.1.0 · novedades",
          "",
          "• Comandos de la referencia v2.5.1 en la TUI y en el escritorio: /new, /sessions, /models, /agents, /undo, /redo, /compact, /export, /copy, /find, /timeline, /btw, /editor, /mcps, /themes, /settings, /status, /reload, /restart, /debug, /plugins, /diff, /cd, /worktrees, /terminal, /share, /unshare, /init, /pair, /update, /highlights, /help, /exit…",
          "• Esfuerzo de razonamiento (effort): /effort y botón en la TUI y en el escritorio.",
          "• Modo Build / Plan: /plan, /build y botón en la TUI y en el escritorio.",
          "• /swarm <tarea>: hasta 15 subagentes especializados, máximo 5 trabajando a la vez.",
          "• Varias conversaciones a la vez: cada chat tiene su propio turno, modelo y effort.",
          "• Pestañas de chat con botón ✕ para cerrarlas.",
          "• Selector de modelos del escritorio agrupado por proveedor.",
        ]
        return detail("Novedades", lines, "Novedades de L.U.N.E.S. v0.1.0")
      }

      case "exit":
        return { handled: true, ok: true, command, message: "Saliendo…", action: "exit" }

      default:
        return { handled: false, ok: false, command, message: `/${command} no implementado` }
    }
  }

  // ── Permissions and API keys ────────────────────────────────────────────

  permissionMode(): PermissionMode {
    return this.permissions.getMode()
  }

  listPermissionModes(): PermissionModeInfo[] {
    return PERMISSION_MODES
  }

  setPermissionMode(mode: PermissionMode): PermissionMode {
    if (!PERMISSION_MODES.some((entry) => entry.id === mode)) throw new Error(`Modo de permisos inválido: ${mode}`)
    // Persist first: if ~/.lunes/config.json is unreadable we throw without changing the live mode.
    patchGlobalConfig({ permissionMode: mode })
    this.permissions.setMode(mode)
    this.config.permissionMode = mode
    this.bus.emit("permission.mode", { mode })
    return mode
  }

  listApiKeyStatuses(): ApiKeyStatus[] {
    return Object.values(this.config.providers).map((provider) => apiKeyStatus(provider))
  }

  setApiKey(providerID: string, apiKey: string): void {
    if (!this.config.providers[providerID]) throw new Error(`Proveedor desconocido: ${providerID}`)
    saveApiKey(providerID, apiKey)
    this.bus.emit("apikey.updated", { providerID, configured: true })
  }

  deleteApiKey(providerID: string): boolean {
    const removed = deleteStoredApiKey(providerID)
    this.bus.emit("apikey.updated", { providerID, configured: false, removed })
    return removed
  }

  // ── MCP ──────────────────────────────────────────────────────────────────

  /** Stop the current MCP manager, drop its tools and reconnect everything from config. */
  async reloadMcp(): Promise<McpServerState[]> {
    try {
      await this.mcp?.stop()
    } catch {
      // ignore close errors
    }
    this.mcp = undefined
    for (const tool of this.tools.list()) {
      if (tool.id.startsWith("mcp_")) this.tools.unregister(tool.id)
    }
    if (Object.keys(this.config.mcp.servers).length === 0) {
      this.bus.emit("mcp.ready", { servers: [] })
      return []
    }
    const manager = new McpManager(this.config.mcp.servers, this.bus, this.mcpOAuth, () => {
      if (this.mcp) this.tools.register(...this.mcp!.tools())
    })
    this.mcp = manager
    this.bus.emit("mcp.starting", { servers: Object.keys(this.config.mcp.servers) })
    const starting = (async () => {
      await manager.start()
      if (this.mcp !== manager) return
      this.tools.register(...manager.tools())
      this.bus.emit("mcp.ready", { servers: manager.states() })
    })()
    this.mcpConnecting = starting.catch(() => {})
    await starting
    return manager.states()
  }

  /** Connect MCP servers in the background and register their tools when ready. */
  async connectMcp(): Promise<void> {
    if (this.mcp) return
    await this.reloadMcp()
  }

  async setMcpServer(name: string, server: McpServerConfig): Promise<McpServerState[]> {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`Nombre de servidor MCP inválido: ${name}`)
    const servers = { ...this.config.mcp.servers, [name]: server }
    patchGlobalConfig({ mcp: { servers } })
    this.config.mcp.servers = servers
    return this.reloadMcp()
  }

  async removeMcpServer(name: string): Promise<boolean> {
    if (!(name in this.config.mcp.servers)) return false
    const servers = { ...this.config.mcp.servers }
    delete servers[name]
    patchGlobalConfig({ mcp: { servers } })
    this.config.mcp.servers = servers
    await this.reloadMcp()
    return true
  }

  async toggleMcpServer(name: string): Promise<McpServerConfig | undefined> {
    const existing = this.config.mcp.servers[name]
    if (!existing) return undefined
    const updated: McpServerConfig = { ...existing, enabled: existing.enabled === false }
    const servers = { ...this.config.mcp.servers, [name]: updated }
    patchGlobalConfig({ mcp: { servers } })
    this.config.mcp.servers = servers
    await this.reloadMcp()
    return updated
  }

  /**
   * Starts the OAuth (PKCE) authorization-code flow for a remote MCP server.
   * Returns the URL the user must open in a browser; on completion the token is
   * stored, the server reconnects and its tools are registered automatically.
   */
  async startMcpLogin(name: string): Promise<{ authorizationURL: string; redirectURI: string; expiresAt: number }> {
    const serverConfig = this.config.mcp.servers[name]
    if (!serverConfig || serverConfig.type !== "remote") throw new Error(`Servidor MCP remoto desconocido: ${name}`)
    const flow = await this.mcpOAuth.startLogin(name, serverConfig.url, {
      clientID: serverConfig.oauth?.clientID,
      clientSecret: serverConfig.oauth?.clientSecret,
      scope: serverConfig.oauth?.scope,
      port: serverConfig.oauth?.port,
    })
    this.bus.emit("mcp.login.started", { server: name, redirectURI: flow.redirectURI, expiresAt: flow.expiresAt })
    void flow.completion
      .then(async () => {
        this.bus.emit("mcp.login.completed", { server: name })
        await this.mcp?.reconnect(name)
        if (this.mcp) this.tools.register(...this.mcp.tools())
        this.bus.emit("mcp.ready", { servers: this.mcp?.states() ?? [] })
      })
      .catch((error: unknown) => {
        this.bus.emit("mcp.login.failed", { server: name, error: error instanceof Error ? error.message : String(error) })
      })
    return { authorizationURL: flow.authorizationURL, redirectURI: flow.redirectURI, expiresAt: flow.expiresAt }
  }

  /** Removes stored OAuth tokens for a server and marks it as signed out. */
  logoutMcp(name: string): boolean {
    const removed = this.mcpOAuth.logout(name)
    this.mcp?.markNeedsAuth(name, "Sesión cerrada")
    this.bus.emit("mcp.logout", { server: name })
    return removed
  }

  async close(): Promise<void> {
    this.stopKanban()
    this.stopAutomations()
    await this.mcp?.stop()
    await this.mcpConnecting?.catch(() => {})
    this.adia.close()
    this.db.close()
  }
}

/** Models declared in a provider's config block, as full ModelInfo objects. */
function configuredModelInfos(providerConfig: ProviderConfig): ModelInfo[] {
  return Object.entries(providerConfig.models ?? {}).map(([modelID, info]) => ({
    id: modelID,
    providerID: providerConfig.id,
    name: info.name ?? modelID,
    contextWindow: info.contextWindow ?? 131072,
    outputLimit: info.outputLimit ?? 16384,
    supportsTools: info.supportsTools ?? true,
    supportsReasoning: info.supportsReasoning ?? false,
    inputPrice: info.inputPrice ?? 0,
    outputPrice: info.outputPrice ?? 0,
  }))
}

/** Merge model lists keeping the first occurrence of each id (configured wins). */
function mergeModelLists(...lists: ModelInfo[][]): ModelInfo[] {
  const merged = new Map<string, ModelInfo>()
  for (const list of lists) {
    for (const model of list) {
      if (!model?.id || merged.has(model.id)) continue
      merged.set(model.id, model)
    }
  }
  return [...merged.values()]
}

/** Skills whose name is mentioned, requested with /skill, or inlined by the prompt. */
export function activateMatchingSkills(store: SkillStore, prompt: string): Skill[] {
  const normalized = prompt.toLowerCase()
  const requested = [...prompt.matchAll(/\/skill\s+([a-z0-9-]+)/gi)].map((match) => match[1]!.toLowerCase())
  const mentioned = [...prompt.matchAll(/@([a-zA-Z0-9_-]+)/g)].map((match) => match[1]!.toLowerCase())
  const words = normalized.split(/[^a-z0-9-]+/).filter(Boolean)
  const matched = store.list({ status: "active" }).filter((skill) => {
    const name = skill.name.toLowerCase()
    if (requested.includes(name) || mentioned.includes(name) || normalized.includes(name)) return true
    // Tolerate simple morphology: "revisa" activates "revisar".
    return words.some((word) => word.length >= 4 && (name.startsWith(word) || word.startsWith(name)))
  })
  for (const skill of matched) store.recordUsage(skill.name)
  return matched.slice(0, 3)
}

/** Split a command line respecting single and double quotes. */
function splitCommandArgs(input: string): string[] {
  const args: string[] = []
  let current = ""
  let quote: "'" | '"' | undefined
  for (const char of input) {
    if (quote) {
      if (char === quote) quote = undefined
      else current += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (/\s/.test(char)) {
      if (current) {
        args.push(current)
        current = ""
      }
      continue
    }
    current += char
  }
  if (current) args.push(current)
  return args
}

/**
 * Parse a one-line MCP server definition:
 *   "docs https://mcp.ejemplo.com/mcp"  → remote
 *   'local node "mi server.js"'        → local
 */
export function parseMcpServerInput(input: string): { name: string; config: McpServerConfig } {
  const trimmed = input.trim()
  if (!trimmed) throw new Error("Indica el nombre del servidor MCP y su URL o comando.")
  const match = /^(\S+)\s+([\s\S]+)$/.exec(trimmed)
  if (!match) throw new Error("Falta la URL o el comando del servidor MCP.")
  const name = match[1]!
  const rest = match[2]!.trim()
  if (!rest) throw new Error("Falta la URL o el comando del servidor MCP.")
  if (/^https?:\/\//i.test(rest)) {
    return { name, config: { type: "remote", url: rest } }
  }
  const command = splitCommandArgs(rest)
  if (command.length === 0) throw new Error("Falta el comando del servidor MCP.")
  return { name, config: { type: "local", command } }
}

export { Bus as LunesEventBus }
