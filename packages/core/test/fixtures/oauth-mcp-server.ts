#!/usr/bin/env bun
/**
 * OAuth-protected MCP fixture server (streamable HTTP) for integration tests.
 * Implements protected-resource metadata, AS metadata, dynamic client
 * registration, authorization code + PKCE S256, token refresh and one tool.
 * Prints its base URL on stdout.
 */
let tokenCounter = 0
const accessTokens = new Set<string>()
const refreshTokens = new Set<string>()
const codes = new Map<string, { challenge: string; redirectURI: string }>()
let base = ""

// Watchdog: si el proceso padre desaparece, el fixture se cierra solo.
const parentPid = process.ppid
if (parentPid > 0) {
  setInterval(() => {
    try {
      process.kill(parentPid, 0)
    } catch {
      process.exit(0)
    }
  }, 2000)
}
const trace = (line: string) => {
  if (process.env.OAUTH_FIXTURE_LOG) require("node:fs").appendFileSync(process.env.OAUTH_FIXTURE_LOG, `${line}\n`)
}

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const url = new URL(request.url)

    if (url.pathname === "/.well-known/oauth-protected-resource") {
      return Response.json({ resource: `${base}/mcp`, authorization_servers: [base] })
    }
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      return Response.json({
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        registration_endpoint: `${base}/register`,
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        grant_types_supported: ["authorization_code", "refresh_token"],
      })
    }
    if (url.pathname === "/register" && request.method === "POST") {
      const body = (await request.json()) as { redirect_uris?: string[] }
      if (!body.redirect_uris?.length) return new Response("missing redirect_uris", { status: 400 })
      return Response.json({ client_id: "lunes-cli-client", redirect_uris: body.redirect_uris })
    }
    if (url.pathname === "/authorize") {
      if (url.searchParams.get("client_id") !== "lunes-cli-client") return new Response("unknown client", { status: 400 })
      if (!url.searchParams.get("resource")) return new Response("missing resource", { status: 400 })
      const code = `code-${++tokenCounter}`
      codes.set(code, {
        challenge: url.searchParams.get("code_challenge") ?? "",
        redirectURI: url.searchParams.get("redirect_uri") ?? "",
      })
      const redirect = new URL(url.searchParams.get("redirect_uri")!)
      redirect.searchParams.set("code", code)
      redirect.searchParams.set("state", url.searchParams.get("state") ?? "")
      return Response.redirect(redirect.toString(), 302)
    }
    if (url.pathname === "/token" && request.method === "POST") {
      const form = new URLSearchParams(await request.text())
      if (form.get("grant_type") === "authorization_code") {
        const record = codes.get(form.get("code") ?? "")
        if (!record) return Response.json({ error: "invalid_grant" }, { status: 400 })
        if (form.get("redirect_uri") !== record.redirectURI) return Response.json({ error: "invalid_redirect_uri" }, { status: 400 })
        const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(form.get("code_verifier") ?? "")))
          .toString("base64")
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/g, "")
        if (challenge !== record.challenge) return Response.json({ error: "invalid_pkce" }, { status: 400 })
        codes.delete(form.get("code")!)
        const access = `access-${++tokenCounter}`
        const refresh = `refresh-${tokenCounter}`
        accessTokens.add(access)
        refreshTokens.add(refresh)
        return Response.json({ access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: 3600 })
      }
      if (form.get("grant_type") === "refresh_token") {
        const refresh = form.get("refresh_token") ?? ""
        if (!refreshTokens.has(refresh)) return Response.json({ error: "invalid_grant" }, { status: 400 })
        const access = `access-${++tokenCounter}`
        accessTokens.add(access)
        return Response.json({ access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: 3600 })
      }
      return Response.json({ error: "unsupported_grant_type" }, { status: 400 })
    }
    if (url.pathname === "/mcp" && request.method === "POST") {
      const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "")
      trace(`/mcp token=${token || "(none)"} valid=${accessTokens.has(token)} known=[${[...accessTokens].join(",")}]`)
      if (!accessTokens.has(token)) {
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
console.log(base)
