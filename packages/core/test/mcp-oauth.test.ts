import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { McpClient, McpOAuth, McpOAuthStore } from "../src"

let server: ReturnType<typeof Bun.serve>
let base = ""
let tokenCounter = 0
let validAccessTokens = new Set<string>()
let issuedCodes = new Map<string, { challenge: string; redirectURI: string }>()
let refreshCount = 0
const oldAuthFile = process.env.LUNES_MCP_AUTH_FILE

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === "/.well-known/oauth-protected-resource") {
        return Response.json({ resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ["offline_access"] })
      }
      if (url.pathname === "/.well-known/oauth-authorization-server") {
        return Response.json({
          issuer: base,
          authorization_endpoint: `${base}/authorize`,
          token_endpoint: `${base}/token`,
          registration_endpoint: `${base}/register`,
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
          scopes_supported: ["offline_access"],
          grant_types_supported: ["authorization_code", "refresh_token"],
        })
      }
      if (url.pathname === "/register" && request.method === "POST") {
        const body = (await request.json()) as { redirect_uris?: string[]; client_name?: string }
        if (!body.redirect_uris?.length) return new Response("missing redirect_uris", { status: 400 })
        return Response.json({ client_id: "lunes-test-client", redirect_uris: body.redirect_uris })
      }
      if (url.pathname === "/authorize") {
        const clientID = url.searchParams.get("client_id")
        const redirectURI = url.searchParams.get("redirect_uri") ?? ""
        const challenge = url.searchParams.get("code_challenge") ?? ""
        const state = url.searchParams.get("state") ?? ""
        if (clientID !== "lunes-test-client") return new Response("unknown client", { status: 400 })
        if (!url.searchParams.get("resource")) return new Response("missing resource", { status: 400 })
        const code = `code-${++tokenCounter}`
        issuedCodes.set(code, { challenge, redirectURI })
        return Response.redirect(`${redirectURI}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, 302)
      }
      if (url.pathname === "/token" && request.method === "POST") {
        const form = new URLSearchParams(await request.text())
        if (form.get("grant_type") === "authorization_code") {
          const record = issuedCodes.get(form.get("code") ?? "")
          if (!record) return Response.json({ error: "invalid_grant" }, { status: 400 })
          if (form.get("redirect_uri") !== record.redirectURI) return Response.json({ error: "invalid_redirect_uri" }, { status: 400 })
          const verifier = form.get("code_verifier") ?? ""
          const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))
            .toString("base64")
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/g, "")
          if (challenge !== record.challenge) return Response.json({ error: "invalid_pkce" }, { status: 400 })
          const access = `access-${++tokenCounter}`
          validAccessTokens.add(access)
          return Response.json({ access_token: access, refresh_token: `refresh-${tokenCounter}`, token_type: "Bearer", expires_in: 3600, scope: "offline_access" })
        }
        if (form.get("grant_type") === "refresh_token") {
          refreshCount++
          const access = `access-refreshed-${++tokenCounter}`
          validAccessTokens.add(access)
          return Response.json({ access_token: access, refresh_token: `refresh-${tokenCounter}`, token_type: "Bearer", expires_in: 3600 })
        }
        return Response.json({ error: "unsupported_grant_type" }, { status: 400 })
      }
      if (url.pathname === "/mcp" && request.method === "POST") {
        const auth = request.headers.get("authorization") ?? ""
        const token = auth.replace(/^Bearer\s+/i, "")
        if (!validAccessTokens.has(token)) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "WWW-Authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`, "Content-Type": "application/json" },
          })
        }
        const message = (await request.json()) as { id?: number; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }
        if (message.id === undefined) return new Response(null, { status: 202 })
        if (message.method === "initialize") {
          return Response.json({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "oauth-fixture", version: "1.0.0" } } })
        }
        if (message.method === "tools/list") {
          return Response.json({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "ping", description: "Responde pong", inputSchema: { type: "object", properties: { text: { type: "string" } } } }] } })
        }
        if (message.method === "tools/call") {
          return Response.json({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: `pong:${message.params?.arguments?.text ?? ""}` }] } })
        }
        if (message.method === "resources/list") return Response.json({ jsonrpc: "2.0", id: message.id, result: { resources: [] } })
        if (message.method === "prompts/list") return Response.json({ jsonrpc: "2.0", id: message.id, result: { prompts: [] } })
        return Response.json({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "not found" } })
      }
      return new Response("not found", { status: 404 })
    },
  })
  base = `http://127.0.0.1:${server.port}`
})

