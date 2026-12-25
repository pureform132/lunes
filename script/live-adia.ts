#!/usr/bin/env bun
/**
 * Live adia integration check against a running AIDA backend.
 * Start it first:  $env:AIDA_DASHBOARD_SESSION_TOKEN='...'; aida serve --skip-build --port 9119
 */
import { AIDA_OPERATIONS, AidaRestClient } from "../packages/adia/src"

const baseURL = process.env.LUNES_ADIA_BASE_URL ?? "http://127.0.0.1:9119"
const token = process.env.AIDA_DASHBOARD_SESSION_TOKEN
const client = new AidaRestClient({ baseURL, token, timeoutMs: 20_000, retries: 0 })

const targets = ["status", "sessions.list", "memory.get", "skills.list", "models.info", "tools.toolsets", "health", "cron.jobs", "analytics.usage"]
const results: Record<string, unknown> = {}

for (const id of targets) {
  const operation = AIDA_OPERATIONS.find((entry) => entry.id === id)!
  try {
    const value = await client.invoke(operation, {})
    results[id] = summarize(value)
  } catch (error) {
    results[id] = `ERROR: ${error instanceof Error ? error.message : String(error)}`
  }
}

// Generic escape hatch over any other route.
try {
  results["raw.get /api/status"] = summarize(await client.invoke(AIDA_OPERATIONS.find((entry) => entry.id === "raw.get")!, { path: "/api/status" }))
} catch (error) {
  results["raw.get /api/status"] = `ERROR: ${String(error)}`
}

console.log(JSON.stringify(results, null, 2))

function summarize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === "string") return value.length > 160 ? value.slice(0, 160) + "…" : value
  if (typeof value !== "object") return value
  if (Array.isArray(value)) return { __array: value.length, first: value.length ? summarize(value[0], depth + 1) : null }
  if (depth >= 2) return { __objectKeys: Object.keys(value as object).slice(0, 15) }
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, 15)) out[key] = summarize(entry, depth + 1)
  return out
}
