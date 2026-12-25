/**
 * Layered configuration. Precedence (lowest to highest):
 *   built-in defaults → ~/.lunes/config.json → project lunes.json →
 *   project .lunes/lunes.json → LUNES_* environment variables.
 * JSONC is accepted (comments and trailing commas are tolerated).
 */
import { homedir } from "node:os"
import { dirname, join, parse, resolve } from "node:path"
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import type {
  McpServerConfig,
  PermissionMode,
  PermissionsConfig,
  ProviderConfig,
} from "./types"
import type { ReasoningEffort } from "./effort"
import { deepMerge, readJsonFile, stripJsonComments } from "./util"

export interface LunesConfig {
  $schema?: string
  provider: string
  model: string
  smallModel?: string
  theme: string
  /** Reasoning effort sent to the provider as `reasoning_effort` (undefined = provider default). */
  effort?: ReasoningEffort
  /** Preferred working directory for new sessions (desktop picker; undefined = process cwd). */
  workdir?: string
  providers: Record<string, ProviderConfig>
  permissionMode: PermissionMode
  permissions: PermissionsConfig
  mcp: { servers: Record<string, McpServerConfig> }
  memory: {
    enabled: boolean
    tokenBudget: number
    maxEntries: number
    decayHalfLifeDays: number
    injectSoul: boolean
  }
  skills: {
    paths: string[]
    autoCreate: boolean
    approval: "auto" | "manual"
    minOccurrences: number
    curatorIntervalHours: number
  }
  kanban: {
    enabled: boolean
    intervalMs: number
    concurrency: number
    maxAttempts: number
    dispatcherAgent: string
  }
  server: {
    hostname: string
    port: number
    password?: string
  }
  adia: {
    enabled: boolean
    baseURL: string
    tokenEnv: string
    timeoutMs: number
  }
  agent: {
    maxSteps: number
    temperature: number
    compactionThreshold: number
    retries: number
    systemPrompt?: string
    /** Concurrent subagents allowed by /swarm (hard cap: 5). */
    swarmConcurrency: number
  }
  shell: {
    timeoutMs: number
  }
  plugins: {
    enabled: boolean
    paths: string[]
  }
  automations: {
    enabled: boolean
    tickMs: number
  }
}

