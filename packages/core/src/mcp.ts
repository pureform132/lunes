/**
 * MCP client manager: local stdio servers and remote streamable-HTTP servers,
 * with per-request timeouts, reconnect and tool/resource/prompt discovery.
 */
import type { EventBus } from "./events"
import type { JsonSchema, McpServerConfig, McpServerState, ToolDefinition, ToolResult } from "./types"
import { truncate } from "./util"

interface JsonRpcResponse {
  jsonrpc: "2.0"
  id?: number | string
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
  method?: string
  params?: unknown
}

interface Transport {
  request(method: string, params: unknown, timeoutMs: number): Promise<unknown>
  notify(method: string, params: unknown): Promise<void>
  close(): Promise<void>
}

/** Replace `${VAR}` in header/env values with process environment values. */
export function expandEnv(value: string): string {
  return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => process.env[name] ?? "")
}

class StdioTransport implements Transport {
  private nextID = 1
  private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  private buffer = ""
  private readonly proc: ReturnType<typeof Bun.spawn>
  private closed = false

  constructor(
    command: string[],
    environment: Record<string, string> = {},
    private readonly onNotification?: (message: JsonRpcResponse) => void,
  ) {
    if (!command.length) throw new Error("comando MCP vacío")
    this.proc = Bun.spawn({
      cmd: command,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, ...Object.fromEntries(Object.entries(environment).map(([k, v]) => [k, expandEnv(v)])) },
    })
    void this.readLoop()
  }

  private async writeRaw(payload: string): Promise<void> {
    const stdin = this.proc.stdin as import("bun").FileSink
    await stdin.write(payload + "\n")
    await stdin.flush()
  }

  private async readLoop(): Promise<void> {
    const decoder = new TextDecoder()
    try {
      for await (const chunk of this.proc.stdout as unknown as AsyncIterable<Uint8Array>) {
        this.buffer += decoder.decode(chunk, { stream: true })
        let newline: number
        while ((newline = this.buffer.indexOf("\n")) >= 0) {
          const line = this.buffer.slice(0, newline).trim()
          this.buffer = this.buffer.slice(newline + 1)
          if (!line) continue
          try {
            const message = JSON.parse(line) as JsonRpcResponse
            if (typeof message.id === "number" && !message.method) {
              const waiter = this.pending.get(message.id)
              if (waiter) {
                this.pending.delete(message.id)
                if (message.error) waiter.reject(new Error(`MCP ${message.error.code}: ${message.error.message}`))
                else waiter.resolve(message.result)
              }
              continue
            }
            if (message.method) {
              if (message.id !== undefined) {
                // Server-initiated request (sampling, elicitation…): we do not support it.
                void this.writeRaw(
                  JSON.stringify({
                    jsonrpc: "2.0",
                    id: message.id,
                    error: { code: -32601, message: `Método no soportado por L.U.N.E.S.: ${message.method}` },
                  }),
                ).catch(() => {})
              } else {
                this.onNotification?.(message)
              }
            }
          } catch {
            // ignore non-JSON lines (server logs)
          }
        }
      }
    } catch {
      // process ended
    }
    for (const waiter of this.pending.values()) waiter.reject(new Error("servidor MCP terminó"))
    this.pending.clear()
  }

  async request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    if (this.closed) throw new Error("transporte MCP cerrado")
    const requestID = this.nextID++
    const payload = JSON.stringify({ jsonrpc: "2.0", id: requestID, method, params })
    const promise = new Promise<unknown>((resolve, reject) => {
      this.pending.set(requestID, { resolve, reject })
    })
    await this.writeRaw(payload)
    return withTimeout(promise, timeoutMs, `MCP ${method} sin respuesta en ${timeoutMs}ms`)
  }

  async notify(method: string, params: unknown): Promise<void> {
    if (this.closed) return
    await this.writeRaw(JSON.stringify({ jsonrpc: "2.0", method, params }))
  }

  async close(): Promise<void> {
    this.closed = true
    try {
      this.proc.kill()
    } catch {
      // already dead
    }
  }
}

