#!/usr/bin/env bun
/**
 * Live kanban demo: real 70 s dispatcher interval, real NVIDIA model, real
 * agent execution. Creates a card in "ready", waits for the dispatcher cycle,
 * and prints the full evidence trail until the card reaches Done.
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { LunesApp } from "../packages/app/src"
import { allowAsker, loadConfig } from "../packages/core/src"

const home = mkdtempSync(join(tmpdir(), "lunes-live-kanban-home-"))
const workdir = mkdtempSync(join(tmpdir(), "lunes-live-kanban-work-"))
process.env.LUNES_HOME = home
process.env.LUNES_DATABASE = join(home, "lunes.db")

const config = await loadConfig(workdir)
config.kanban.enabled = true
// Default is 70_000 ms; an env override exists only to shorten CI runs.
config.kanban.intervalMs = Number(process.env.LUNES_KANBAN_INTERVAL_MS ?? 70_000)
config.kanban.concurrency = 1
config.kanban.maxAttempts = 1
config.permissions.write = "allow"
config.permissions.read = "allow"
config.permissions.bash = "allow"

const app = await LunesApp.create({ directory: workdir, config, asker: allowAsker, startMcp: false })
const startedAt = Date.now()
const stamp = () => `+${((Date.now() - startedAt) / 1000).toFixed(1)}s`
console.log(`${stamp()} home=${home}`)
console.log(`${stamp()} workdir=${workdir}`)
console.log(`${stamp()} modelo=${app.provider.id}/${app.model.id} intervalo=${config.kanban.intervalMs}ms`)

const unsubscribe = app.bus.onAny((event) => {
  if (!event.type.startsWith("kanban.")) return
  console.log(`${stamp()} EVENT ${event.type} ${JSON.stringify(event.properties).slice(0, 220)}`)
})

const card = app.kanban.createCard({
  title: "Demo live dispatcher",
  description: "Prueba end-to-end del dispatcher con NVIDIA Qwen 4 35B A3B.",
  status: "ready",
  priority: 10,
  maxAttempts: 1,
  prompt:
    `Usa la herramienta write para crear el archivo ${join(workdir, "kanban-demo.txt")} con el contenido exacto "tarea completada por LUNES". ` +
    `Después responde con una sola frase confirmando que el archivo existe. No uses otras herramientas.`,
})
console.log(`${stamp()} tarjeta creada ${card.id} status=${card.status}`)

const dispatcher = app.startKanban()
const deadline = Date.now() + 12 * 60_000
let current = card
let lastStatus = ""
while (Date.now() < deadline) {
  current = app.kanban.getCard(card.id)!
  if (current.status !== lastStatus) {
    console.log(`${stamp()} STATUS ${lastStatus || "-"} → ${current.status} (intentos ${current.attempts}, session ${current.sessionID ?? "-"})`)
    lastStatus = current.status
  }
  if (current.status === "done" || current.status === "blocked") break
  await new Promise((resolve) => setTimeout(resolve, 2000))
}

unsubscribe()
app.stopKanban()
const events = app.kanban.events(card.id)
const sessionMessages = current.sessionID ? app.store.messages(current.sessionID) : []
const file = Bun.file(join(workdir, "kanban-demo.txt"))

console.log("\n===== EVIDENCIA =====")
console.log(`estado final: ${current.status} · intentos: ${current.attempts} · sesión: ${current.sessionID ?? "-"}`)
console.log(`duración total: ${((Date.now() - startedAt) / 1000).toFixed(1)}s`)
console.log(`eventos (${events.length}):`)
for (const event of events.reverse()) console.log(`  ${new Date(event.createdAt).toISOString()} ${event.type} ${event.from ?? ""}→${event.to ?? ""} ${JSON.stringify(event.data).slice(0, 200)}`)
console.log(`mensajes de la sesión: ${sessionMessages.length}`)
for (const message of sessionMessages) {
  for (const part of message.parts) {
    if (part.type === "text") console.log(`  [${message.role}] ${part.text.slice(0, 300)}`)
    if (part.type === "tool_call") console.log(`  [tool_call] ${part.name} ${JSON.stringify(part.arguments).slice(0, 200)}`)
    if (part.type === "tool_result") console.log(`  [tool_result] ${part.name} error=${part.isError ?? false} ${part.output.slice(0, 200)}`)
  }
}
console.log(`archivo kanban-demo.txt existe: ${await file.exists()}`)
if (await file.exists()) console.log(`contenido: ${JSON.stringify(await file.text())}`)
console.log(`tokens sesión: ${JSON.stringify(app.store.get(current.sessionID!)?.tokens ?? {})}`)

await app.close()
if (current.status !== "done") process.exit(1)