export const DEFAULT_CONFIG: LunesConfig = {
  provider: "subq",
  model: "subq-savant-1.5",
  theme: "lunes-light",
  permissionMode: "intermediate",
  providers: {
    nvidia: {
      id: "nvidia",
      name: "NVIDIA",
      kind: "openai-compatible",
      baseURL: "https://integrate.api.nvidia.com/v1",
      apiKeyEnv: "NVIDIA_API_KEY",
      enabled: true,
      models: {
        "qwen/qwen4-35b-a3b": {
          name: "Qwen 4 35B A3B",
          // Context observed in the live model metadata of the user's setup.
          contextWindow: 1048576,
          outputLimit: 32768,
          supportsTools: true,
          supportsReasoning: true,
          inputPrice: 0,
          outputPrice: 0,
        },
      },
    },
    subq: {
      id: "subq",
      name: "SubQ",
      kind: "openai-compatible",
      baseURL: "https://api.subq.ai/v1",
      apiKeyEnv: "SUBQ1_API_KEY",
      enabled: true,
      // SubQ rejects any temperature other than 1.
      temperature: 1,
      models: {
        "subq-savant-1.5": {
          name: "SubQ Savant 1.5",
          contextWindow: 4194304,
          outputLimit: 65536,
          supportsTools: true,
          supportsReasoning: true,
          inputPrice: 0,
          outputPrice: 0,
        },
        "subq-savant-latest": {
          name: "SubQ Savant (latest)",
          contextWindow: 4194304,
          outputLimit: 65536,
          supportsTools: true,
          supportsReasoning: true,
          inputPrice: 0,
          outputPrice: 0,
        },
        "subq-snap-1.3": {
          name: "SubQ Snap 1.3",
          contextWindow: 1048576,
          outputLimit: 65536,
          supportsTools: true,
          supportsReasoning: true,
          inputPrice: 0,
          outputPrice: 0,
        },
      },
    },
    google: {
      id: "google",
      name: "Google",
      kind: "openai-compatible",
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
      apiKeyEnv: "GEMINI_API_KEY",
      enabled: true,
      stripModelPrefix: "models/",
      models: {
        "gemini-2.5-flash": {
          name: "Gemini 2.5 Flash",
          contextWindow: 1048576,
          outputLimit: 65536,
          supportsTools: true,
          supportsReasoning: true,
          inputPrice: 0,
          outputPrice: 0,
        },
        "gemini-3.1-pro-preview": {
          name: "Gemini 3.1 Pro (preview)",
          contextWindow: 1048576,
          outputLimit: 65536,
          supportsTools: true,
          supportsReasoning: true,
          inputPrice: 0,
          outputPrice: 0,
        },
        "gemini-2.5-pro": {
          name: "Gemini 2.5 Pro",
          contextWindow: 1048576,
          outputLimit: 65536,
          supportsTools: true,
          supportsReasoning: true,
          inputPrice: 0,
          outputPrice: 0,
        },
      },
    },
  },
  permissions: {
    read: "allow",
    glob: "allow",
    grep: "allow",
    list: "allow",
    memory_search: "allow",
    memory_forget: "allow",
    skill_list: "allow",
    skill_load: "allow",
    tool_search: "allow",
    kanban_list: "allow",
    kanban_check: "allow",
    kanban_move: "allow",
    adia_read: "allow",
    write: "allow",
    edit: "allow",
    patch: "allow",
    bash: [
      { pattern: "rm -rf /", action: "deny" },
      { pattern: "rm -rf /*", action: "deny" },
      { pattern: "rm -rf C:\\*", action: "deny" },
      { pattern: "rm -rf C:\\\\*", action: "deny" },
      { pattern: "format *", action: "deny" },
      { pattern: "diskpart*", action: "deny" },
      { pattern: "bcdedit*", action: "deny" },
      { pattern: "del /s /q *", action: "deny" },
      { pattern: "del /f /s /q *", action: "deny" },
      { pattern: "rd /s /q *", action: "deny" },
      { pattern: "rmdir /s /q *", action: "deny" },
      { pattern: "rm *", action: "ask" },
      { pattern: "rmdir *", action: "ask" },
      { pattern: "del *", action: "ask" },
      { pattern: "erase *", action: "ask" },
      { pattern: "Remove-Item *", action: "ask" },
      { pattern: "rd *", action: "ask" },
      { pattern: "git push*", action: "ask" },
      { pattern: "git reset --hard*", action: "ask" },
      { pattern: "git clean*", action: "ask" },
      { pattern: "git branch -D*", action: "ask" },
      { pattern: "Invoke-Expression*", action: "ask" },
      { pattern: "iex *", action: "ask" },
      { pattern: "* | iex*", action: "ask" },
      { pattern: "*| iex*", action: "ask" },
      { pattern: "* | Invoke-Expression*", action: "ask" },
      { pattern: "reg delete*", action: "ask" },
      { pattern: "takeown*", action: "ask" },
      { pattern: "icacls*", action: "ask" },
      { pattern: "shutdown*", action: "ask" },
      { pattern: "Restart-Computer*", action: "ask" },
      { pattern: "Stop-Computer*", action: "ask" },
      { pattern: "curl * | *", action: "ask" },
      { pattern: "iwr * | *", action: "ask" },
      { pattern: "wget * | *", action: "ask" },
      { pattern: "chmod *", action: "ask" },
      { pattern: "chown *", action: "ask" },
      { pattern: "sudo *", action: "ask" },
      { pattern: "npm publish*", action: "ask" },
      { pattern: "pip install*", action: "ask" },
      { pattern: "npm install -g*", action: "ask" },
      { pattern: "winget *", action: "ask" },
      { pattern: "choco *", action: "ask" },
      { pattern: "sc *", action: "ask" },
      { pattern: "*", action: "allow" },
    ],
    webfetch: "allow",
    websearch: "allow",
    execute: "allow",
    question: "allow",
    task: "allow",
    kanban_create: "allow",
    memory_save: "allow",
    todo_read: "allow",
    todo_write: "allow",
    vcs_status: "allow",
    vcs_diff: "allow",
    vcs_log: "allow",
    vcs_branch: "ask",
    vcs_worktree: "ask",
    adia_write: "ask",
  },
  mcp: { servers: {} },
  memory: {
    enabled: true,
    tokenBudget: 2000,
    maxEntries: 5000,
    decayHalfLifeDays: 45,
    injectSoul: true,
  },
  skills: {
    paths: [],
    autoCreate: true,
    approval: "auto",
    minOccurrences: 2,
    curatorIntervalHours: 6,
  },
  kanban: {
    enabled: true,
    intervalMs: 70_000,
    concurrency: 1,
    maxAttempts: 3,
    dispatcherAgent: "build",
  },
  server: {
    hostname: "127.0.0.1",
    port: 4096,
  },
  adia: {
    enabled: true,
    baseURL: "http://127.0.0.1:9119",
    tokenEnv: "AIDA_DASHBOARD_SESSION_TOKEN",
    timeoutMs: 30_000,
  },
  agent: {
    maxSteps: 50,
    temperature: 0.3,
    compactionThreshold: 0.8,
    retries: 3,
    swarmConcurrency: 5,
  },
  shell: {
    timeoutMs: 120_000,
  },
  plugins: {
    enabled: true,
    paths: [],
  },
  automations: {
    enabled: true,
    tickMs: 15_000,
  },
}