afterAll(() => {
  server.stop(true)
  if (oldAuthFile === undefined) delete process.env.LUNES_MCP_AUTH_FILE
  else process.env.LUNES_MCP_AUTH_FILE = oldAuthFile
})

describe("MCP OAuth (authorization code + PKCE)", () => {
  test("login completo guarda el token y el cliente MCP se conecta", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lunes-mcp-auth-"))
    const authFile = join(dir, "mcp-auth.json")
    process.env.LUNES_MCP_AUTH_FILE = authFile
    const store = new McpOAuthStore(authFile)
    const oauth = new McpOAuth(store)

    // Simula el navegador: sigue la redirección hasta el callback local.
    let openedURL = ""
    const record = await oauth.login("remoto", `${base}/mcp`, {
      port: 18900,
      timeoutMs: 20_000,
      openBrowser: (url) => {
        openedURL = url
        void fetch(url).then((res) => res.text())
      },
    })
    expect(openedURL).toContain("code_challenge=")
    expect(openedURL).toContain("code_challenge_method=S256")
    expect(openedURL).toContain(`resource=${encodeURIComponent(`${base}/mcp`)}`)
    expect(record.accessToken).toMatch(/^access-/)
    expect(record.refreshToken).toMatch(/^refresh-/)
    expect(record.clientID).toBe("lunes-test-client")
    expect(await Bun.file(authFile).exists()).toBe(true)
    expect(store.get("remoto")?.accessToken).toBe(record.accessToken)

    const client = new McpClient("remoto", { type: "remote", url: `${base}/mcp` }, oauth)
    await client.connect()
    expect(client.status.status).toBe("connected")
    expect(client.status.tools).toEqual(["ping"])
    const tool = client.toToolDefinitions()[0]!
    const result = await tool.execute({ text: "hola" }, {} as never)
    expect(result.output).toBe("pong:hola")
    await client.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })

  test("refresh al expirar el token y logout", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lunes-mcp-auth2-"))
    const authFile = join(dir, "mcp-auth.json")
    process.env.LUNES_MCP_AUTH_FILE = authFile
    const store = new McpOAuthStore(authFile)
    const oauth = new McpOAuth(store)
    const record = await oauth.login("remoto2", `${base}/mcp`, {
      port: 18920,
      timeoutMs: 20_000,
      openBrowser: (url) => {
        void fetch(url).then((res) => res.text())
      },
    })
    // Fuerza caducidad y comprueba que accessToken refresca solo.
    const expired = { ...record, expiresAt: Date.now() - 1000 }
    store.set("remoto2", expired)
    const before = refreshCount
    const fresh = await oauth.accessToken("remoto2", `${base}/mcp`)
    expect(refreshCount).toBe(before + 1)
    expect(fresh).toMatch(/^access-refreshed-/)
    expect(store.get("remoto2")?.accessToken).toBe(fresh)

    // Token revocado → 401 → refresh forzado en la siguiente petición.
    validAccessTokens.clear()
    const client = new McpClient("remoto2", { type: "remote", url: `${base}/mcp` }, oauth)
    await client.connect()
    expect(client.status.status).toBe("connected")
    await client.close()

    expect(oauth.logout("remoto2")).toBe(true)
    expect(store.get("remoto2")).toBeUndefined()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })

  test("sin token, el cliente queda needs-auth", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lunes-mcp-auth3-"))
    const authFile = join(dir, "mcp-auth.json")
    process.env.LUNES_MCP_AUTH_FILE = authFile
    const oauth = new McpOAuth(new McpOAuthStore(authFile))
    const client = new McpClient("nuevo", { type: "remote", url: `${base}/mcp` }, oauth)
    await client.connect()
    expect(client.status.status).toBe("needs-auth")
    client.markNeedsAuth("Sesión cerrada")
    expect(client.status.status).toBe("needs-auth")
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
})
