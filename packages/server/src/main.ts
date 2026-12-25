#!/usr/bin/env bun
/** `lunes serve`: start the L.U.N.E.S. HTTP API for the desktop app. */
import { LunesApp } from "@lunes/app"
import { events, loadConfig } from "@lunes/core"
import { ApprovalBroker, QuestionBroker } from "./state"
import { createLunesServer } from "./server"

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const directory = argValue("--directory") ?? process.cwd()
const config = await loadConfig(directory)
const port = argValue("--port") ? Number(argValue("--port")) : config.server.port
const hostname = argValue("--hostname") ?? config.server.hostname
const approvals = new ApprovalBroker(events)
const questions = new QuestionBroker(events)

const app = await LunesApp.create({
  directory,
  config,
  bus: events,
  asker: approvals.ask,
  askQuestion: questions.ask,
  startKanban: config.kanban.enabled,
})
const instance = createLunesServer(app, { port, hostname, approvals, questions })
console.log(`L.U.N.E.S. API escuchando en ${instance.url}`)
console.log(`OpenAPI: ${instance.url}/openapi.json · Eventos SSE: ${instance.url}/api/events`)
if (config.server.password) console.log("Auth: X-Lunes-Token requerido")
if (config.automations?.enabled !== false) app.startAutomations(config.automations?.tickMs)
// MCP servers connect in the background so the API is reachable immediately.
void app.connectMcp().catch((error) => console.error("MCP:", error instanceof Error ? error.message : error))
// Re-queue inbox items left running by a previous crashed process.
void app.recoverInbox().then((result) => {
  if (result.recovered.length || result.failed.length) {
    console.log(`Recuperación: ${result.recovered.length} prompt(s) re-encolados, ${result.failed.length} fallidos`)
  }
}).catch((error) => console.error("Recuperación:", error instanceof Error ? error.message : error))

const shutdown = async () => {
  instance.stop()
  await app.close()
  process.exit(0)
}
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