export function lunesHome(): string {
  return process.env.LUNES_HOME?.trim() || join(homedir(), ".lunes")
}

export function globalConfigPath(): string {
  return join(lunesHome(), "config.json")
}

export function databasePath(): string {
  return process.env.LUNES_DATABASE?.trim() || join(lunesHome(), "lunes.db")
}

export function skillsDir(): string {
  return join(lunesHome(), "skills")
}

export function memoryDir(): string {
  return join(lunesHome(), "memory")
}

export function logsDir(): string {
  return join(lunesHome(), "logs")
}

export function ensureLunesDirs(): void {
  for (const dir of [lunesHome(), skillsDir(), memoryDir(), logsDir()]) {
    mkdirSync(dir, { recursive: true })
  }
}

function projectConfigFiles(directory: string): string[] {
  const files: string[] = []
  const root = parse(directory).root
  const chain: string[] = []
  let current = resolve(directory)
  while (current) {
    chain.push(current)
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  chain.push(root)
  for (const dir of chain.reverse()) {
    files.push(join(dir, "lunes.json"))
    files.push(join(dir, ".lunes", "lunes.json"))
  }
  return files
}

async function readJsonc<T>(path: string): Promise<T | undefined> {
  try {
    const file = Bun.file(path)
    if (!(await file.exists())) return undefined
    return JSON.parse(stripJsonComments(await file.text())) as T
  } catch {
    return undefined
  }
}

function envOverrides(): Partial<LunesConfig> {
  const env = process.env
  const out: Partial<LunesConfig> = {}
  if (env.LUNES_MODEL) out.model = env.LUNES_MODEL
  if (env.LUNES_PROVIDER) out.provider = env.LUNES_PROVIDER
  if (env.LUNES_THEME) out.theme = env.LUNES_THEME
  if (env.LUNES_EFFORT) out.effort = env.LUNES_EFFORT as ReasoningEffort
  if (env.LUNES_PERMISSION_MODE) out.permissionMode = env.LUNES_PERMISSION_MODE as PermissionMode

  const patch: Record<string, Record<string, unknown>> = {}
  const put = (section: string, key: string, value: unknown) => {
    patch[section] ??= {}
    if (value !== undefined) patch[section]![key] = value
  }
  if (env.LUNES_KANBAN_INTERVAL_MS) put("kanban", "intervalMs", Number(env.LUNES_KANBAN_INTERVAL_MS))
  if (env.LUNES_KANBAN_CONCURRENCY) put("kanban", "concurrency", Number(env.LUNES_KANBAN_CONCURRENCY))
  if (env.LUNES_SWARM_CONCURRENCY) put("agent", "swarmConcurrency", Number(env.LUNES_SWARM_CONCURRENCY))
  if (env.LUNES_KANBAN_ENABLED) put("kanban", "enabled", env.LUNES_KANBAN_ENABLED === "1" || env.LUNES_KANBAN_ENABLED === "true")
  if (env.LUNES_SKILL_APPROVAL) put("skills", "approval", env.LUNES_SKILL_APPROVAL)
  if (env.LUNES_AUTO_SKILLS) put("skills", "autoCreate", env.LUNES_AUTO_SKILLS === "1" || env.LUNES_AUTO_SKILLS === "true")
  if (env.LUNES_MEMORY_BUDGET) put("memory", "tokenBudget", Number(env.LUNES_MEMORY_BUDGET))
  if (env.LUNES_SERVER_PORT) put("server", "port", Number(env.LUNES_SERVER_PORT))
  if (env.LUNES_SERVER_HOSTNAME) put("server", "hostname", env.LUNES_SERVER_HOSTNAME)
  if (env.LUNES_SERVER_PASSWORD) put("server", "password", env.LUNES_SERVER_PASSWORD)
  if (env.LUNES_ADIA_BASE_URL) put("adia", "baseURL", env.LUNES_ADIA_BASE_URL)
  if (env.LUNES_ADIA_TOKEN_ENV) put("adia", "tokenEnv", env.LUNES_ADIA_TOKEN_ENV)
  if (env.LUNES_ADIA_ENABLED) put("adia", "enabled", env.LUNES_ADIA_ENABLED !== "0")
  if (env.LUNES_WORKDIR) (patch as Record<string, unknown>).workdir = env.LUNES_WORKDIR
  return deepMerge(out, patch)
}

export async function loadConfig(directory: string = process.cwd()): Promise<LunesConfig> {
  let config: LunesConfig = structuredClone(DEFAULT_CONFIG)
  const global = await readJsonc<Partial<LunesConfig>>(globalConfigPath())
  if (global) config = deepMerge(config, global)
  for (const file of projectConfigFiles(directory)) {
    const project = await readJsonc<Partial<LunesConfig>>(file)
    if (project) config = deepMerge(config, project)
  }
  return deepMerge(config, envOverrides())
}

export async function writeGlobalConfig(config: LunesConfig): Promise<void> {
  ensureLunesDirs()
  await Bun.write(globalConfigPath(), JSON.stringify(config, null, 2) + "\n")
}

export function secretsPath(): string {
  return join(lunesHome(), "secrets.json")
}

function readSecretsFile(): { secrets: Record<string, string>; corrupt: boolean } {
  try {
    const path = secretsPath()
    if (!existsSync(path)) return { secrets: {}, corrupt: false }
    const raw = readFileSync(path, "utf8")
    if (!raw.trim()) return { secrets: {}, corrupt: false }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { secrets: {}, corrupt: true }
    const out: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim()) out[key] = value
    }
    return { secrets: out, corrupt: false }
  } catch {
    return { secrets: {}, corrupt: true }
  }
}

