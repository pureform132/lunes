#!/usr/bin/env bun
/** Full OAuth metadata probe for the remote MCP servers. */
const servers: Record<string, string> = {
  elevenlabs: "https://api.elevenlabs.io/v1/mcp",
  composio: "https://connect.composio.dev/mcp",
  netlify: "https://netlify-mcp.netlify.app/mcp",
  tripo: "https://msapi.tripo3d.ai/mcp",
}
async function getJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(12_000) })
    const text = await res.text()
    try {
      return { status: res.status, json: JSON.parse(text) }
    } catch {
      return { status: res.status, text: text.replace(/\s+/g, " ").slice(0, 160) }
    }
  } catch (error) {
    return { error: String(error) }
  }
}
for (const [name, url] of Object.entries(servers)) {
  const origin = new URL(url).origin
  console.log(`\n=== ${name} ===`)
  for (const candidate of [`${url}/.well-known/oauth-protected-resource`, `${origin}/.well-known/oauth-protected-resource`, `${origin}/.well-known/oauth-protected-resource/mcp`]) {
    const result = (await getJson(candidate)) as { status?: number; json?: { resource?: string; authorization_servers?: string[] } }
    if (result.json?.authorization_servers) console.log("PRM", candidate, JSON.stringify(result.json))
  }
  for (const candidate of [`${origin}/.well-known/oauth-authorization-server`]) {
    const result = (await getJson(candidate)) as { status?: number; json?: Record<string, unknown> }
    if (result.json && (result.json as any).authorization_endpoint) console.log("AS ", candidate, JSON.stringify(result.json))
  }
}
