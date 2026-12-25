/** Typed REST client for the aida dashboard/serve API. */
import type { AidaOperation } from "./manifest"

export interface AidaRestOptions {
  baseURL: string
  token?: string
  timeoutMs?: number
  retries?: number
  fetchImpl?: typeof fetch
}

export class AidaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: string,
  ) {
    super(message)
    this.name = "AidaError"
  }
}

const SENSITIVE = /token|ticket|secret|password|authorization/i

/** Keep credentials out of anything that can reach logs or the UI. */
export function redact(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/(token|ticket|secret|password)=([^&\s]+)/gi, "$1=***")
  }
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE.test(key) ? "***" : redact(entry)
    }
    return out
  }
  return value
}

export class AidaRestClient {
  private readonly baseURL: string
  private readonly token?: string
  private readonly timeoutMs: number
  private readonly retries: number
  private readonly fetchImpl: typeof fetch

  constructor(options: AidaRestOptions) {
    this.baseURL = options.baseURL.replace(/\/+$/, "")
    this.token = options.token
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.retries = options.retries ?? 2
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  get hasToken(): boolean {
    return Boolean(this.token)
  }

  private buildURL(path: string, query?: Record<string, unknown>): string {
    const normalized = path.startsWith("/") ? path : `/${path}`
    const url = new URL(this.baseURL + normalized)
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined || value === null) continue
      url.searchParams.set(key, String(value))
    }
    return url.toString()
  }

  async request<T = unknown>(
    method: string,
    path: string,
    options: { query?: Record<string, unknown>; body?: unknown; timeoutMs?: number } = {},
  ): Promise<T> {
    let lastError: AidaError | undefined
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? this.timeoutMs)
      try {
        const headers: Record<string, string> = { Accept: "application/json" }
        if (this.token) headers["X-AIDA-Session-Token"] = this.token
        let body: string | undefined
        if (options.body !== undefined) {
          headers["Content-Type"] = "application/json"
          body = JSON.stringify(options.body)
        }
        const response = await this.fetchImpl(this.buildURL(path, options.query), {
          method,
          headers,
          body,
          signal: controller.signal,
        })
        const text = await response.text()
        if (!response.ok) {
          const error = new AidaError(`aida HTTP ${response.status} en ${method} ${path}`, response.status, text.slice(0, 500))
          if ((response.status === 429 || response.status >= 500) && attempt < this.retries) {
            lastError = error
            await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt))
            continue
          }
          throw error
        }
        if (!text) return undefined as T
        try {
          return JSON.parse(text) as T
        } catch {
          return text as unknown as T
        }
      } catch (error) {
        if (error instanceof AidaError) throw error
        const aborted = controller.signal.aborted
        lastError = new AidaError(aborted ? `aida: timeout tras ${options.timeoutMs ?? this.timeoutMs}ms en ${method} ${path}` : `aida: error de red en ${method} ${path}: ${String(error)}`)
        if (aborted || attempt >= this.retries) throw lastError
        await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt))
      } finally {
        clearTimeout(timer)
      }
    }
    throw lastError ?? new AidaError("aida: petición fallida")
  }

  async health(): Promise<{ ok: boolean; body: unknown }> {
    try {
      const body = await this.request("GET", "/api/health", { timeoutMs: 5000 })
      return { ok: true, body }
    } catch (error) {
      return { ok: false, body: error instanceof Error ? error.message : String(error) }
    }
  }

  status(): Promise<unknown> {
    return this.request("GET", "/api/status")
  }

  /** Execute a manifest operation, resolving :path params and splitting query/body. */
  async invoke(operation: AidaOperation, params: Record<string, unknown> = {}): Promise<unknown> {
    if (operation.transport !== "rest" || !operation.method || !operation.path) {
      throw new AidaError(`La operación ${operation.id} no es REST`)
    }
    let path = operation.path
    const remaining: Record<string, unknown> = { ...params }
    for (const match of operation.path.matchAll(/:([A-Za-z_]+)/g)) {
      const name = match[1]!
      const value = params[name]
      if (value === undefined) throw new AidaError(`Falta el parámetro "${name}" para ${operation.id}`)
      const encoded = String(value)
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/")
      path = path.replace(`:${name}`, encoded)
      delete remaining[name]
    }
    if (operation.id === "raw.get" || operation.id === "raw.request") {
      if (!path.startsWith("/")) throw new AidaError("La ruta debe empezar por / (por ejemplo /api/sessions)")
      if (/^[a-z]+:/i.test(path) || path.startsWith("//")) throw new AidaError("Solo se permiten rutas relativas al servicio aida")
    }

    let method: string = operation.method
    let body: unknown
    const query: Record<string, unknown> = {}
    if (operation.id === "raw.request") {
      method = String(params.method ?? "POST").toUpperCase()
      body = params.body
    } else if (method === "GET" || method === "DELETE") {
      Object.assign(query, remaining, (params.query as Record<string, unknown> | undefined) ?? {})
    } else {
      body = remaining
    }
    if (operation.id === "raw.get" && params.query) Object.assign(query, params.query as Record<string, unknown>)
    return this.request(method, path, { query, body })
  }
}
