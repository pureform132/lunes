/**
 * Provider layer. One battle-tested OpenAI-compatible client covers NVIDIA
 * NIM, LM Studio, Ollama's OpenAI endpoint, OpenRouter and most gateways; the
 * interface leaves room for native Anthropic later.
 */
import type {
  ChatContentPart,
  ChatMessage,
  ChatRequest,
  Message,
  ModelInfo,
  Provider,
  ProviderChunk,
  ProviderConfig,
  TokenUsage,
} from "./types"
import { resolveApiKey } from "./config"
import { effortForProvider } from "./effort"
import { sleep, truncate } from "./util"
import { readFileSync, statSync } from "node:fs"
import { isAbsolute, resolve } from "node:path"

export interface ProviderOptions {
  retries?: number
  /** Base backoff in ms; doubled per attempt with jitter. */
  backoffMs?: number
  /** Hard cap for one request+stream, ms (default 10 min or LUNES_REQUEST_TIMEOUT_MS). */
  timeoutMs?: number
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message)
    this.name = "ProviderError"
  }
}

export class OpenAICompatibleProvider implements Provider {
  readonly id: string
  readonly name: string
  readonly kind
  private readonly retries: number
  private readonly backoffMs: number
  private readonly timeoutMs: number

  constructor(
    readonly config: ProviderConfig,
    options: ProviderOptions = {},
  ) {
    this.id = config.id
    this.name = config.name
    this.kind = config.kind
    this.retries = options.retries ?? 2
    this.backoffMs = options.backoffMs ?? 500
    this.timeoutMs = options.timeoutMs ?? Number(process.env.LUNES_REQUEST_TIMEOUT_MS ?? 600_000)
  }

  private get baseURL(): string {
    return (this.config.baseURL ?? "https://integrate.api.nvidia.com/v1").replace(/\/+$/, "")
  }