export interface HttpAuthProvider {
  /** Current access token (refreshing it if it is about to expire). */
  get: () => Promise<string | undefined>
  /** Force a refresh after a 401. */
  refresh: () => Promise<string | undefined>
}

class HttpTransport implements Transport {
  private nextID = 1
  private sessionID?: string
  private readonly headers: Record<string, string>

  constructor(
    private readonly url: string,
    headers: Record<string, string> = {},
    private readonly auth?: HttpAuthProvider,
    private readonly onNotification?: (message: JsonRpcResponse) => void,
  ) {
    this.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, expandEnv(v)]))
  }

  private requestHeaders(token?: string): Record<string, string> {
    return {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...this.headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(this.sessionID ? { "Mcp-Session-Id": this.sessionID } : {}),
    }
  }

  private async post(init: { body: string; timeoutMs: number }, forceRefresh = false): Promise<Response> {
    const token = this.auth ? (forceRefresh ? await this.auth.refresh() : await this.auth.get()) : undefined
    return fetch(this.url, {
      method: "POST",
      headers: this.requestHeaders(token),
      body: init.body,
      signal: AbortSignal.timeout(init.timeoutMs),
    })
  }

  async request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    const requestID = this.nextID++
    const init = { body: JSON.stringify({ jsonrpc: "2.0", id: requestID, method, params }), timeoutMs }
    let response = await this.post(init)
    // Expired or revoked token: refresh once and retry.
    if (response.status === 401 && this.auth) response = await this.post(init, true)
    const session = response.headers.get("mcp-session-id")
    if (session) this.sessionID = session
    if (!response.ok) throw new Error(`MCP HTTP ${response.status}: ${truncate(await response.text(), 300)}`)
    const contentType = response.headers.get("content-type") ?? ""
    if (contentType.includes("text/event-stream") && response.body) {
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let newline: number
          while ((newline = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, newline).replace(/\r$/, "")
            buffer = buffer.slice(newline + 1)
            if (!line.startsWith("data:")) continue
            const data = line.slice(5).trim()
            if (!data) continue
            const message = JSON.parse(data) as JsonRpcResponse
            if (message.id === requestID) {
              if (message.error) throw new Error(`MCP ${message.error.code}: ${message.error.message}`)
              return message.result
            }
            if (message.method && message.id === undefined) this.onNotification?.(message)
          }
        }
      } finally {
        reader.releaseLock()
      }
      throw new Error(`MCP ${method}: stream cerrado sin respuesta`)
    }
    const body = (await response.json()) as JsonRpcResponse
    if (body.error) throw new Error(`MCP ${body.error.code}: ${body.error.message}`)
    return body.result
  }

  async notify(method: string, params: unknown): Promise<void> {
    const init = { body: JSON.stringify({ jsonrpc: "2.0", method, params }), timeoutMs: 10_000 }
    let response = await this.post(init)
    if (response.status === 401 && this.auth) response = await this.post(init, true)
  }

  async close(): Promise<void> {
    // stateless
  }
}

export class McpClient {
  private transport?: Transport
  private state: McpServerState
  private toolsCache: Array<{ name: string; description?: string; inputSchema?: JsonSchema }> = []
  private resourcesCache: Array<{ uri: string; name?: string; mimeType?: string }> = []
  private promptsCache: Array<{ name: string; description?: string }> = []

  constructor(
    readonly name: string,
    private readonly config: McpServerConfig,
    private readonly oauth?: import("./mcp-oauth").McpOAuth,
    private readonly onToolsChanged?: () => void,
  ) {
    this.state = { name, status: config.enabled === false ? "disabled" : "connecting", tools: [], resources: [], prompts: [] }
  }

