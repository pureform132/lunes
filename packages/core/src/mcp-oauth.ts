/**
 * MCP OAuth 2.1 (authorization code + PKCE) for remote MCP servers:
 * protected-resource discovery, authorization-server metadata, dynamic client
 * registration, loopback callback, token storage/refresh and logout.
 * Tokens live in ~/.lunes/mcp-auth.json and are never logged.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { lunesHome } from "./config"
import { id, now } from "./util"

export interface OAuthProtectedResource {
  resource?: string
  authorization_servers?: string[]
  scopes_supported?: string[]
  bearer_methods_supported?: string[]
}

export interface OAuthServerMetadata {
  issuer?: string
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint?: string
  revocation_endpoint?: string
  code_challenge_methods_supported?: string[]
  token_endpoint_auth_methods_supported?: string[]
  scopes_supported?: string[]
  grant_types_supported?: string[]
}

export interface OAuthTokenRecord {
  serverName: string
  serverURL: string
  clientID: string
  clientSecret?: string
  accessToken: string
  refreshToken?: string
  tokenType: string
  scope?: string
  expiresAt?: number
  resource?: string
  updatedAt: number
}

export class McpOAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "McpOAuthError"
  }
}

export function mcpAuthPath(): string {
  return process.env.LUNES_MCP_AUTH_FILE?.trim() || join(lunesHome(), "mcp-auth.json")
}

/** Persistent token store keyed by MCP server name. */
export class McpOAuthStore {
  constructor(private readonly path: string = mcpAuthPath()) {}

  all(): Record<string, OAuthTokenRecord> {
    try {
      const parsed = JSON.parse(readFileSync(this.path, "utf8")) as Record<string, OAuthTokenRecord>
      return parsed && typeof parsed === "object" ? parsed : {}
    } catch {
      return {}
    }
  }

  get(serverName: string): OAuthTokenRecord | undefined {
    return this.all()[serverName]
  }

  set(serverName: string, record: OAuthTokenRecord): void {
    const all = this.all()
    all[serverName] = record
    mkdirSync(dirname(this.path), { recursive: true })
    writeFileSync(this.path, JSON.stringify(all, null, 2) + "\n", { encoding: "utf8", mode: 0o600 })
  }

  delete(serverName: string): boolean {
    const all = this.all()
    if (!(serverName in all)) return false
    delete all[serverName]
    writeFileSync(this.path, JSON.stringify(all, null, 2) + "\n", "utf8")
    return true
  }
}

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

function originOf(url: string): string {
  return new URL(url).origin
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T | undefined> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) })
    if (!response.ok) return undefined
    const text = await response.text()
    try {
      return JSON.parse(text) as T
    } catch {
      return undefined
    }
  } catch {
    return undefined
  }
}

export interface StartLoginOptions {
  clientID?: string
  clientSecret?: string
  scope?: string
  port?: number
  timeoutMs?: number
  openBrowser?: (url: string) => void
}

export interface LoginFlow {
  authorizationURL: string
  redirectURI: string
  expiresAt: number
  completion: Promise<OAuthTokenRecord>
  cancel: () => void
}

function openInBrowser(url: string): void {
  if (process.platform === "win32") {
    Bun.spawn(["cmd", "/c", "start", "", url], { stdout: "ignore", stderr: "ignore" })
  } else if (process.platform === "darwin") {
    Bun.spawn(["open", url], { stdout: "ignore", stderr: "ignore" })
  } else {
    Bun.spawn(["xdg-open", url], { stdout: "ignore", stderr: "ignore" })
  }
}

export class McpOAuth {
  constructor(readonly store: McpOAuthStore = new McpOAuthStore()) {}

  async discover(serverURL: string): Promise<{ metadata: OAuthServerMetadata; resource: string; protectedResource?: OAuthProtectedResource }> {
    const url = new URL(serverURL)
    const origin = url.origin
    const path = url.pathname.replace(/\/+$/, "")
    const candidates = [
      `${origin}/.well-known/oauth-protected-resource${path}`,
      `${serverURL.replace(/\/+$/, "")}/.well-known/oauth-protected-resource`,
      `${origin}/.well-known/oauth-protected-resource`,
    ]
    let protectedResource: OAuthProtectedResource | undefined
    for (const candidate of candidates) {
      const json = await getJson<OAuthProtectedResource>(candidate)
      if (json && Array.isArray(json.authorization_servers)) {
        protectedResource = json
        break
      }
    }
    if (!protectedResource?.authorization_servers?.length) {
      protectedResource = { authorization_servers: [origin], resource: serverURL }
    }
    const issuerBase = (protectedResource.authorization_servers?.[0] ?? origin).replace(/\/+$/, "")
    const asCandidates = [
      `${issuerBase}/.well-known/oauth-authorization-server`,
      `${issuerBase}/.well-known/openid-configuration`,
    ]
    let metadata: OAuthServerMetadata | undefined
    for (const candidate of asCandidates) {
      const json = await getJson<OAuthServerMetadata>(candidate)
      if (json?.authorization_endpoint && json?.token_endpoint) {
        metadata = json
        break
      }
    }
    if (!metadata) throw new McpOAuthError(`No se encontró metadata OAuth del servidor (${issuerBase})`)
    return { metadata, resource: protectedResource.resource ?? serverURL, protectedResource }
  }