  /** Read on every use so keys saved at runtime work without rebuilding the provider. */
  private apiKey(): string | undefined {
    return resolveApiKey(this.config)
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      ...this.config.headers,
    }
    const apiKey = this.apiKey()
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    return headers
  }

  async models(): Promise<ModelInfo[]> {
    const configured: ModelInfo[] = Object.entries(this.config.models ?? {}).map(([modelID, info]) => ({
      id: modelID,
      providerID: this.id,
      name: info.name ?? modelID,
      contextWindow: info.contextWindow ?? 131072,
      outputLimit: info.outputLimit ?? 16384,
      supportsTools: info.supportsTools ?? true,
      supportsReasoning: info.supportsReasoning ?? false,
      inputPrice: info.inputPrice ?? 0,
      outputPrice: info.outputPrice ?? 0,
    }))
    try {
      const response = await fetch(`${this.baseURL}/models`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok) return configured
      const body = (await response.json()) as { data?: Array<{ id?: string }> }
      const remote = (body.data ?? [])
        .map((entry) => entry.id)
        .filter((value): value is string => Boolean(value))
        .map((modelID) =>
          this.config.stripModelPrefix && modelID.startsWith(this.config.stripModelPrefix)
            ? modelID.slice(this.config.stripModelPrefix.length)
            : modelID,
        )
      if (remote.length === 0) return configured
      return remote.map((modelID) => {
        const known = configured.find((model) => model.id === modelID)
        return (
          known ?? {
            id: modelID,
            providerID: this.id,
            name: modelID,
            contextWindow: 131072,
            outputLimit: 16384,
            supportsTools: true,
            supportsReasoning: false,
            inputPrice: 0,
            outputPrice: 0,
          }
        )
      })
    } catch {
      return configured
    }
  }

  async *stream(request: ChatRequest): AsyncGenerator<ProviderChunk> {
    if (!this.apiKey()) {
      yield {
        type: "error",
        error: `Falta la API key del proveedor ${this.name}. Define ${this.config.apiKeyEnv ?? "su variable de entorno"}.`,
        retryable: false,
      }
      return
    }

    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages.map(toWireMessage),
      stream: true,
      stream_options: { include_usage: true },
      temperature: this.config.temperature ?? request.temperature ?? 0.3,
    }
    if (request.effort) body.reasoning_effort = effortForProvider(this.config, request.effort)
    if (request.maxTokens) body.max_tokens = request.maxTokens
    if (request.tools?.length) {
      body.tools = request.tools.map((tool) => ({
        type: "function",
        function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      }))
      body.tool_choice = "auto"
    }

    let attempt = 0
    let effortDropped = false
    while (true) {
      const timeoutSignal = AbortSignal.timeout(this.timeoutMs)
      const signal = request.signal ? AbortSignal.any([request.signal, timeoutSignal]) : timeoutSignal
      try {
        const response = await fetch(`${this.baseURL}/chat/completions`, {
          method: "POST",
          headers: this.headers(),
          body: JSON.stringify(body),
          signal,
        })
        if (!response.ok) {
          const text = await response.text().catch(() => "")
          // Si el proveedor no admite reasoning_effort, se reintenta una vez sin él
          // en vez de tumbar el turno (el modelo sigue respondiendo con su esfuerzo por defecto).
          if (response.status === 400 && body.reasoning_effort !== undefined && !effortDropped && /reasoning[_ ]?effort|effort/i.test(text)) {
            effortDropped = true
            delete body.reasoning_effort
            continue
          }
          const retryable = response.status === 429 || response.status >= 500
          if (retryable && attempt < this.retries) {
            attempt++
            await sleep(this.backoffMs * 2 ** (attempt - 1) + Math.random() * 250, request.signal)
            continue
          }
          yield {
            type: "error",
            error: `HTTP ${response.status} de ${this.name}: ${truncate(text, 600)}`,
            retryable,
          }
          return
        }
        if (!response.body) {
          yield { type: "error", error: "La respuesta no tiene cuerpo", retryable: true }
          return
        }
        yield* this.parseStream(response.body, signal)
        return
      } catch (error) {
        if (request.signal?.aborted) {
          yield { type: "finish", reason: "aborted" }
          return
        }
        if (timeoutSignal.aborted) {
          yield {
            type: "error",
            error: `Timeout de ${this.timeoutMs}ms esperando a ${this.name} (LUNES_REQUEST_TIMEOUT_MS para ajustarlo)`,
            retryable: false,
          }
          return
        }
        if (attempt < this.retries) {
          attempt++
          await sleep(this.backoffMs * 2 ** (attempt - 1) + Math.random() * 250, request.signal)
          continue
        }
        yield { type: "error", error: `Error de red: ${String(error)}`, retryable: true }
        return
      }
    }
  }

  private async *parseStream(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<ProviderChunk> {
    const decoder = new TextDecoder()
    let buffer = ""
    let finished = false
    const reader = body.getReader()
    try {
      while (true) {
        if (signal?.aborted) break
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let newline: number
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).replace(/\r$/, "")
          buffer = buffer.slice(newline + 1)
          if (!line.startsWith("data:")) continue
          const payload = line.slice(5).trim()
          if (!payload || payload === "[DONE]") continue
          let json: any
          try {
            json = JSON.parse(payload)
          } catch {
            continue
          }
          if (json.error) {
            yield { type: "error", error: String(json.error.message ?? json.error), retryable: false }
            return
          }
          const choice = json.choices?.[0]
          const delta = choice?.delta ?? {}
          const reasoning = delta.reasoning_content ?? delta.reasoning
          if (typeof reasoning === "string" && reasoning) yield { type: "reasoning", text: reasoning }
          if (typeof delta.content === "string" && delta.content) yield { type: "text", text: delta.content }
          for (const call of delta.tool_calls ?? []) {
            yield {
              type: "tool_call",
              index: call.index ?? 0,
              id: call.id,
              name: call.function?.name,
              arguments: call.function?.arguments,
            }
          }
          if (json.usage) {
            yield { type: "usage", usage: mapUsage(json.usage) }
          }
          if (choice?.finish_reason) {
            finished = true
            yield { type: "finish", reason: String(choice.finish_reason) }
          }
        }
      }
    } finally {
      reader.releaseLock()
    }
    if (!finished) yield { type: "finish", reason: signal?.aborted ? "aborted" : "end" }
  }
}

function toWireMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "tool",
      tool_call_id: message.toolCallID,
      content: message.content ?? "",
    }
  }
  if (message.role === "assistant") {
    const wire: Record<string, unknown> = { role: "assistant", content: message.content ?? null }
    if (message.toolCalls?.length) {
      wire.tool_calls = message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: call.arguments },
      }))
    }
    return wire
  }
  return { role: message.role, content: message.content ?? "" }
}

export function mapUsage(usage: Record<string, unknown>): TokenUsage {
  const completionDetails = usage.completion_tokens_details as { reasoning_tokens?: number } | undefined
  const promptDetails = usage.prompt_tokens_details as { cached_tokens?: number } | undefined
  const cacheRead =
    promptDetails?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? usage.cache_read_input_tokens ?? 0
  const cacheWrite = Number(usage.cache_creation_input_tokens ?? 0)
  return {
    input: Number(usage.prompt_tokens ?? 0),
    output: Number(usage.completion_tokens ?? 0),
    reasoning: Number(completionDetails?.reasoning_tokens ?? 0) || undefined,
    cacheRead: Number(cacheRead ?? 0) || undefined,
    ...(cacheWrite > 0 ? { cacheWrite } : {}),
  }
}

export function createProvider(config: ProviderConfig, options?: ProviderOptions): Provider {
  switch (config.kind) {
    case "openai-compatible":
      return new OpenAICompatibleProvider(config, options)
    case "mock":
      return new ScriptedProvider(config.id, [])
    default:
      throw new ProviderError(`Tipo de proveedor no soportado: ${config.kind}`)
  }
}

/** Deterministic provider used by tests and offline demos. */
export class ScriptedProvider implements Provider {
  readonly kind = "mock" as const
  readonly name = "Scripted"
  private cursor = 0

  constructor(
    readonly id: string,
    private readonly turns: Array<Array<ProviderChunk>>,
  ) {}

  async models(): Promise<ModelInfo[]> {
    return [
      {
        id: "mock-1",
        providerID: this.id,
        name: "Mock 1",
        // Realistic window (the persona dictionary alone is ~34k tokens);
        // compaction tests pin their own explicit small-window models.
        contextWindow: 200_000,
        outputLimit: 2048,
        supportsTools: true,
        supportsReasoning: true,
        inputPrice: 0,
        outputPrice: 0,
      },
    ]
  }

  async *stream(_request: ChatRequest): AsyncGenerator<ProviderChunk> {
    const turn = this.turns[this.cursor++] ?? [{ type: "text", text: "ok" }, { type: "finish", reason: "stop" }]
    for (const chunk of turn) yield chunk
  }
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
}

/** Largest image attached to a message (bytes). */
export const MAX_IMAGE_BYTES = 8_000_000

export function imageMimeForPath(path: string, mime?: string): string | undefined {
  if (mime && mime.startsWith("image/")) return mime
  const ext = /\.[a-z0-9]+$/i.exec(path)?.[0]?.toLowerCase() ?? ""
  return IMAGE_MIME_BY_EXT[ext]
}

function readImagePart(path: string, directory?: string): ChatContentPart | undefined {
  try {
    const absolute = isAbsolute(path) ? path : resolve(directory ?? process.cwd(), path)
    const stat = statSync(absolute)
    if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES) return undefined
    const mime = imageMimeForPath(absolute)
    if (!mime) return undefined
    const data = readFileSync(absolute).toString("base64")
    return { type: "image_url", image_url: { url: `data:${mime};base64,${data}` } }
  } catch {
    return undefined
  }
}

/**
 * Cap a tool result before it is sent back to the provider, keeping the head
 * and the tail (where summaries and exit codes usually live). The full output
 * remains stored in SQLite and visible in the TUI.
 */