  private handleNotification(message: JsonRpcResponse): void {
    if (message.method === "notifications/tools/list_changed") {
      void this.refresh()
        .then(() => {
          this.onToolsChanged?.()
        })
        .catch(() => {})
      return
    }
    if (message.method === "notifications/resources/list_changed" || message.method === "notifications/prompts/list_changed") {
      void this.refresh().catch(() => {})
    }
  }

  get status(): McpServerState {
    return { ...this.state }
  }

  /** Force the client back to "needs-auth" (used after logout). */
  markNeedsAuth(message = "Sesión cerrada"): void {
    this.state = { ...this.state, status: "needs-auth", error: message, tools: [], resources: [], prompts: [] }
    this.toolsCache = []
    this.resourcesCache = []
    this.promptsCache = []
  }

  private timeout(): number {
    return this.config.timeout ?? 20_000
  }

  async connect(): Promise<void> {
    if (this.config.enabled === false) return
    try {
      const oauth = this.oauth
      const onNotification = (message: JsonRpcResponse): void => this.handleNotification(message)
      this.transport =
        this.config.type === "local"
          ? new StdioTransport(this.config.command, this.config.environment, onNotification)
          : new HttpTransport(
              this.config.url,
              this.config.headers,
              oauth
                ? {
                    get: () => oauth.accessToken(this.name, (this.config as { url: string }).url),
                    refresh: async () => {
                      const record = await oauth.refresh(this.name, (this.config as { url: string }).url)
                      return record?.accessToken
                    },
                  }
                : undefined,
              onNotification,
            )
      await this.transport.request(
        "initialize",
        {
          protocolVersion: "2025-06-18",
          capabilities: { roots: { listChanged: false }, sampling: {} },
          clientInfo: { name: "lunes", version: "0.1.0" },
        },
        this.timeout(),
      )
      await this.transport.notify("notifications/initialized", {})
      await this.refresh()
      this.state = { ...this.state, status: "connected", error: undefined, lastConnectedAt: Date.now() }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const authProblem = /\b401\b|authorization|unauthoriz|unauthenticated|oauth|bearer|sign in|autoriz/i.test(message)
      this.state = { ...this.state, status: authProblem ? "needs-auth" : "error", error: message }
      await this.transport?.close().catch(() => {})
      this.transport = undefined
    }
  }

  async refresh(): Promise<void> {
    if (!this.transport) return
    const [tools, resources, prompts] = await Promise.allSettled([
      this.transport.request("tools/list", {}, this.timeout()) as Promise<{ tools?: Array<{ name: string; description?: string; inputSchema?: JsonSchema }> }>,
      this.transport.request("resources/list", {}, this.timeout()) as Promise<{ resources?: Array<{ uri: string; name?: string; mimeType?: string }> }>,
      this.transport.request("prompts/list", {}, this.timeout()) as Promise<{ prompts?: Array<{ name: string; description?: string }> }>,
    ])
    if (tools.status === "fulfilled") this.toolsCache = tools.value.tools ?? []
    if (resources.status === "fulfilled") this.resourcesCache = resources.value.resources ?? []
    if (prompts.status === "fulfilled") this.promptsCache = prompts.value.prompts ?? []
    this.state = {
      ...this.state,
      tools: this.toolsCache.map((tool) => tool.name),
      resources: this.resourcesCache.map((resource) => resource.uri),
      prompts: this.promptsCache.map((prompt) => prompt.name),
    }
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (!this.transport) return { output: `Servidor MCP ${this.name} no conectado`, isError: true }
    try {
      const result = (await this.transport.request(
        "tools/call",
        { name, arguments: args },
        Math.max(this.timeout(), 120_000),
      )) as { content?: Array<{ type: string; text?: string }>; isError?: boolean }
      const text = (result.content ?? [])
        .map((item) => (item.type === "text" ? item.text : `[${item.type}]`))
        .filter(Boolean)
        .join("\n")
      return { output: text || "(sin contenido)", isError: result.isError }
    } catch (error) {
      return { output: `Error MCP ${this.name}/${name}: ${error instanceof Error ? error.message : String(error)}`, isError: true }
    }
  }