  async registerClient(metadata: OAuthServerMetadata, redirectURI: string): Promise<{ clientID: string; clientSecret?: string }> {
    if (!metadata.registration_endpoint) {
      throw new McpOAuthError("El servidor no anuncia registro dinámico de clientes; define mcp.servers.<nombre>.oauth.clientID")
    }
    const methods = metadata.token_endpoint_auth_methods_supported
    const authMethod = !methods || methods.includes("none") ? "none" : methods[0]!
    const body = {
      client_name: "L.U.N.E.S.",
      redirect_uris: [redirectURI],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: authMethod,
    }
    const response = await fetch(metadata.registration_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
    const text = await response.text()
    if (!response.ok) throw new McpOAuthError(`Registro dinámico falló: HTTP ${response.status} ${text.slice(0, 200)}`)
    const json = JSON.parse(text) as { client_id?: string; client_secret?: string }
    if (!json.client_id) throw new McpOAuthError("El registro dinámico no devolvió client_id")
    return { clientID: json.client_id, clientSecret: json.client_secret }
  }

  private async bindCallback(
    port: number,
    expectedState: string,
    timeoutMs: number,
    renderPage: (message: string) => string,
  ): Promise<{ server: ReturnType<typeof Bun.serve>; redirectURI: string; code: Promise<string>; cancel: () => void }> {
    let resolveCode: (code: string) => void = () => {}
    let rejectCode: (error: Error) => void = () => {}
    const code = new Promise<string>((resolve, reject) => {
      resolveCode = resolve
      rejectCode = reject
    })
    // Avoid unhandled rejection if the flow is cancelled before anyone awaits.
    code.catch(() => {})
    let origin = ""
    let server: ReturnType<typeof Bun.serve> | undefined
    let lastError: unknown
    for (let candidate = port; candidate < port + 15; candidate++) {
      try {
        server = Bun.serve({
          port: candidate,
          hostname: "127.0.0.1",
          fetch(request) {
            const url = new URL(request.url)
            if (url.pathname !== "/callback") return new Response("L.U.N.E.S. · not found", { status: 404 })
            const error = url.searchParams.get("error")
            const state = url.searchParams.get("state")
            const received = url.searchParams.get("code")
            if (error) {
              rejectCode(new Error(`Autorización rechazada: ${error} ${url.searchParams.get("error_description") ?? ""}`.trim()))
              return new Response(renderPage("La autorización fue rechazada. Puedes cerrar esta pestaña."), { headers: { "Content-Type": "text/html; charset=utf-8" } })
            }
            if (state !== expectedState) {
              rejectCode(new Error("El parámetro state no coincide (posible CSRF)"))
              return new Response(renderPage("Estado inválido. Puedes cerrar esta pestaña."), { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } })
            }
            if (!received) {
              rejectCode(new Error("El callback no trajo código de autorización"))
              return new Response(renderPage("Falta el código de autorización."), { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } })
            }
            resolveCode(received)
            return new Response(renderPage("Autorización completada. Ya puedes cerrar esta pestaña y volver a L.U.N.E.S."), { headers: { "Content-Type": "text/html; charset=utf-8" } })
          },
        })
        origin = `http://127.0.0.1:${server.port}`
        break
      } catch (error) {
        lastError = error
      }
    }
    if (!server) throw new McpOAuthError(`No se pudo abrir el callback local: ${String(lastError)}`)
    const timer = setTimeout(() => rejectCode(new McpOAuthError(`Timeout de autorización tras ${Math.round(timeoutMs / 1000)}s`)), timeoutMs)
    const cleanup = () => {
      clearTimeout(timer)
      // Let the success page reach the browser before closing the listener.
      setTimeout(() => {
        try {
          server!.stop(true)
        } catch {
          // already stopped
        }
      }, 400)
    }
    code.then(cleanup, cleanup)
    return { server, redirectURI: `${origin}/callback`, code, cancel: () => rejectCode(new McpOAuthError("Inicio de sesión cancelado")) }
  }

  /** Start the authorization-code flow; resolves once the local callback URL is listening. */
  async startLogin(serverName: string, serverURL: string, options: StartLoginOptions = {}): Promise<LoginFlow> {
    const { metadata, resource } = await this.discover(serverURL)
    const existing = this.store.get(serverName)
    const state = id("st")
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))))
    const timeoutMs = options.timeoutMs ?? 300_000
    const page = (message: string) =>
      `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>L.U.N.E.S. · MCP</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#120d14;color:#f3e9df;font:16px/1.5 "Segoe UI",system-ui,sans-serif}main{max-width:520px;padding:32px;border:1px solid #3b2b3f;border-radius:16px;background:#19121d;text-align:center}h1{color:#ff9ec4;font-size:20px;margin:0 0 10px;letter-spacing:-0.01em}</style></head><body><main><h1>❀ L.U.N.E.S.</h1><p>${message}</p></main></body></html>`
    const callback = await this.bindCallback(options.port ?? 18765, state, timeoutMs, page)
    const { redirectURI } = callback
    let clientID = options.clientID ?? existing?.clientID
    let clientSecret = options.clientSecret ?? existing?.clientSecret
    if (!clientID) {
      const registered = await this.registerClient(metadata, redirectURI)
      clientID = registered.clientID
      clientSecret = registered.clientSecret
    }
    const scopes = options.scope ?? (metadata.scopes_supported?.includes("offline_access") ? "offline_access" : undefined)
    const authURL = new URL(metadata.authorization_endpoint)
    authURL.searchParams.set("response_type", "code")
    authURL.searchParams.set("client_id", clientID)
    authURL.searchParams.set("redirect_uri", redirectURI)
    authURL.searchParams.set("code_challenge", challenge)
    authURL.searchParams.set("code_challenge_method", "S256")
    authURL.searchParams.set("state", state)
    authURL.searchParams.set("resource", resource)
    if (scopes) authURL.searchParams.set("scope", scopes)

    const authorizationURL = authURL.toString()
    const expiresAt = now() + timeoutMs
    const completion = (async (): Promise<OAuthTokenRecord> => {
      const code = await callback.code
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectURI,
        client_id: clientID,
        code_verifier: verifier,
      })
      if (clientSecret) form.set("client_secret", clientSecret)
      const response = await fetch(metadata.token_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: form.toString(),
        signal: AbortSignal.timeout(30_000),
      })
      const text = await response.text()
      if (!response.ok) throw new McpOAuthError(`Intercambio de token falló: HTTP ${response.status} ${text.slice(0, 200)}`)
      const json = JSON.parse(text) as { access_token?: string; refresh_token?: string; token_type?: string; expires_in?: number; scope?: string }
      if (!json.access_token) throw new McpOAuthError("El servidor no devolvió access_token")
      const record: OAuthTokenRecord = {
        serverName,
        serverURL,
        clientID,
        clientSecret,
        accessToken: json.access_token,
        refreshToken: json.refresh_token,
        tokenType: json.token_type ?? "Bearer",
        scope: json.scope ?? scopes,
        expiresAt: json.expires_in ? now() + json.expires_in * 1000 : undefined,
        resource,
        updatedAt: now(),
      }
      this.store.set(serverName, record)
      return record
    })()
    completion.catch(() => {})
    options.openBrowser?.(authorizationURL)
    return { authorizationURL, redirectURI, expiresAt, completion, cancel: callback.cancel }
  }

  /** Complete flow helper: starts it, opens the browser and waits for the token. */
  async login(serverName: string, serverURL: string, options: StartLoginOptions = {}): Promise<OAuthTokenRecord> {
    const flow = await this.startLogin(serverName, serverURL, { openBrowser: options.openBrowser ?? openInBrowser, ...options })
    return flow.completion
  }

  /** Valid access token, refreshing it when expired or when forceRefresh is true. */
  async accessToken(serverName: string, serverURL: string, forceRefresh = false): Promise<string | undefined> {
    const record = this.store.get(serverName)
    if (!record || record.serverURL !== serverURL) return undefined
    const stillValid = record.expiresAt === undefined || record.expiresAt - 60_000 > now()
    if (stillValid && !forceRefresh) return record.accessToken
    const refreshed = await this.refresh(serverName, serverURL)
    return refreshed?.accessToken
  }

  async refresh(serverName: string, serverURL: string): Promise<OAuthTokenRecord | undefined> {
    const record = this.store.get(serverName)
    if (!record || record.serverURL !== serverURL || !record.refreshToken) return undefined
    const { metadata } = await this.discover(serverURL)
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: record.refreshToken,
      client_id: record.clientID,
    })
    if (record.clientSecret) form.set("client_secret", record.clientSecret)
    try {
      const response = await fetch(metadata.token_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: form.toString(),
        signal: AbortSignal.timeout(30_000),
      })
      if (!response.ok) return undefined
      const json = (await response.json()) as { access_token?: string; refresh_token?: string; token_type?: string; expires_in?: number; scope?: string }
      if (!json.access_token) return undefined
      const updated: OAuthTokenRecord = {
        ...record,
        accessToken: json.access_token,
        refreshToken: json.refresh_token ?? record.refreshToken,
        tokenType: json.token_type ?? record.tokenType,
        scope: json.scope ?? record.scope,
        expiresAt: json.expires_in ? now() + json.expires_in * 1000 : undefined,
        updatedAt: now(),
      }
      this.store.set(serverName, updated)
      return updated
    } catch {
      return undefined
    }
  }

  logout(serverName: string): boolean {
    return this.store.delete(serverName)
  }
}

export { openInBrowser }