export function trimToolOutput(output: string, maxChars: number): string {
  if (maxChars <= 0 || output.length <= maxChars) return output
  if (maxChars < 160) return output.slice(0, maxChars)
  const head = Math.floor(maxChars * 0.7)
  const tail = Math.max(0, maxChars - head - 60)
  const omitted = output.length - head - tail
  return `${output.slice(0, head)}\n… [${omitted} caracteres omitidos; salida completa en la sesión] …\n${tail > 0 ? output.slice(-tail) : ""}`
}

export interface HistoryToChatOptions {
  directory?: string
  /** Cap for each tool result sent to the provider (default 6000 / LUNES_TOOL_OUTPUT_CHARS). */
  maxToolOutputChars?: number
  /** Cap for old tool results beyond the recent window (default 1200 / LUNES_TOOL_OUTPUT_OLD_CHARS). */
  oldToolOutputChars?: number
  /** Most recent tool results kept with the larger cap (default 4 / LUNES_TOOL_OUTPUT_RECENT). */
  recentToolResults?: number
}

function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

/** Convert stored L.U.N.E.S. messages into provider chat messages. */
export function historyToChat(messages: Message[], options: HistoryToChatOptions = {}): ChatMessage[] {
  const out: ChatMessage[] = []
  const maxToolOutputChars = options.maxToolOutputChars ?? envNumber("LUNES_TOOL_OUTPUT_CHARS", 6000)
  const oldToolOutputChars = options.oldToolOutputChars ?? envNumber("LUNES_TOOL_OUTPUT_OLD_CHARS", 1200)
  const recentToolResults = options.recentToolResults ?? envNumber("LUNES_TOOL_OUTPUT_RECENT", 4)
  const toolResults = messages.flatMap((message) => message.parts.filter((part) => part.type === "tool_result"))
  const resultCap = new Map<string, number>()
  toolResults.forEach((part, index) => {
    const recent = toolResults.length - index <= recentToolResults
    resultCap.set(part.id, recent ? maxToolOutputChars : oldToolOutputChars)
  })
  for (const message of messages) {
    if (message.role === "user") {
      const text = message.parts
        .filter((part) => part.type === "text")
        .map((part) => (part as { text: string }).text)
        .join("\n")
      const content: ChatContentPart[] = []
      if (text) content.push({ type: "text", text })
      for (const part of message.parts) {
        if (part.type !== "file") continue
        const file = part as { path: string; mime?: string }
        const image = readImagePart(file.path, options.directory)
        if (image) content.push(image)
        else content.push({ type: "text", text: `[archivo adjunto: ${file.path}]` })
      }
      if (content.length === 0) content.push({ type: "text", text: "(vacío)" })
      const hasImage = content.some((entry) => entry.type === "image_url")
      // Text-only messages stay as plain strings for maximum provider compatibility.
      out.push({
        role: "user",
        content: hasImage
          ? content
          : content
              .map((entry) => (entry.type === "text" ? entry.text : ""))
              .filter(Boolean)
              .join("\n"),
      })
      continue
    }
    if (message.role !== "assistant") continue
    const text = message.parts
      .filter((part) => part.type === "text")
      .map((part) => (part as { text: string }).text)
      .join("")
    const calls = message.parts.filter((part) => part.type === "tool_call") as Array<{
      callID: string
      name: string
      arguments: Record<string, unknown>
    }>
    if (calls.length > 0) {
      out.push({
        role: "assistant",
        content: text || null,
        toolCalls: calls.map((call) => ({
          id: call.callID,
          name: call.name,
          arguments: JSON.stringify(call.arguments ?? {}),
        })),
      })
      for (const call of calls) {
        const result = message.parts.find(
          (part) => part.type === "tool_result" && (part as { callID: string }).callID === call.callID,
        ) as { id: string; output: string } | undefined
        if (result) {
          const cap = resultCap.get(result.id) ?? maxToolOutputChars
          out.push({ role: "tool", toolCallID: call.callID, toolName: call.name, content: trimToolOutput(result.output, cap) })
        }
      }
      continue
    }
    if (text) out.push({ role: "assistant", content: text })
  }
  return out
}