  async readResource(uri: string): Promise<unknown> {
    return this.transport?.request("resources/read", { uri }, this.timeout())
  }

  async getPrompt(name: string, args: Record<string, string> = {}): Promise<unknown> {
    return this.transport?.request("prompts/get", { name, arguments: args }, this.timeout())
  }

  async close(): Promise<void> {
    await this.transport?.close()
    this.transport = undefined
  }

  toToolDefinitions(): ToolDefinition[] {
    const safeServer = this.name.replace(/[^a-zA-Z0-9_]/g, "_")
    return this.toolsCache.map((tool) => ({
      id: `mcp_${safeServer}_${tool.name.replace(/[^a-zA-Z0-9_]/g, "_")}`,
      description: `[MCP ${this.name}] ${tool.description ?? tool.name}`,
      parameters: tool.inputSchema ?? { type: "object", properties: {} },
      execute: (input) => this.callTool(tool.name, input),
    }))
  }

  toPromptIndex(): Array<{ name: string; description?: string }> {
    return this.promptsCache
  }
}

export class McpManager {
  private readonly clients = new Map<string, McpClient>()
  private stopped = false

  constructor(
    private readonly servers: Record<string, McpServerConfig>,
    private readonly bus?: EventBus,
    private readonly oauth?: import("./mcp-oauth").McpOAuth,
    private readonly onToolsChanged?: (server: string) => void,
  ) {}

  async start(): Promise<void> {
    await Promise.all(
      Object.entries(this.servers).map(async ([name, config]) => {
        if (this.stopped) return
        const client = new McpClient(name, config, this.oauth, () => {
          this.bus?.emit("mcp.tools.changed", { server: name, tools: client.status.tools })
          this.onToolsChanged?.(name)
        })
        this.clients.set(name, client)
        if (config.enabled === false) {
          this.bus?.emit("mcp.status", { server: name, state: client.status })
          return
        }
        await client.connect()
        if (this.stopped) {
          await client.close().catch(() => {})
          return
        }
        this.bus?.emit("mcp.status", { server: name, state: client.status })
      }),
    )
  }

  async reconnect(name: string): Promise<McpServerState | undefined> {
    const client = this.clients.get(name)
    if (!client) return undefined
    await client.close()
    await client.connect()
    const state = client.status
    this.bus?.emit("mcp.status", { server: name, state })
    return state
  }

  /** Mark a server as signed out and drop its tools. */
  markNeedsAuth(name: string, message?: string): McpServerState | undefined {
    const client = this.clients.get(name)
    if (!client) return undefined
    client.markNeedsAuth(message)
    const state = client.status
    this.bus?.emit("mcp.status", { server: name, state })
    return state
  }

  states(): McpServerState[] {
    return [...this.clients.values()].map((client) => client.status)
  }

  tools(): ToolDefinition[] {
    return [...this.clients.values()].flatMap((client) =>
      client.status.status === "connected" ? client.toToolDefinitions() : [],
    )
  }

  async readResource(server: string, uri: string): Promise<unknown> {
    const client = this.clients.get(server)
    if (!client) throw new Error(`Servidor MCP desconocido: ${server}`)
    return client.readResource(uri)
  }

  async getPrompt(server: string, name: string, args: Record<string, string> = {}): Promise<unknown> {
    const client = this.clients.get(server)
    if (!client) throw new Error(`Servidor MCP desconocido: ${server}`)
    return client.getPrompt(name, args)
  }

  prompts(): Array<{ server: string; name: string; description?: string }> {
    return [...this.clients.entries()].flatMap(([server, client]) =>
      client.toPromptIndex().map((prompt) => ({ server, ...prompt })),
    )
  }

  async stop(): Promise<void> {
    this.stopped = true
    await Promise.all(
      [...this.clients.values()].map(async (client) => {
        try {
          await client.close()
        } catch {
          // already closed
        }
      }),
    )
    this.clients.clear()
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}