function backupCorruptSecrets(): void {
  try {
    const path = secretsPath()
    if (existsSync(path)) writeFileSync(`${path}.corrupt-${Date.now()}.bak`, readFileSync(path))
  } catch {
    // Si no se puede respaldar, se continúa sin bloquear al usuario.
  }
}

function writeSecrets(secrets: Record<string, string>): void {
  ensureLunesDirs()
  const path = secretsPath()
  writeFileSync(path, JSON.stringify(secrets, null, 2) + "\n", { mode: 0o600 })
  try {
    chmodSync(path, 0o600)
  } catch {
    // Windows/FS sin soporte de permisos POSIX
  }
}

/** Read the local secrets file (providerID → API key). Never logs values. */
export function readSecrets(): Record<string, string> {
  return readSecretsFile().secrets
}

/** Persist an API key in ~/.lunes/secrets.json with owner-only permissions. */
export function saveApiKey(providerID: string, apiKey: string): void {
  const key = apiKey.trim()
  if (!key) throw new Error("API key vacía")
  const { secrets, corrupt } = readSecretsFile()
  if (corrupt) backupCorruptSecrets()
  secrets[providerID] = key
  writeSecrets(secrets)
}

export function deleteApiKey(providerID: string): boolean {
  const { secrets } = readSecretsFile()
  if (!(providerID in secrets)) return false
  delete secrets[providerID]
  writeSecrets(secrets)
  return true
}

export type ApiKeySource = "file" | "env" | "none"

export interface ApiKeyStatus {
  providerID: string
  providerName: string
  envVar?: string
  configured: boolean
  source: ApiKeySource
}

export function apiKeyStatus(provider: ProviderConfig): ApiKeyStatus {
  const base = {
    providerID: provider.id,
    providerName: provider.name,
    envVar: provider.apiKeyEnv,
  }
  if (readSecrets()[provider.id]?.trim()) return { ...base, configured: true, source: "file" }
  if (provider.apiKeyEnv && process.env[provider.apiKeyEnv]?.trim()) {
    return { ...base, configured: true, source: "env" }
  }
  return { ...base, configured: false, source: "none" }
}

/**
 * Resolve a provider API key without ever logging it.
 * Reads the secrets file on every call so keys saved at runtime work
 * immediately without rebuilding the provider.
 */
export function resolveApiKey(provider: ProviderConfig): string | undefined {
  const fromFile = readSecrets()[provider.id]?.trim()
  if (fromFile) return fromFile
  if (!provider.apiKeyEnv) return undefined
  const value = process.env[provider.apiKeyEnv]
  return value && value.trim() ? value.trim() : undefined
}

/**
 * Merge top-level keys into ~/.lunes/config.json (JSONC tolerated).
 * If the existing file is not valid JSON(C), throws without overwriting it so
 * the user's providers/MCP configuration is never silently lost.
 */
export function patchGlobalConfig(patch: Record<string, unknown>): void {
  ensureLunesDirs()
  const path = globalConfigPath()
  let current: Record<string, unknown> = {}
  if (existsSync(path)) {
    const raw = readFileSync(path, "utf8")
    if (raw.trim()) {
      let parsed: unknown
      try {
        parsed = JSON.parse(stripJsonComments(raw))
      } catch {
        throw new Error(`No se pudo leer ${path}: JSON inválido; no se modifica para no perder la configuración.`)
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`No se pudo leer ${path}: se esperaba un objeto JSON; no se modifica para no perder la configuración.`)
      }
      current = parsed as Record<string, unknown>
    }
  }
  const next = { ...current, ...patch }
  writeFileSync(path, JSON.stringify(next, null, 2) + "\n", "utf8")
}

export async function readExistingConfigFile(path: string): Promise<Record<string, unknown> | undefined> {
  return readJsonFile<Record<string, unknown>>(path)
}
