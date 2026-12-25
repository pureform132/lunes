#!/usr/bin/env bun
/**
 * Live NVIDIA check (requires NVIDIA_API_KEY): real streaming text and a full
 * agent turn with tool calling. Run: bun run script/live-nvidia.ts
 */
import { join } from "node:path"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import {
  AgentRuntime,
  OpenAICompatibleProvider,
  PermissionManager,
  SessionStore,
  ToolRegistry,
  builtinTools,
  openDatabase,
} from "../packages/core/src"

const provider = new OpenAICompatibleProvider({
  id: "nvidia",
  name: "NVIDIA",
  kind: "openai-compatible",
  baseURL: "https://integrate.api.nvidia.com/v1",
  apiKeyEnv: "NVIDIA_API_KEY",
  models: { "qwen/qwen4-35b-a3b": { name: "Qwen 4 35B A3B", supportsTools: true, supportsReasoning: true } },
})
const MODEL = "qwen/qwen4-35b-a3b"

console.log("== 1. streaming de texto ==")
let text = ""
let chunks = 0
let reasoning = 0
const started = Date.now()
for await (const chunk of provider.stream({
  model: MODEL,
  messages: [{ role: "user", content: "Responde exactamente: LUNES-OK" }],
  maxTokens: 32,
  temperature: 0,
})) {
  if (chunk.type === "text") {
    text += chunk.text
    chunks++
  }
  if (chunk.type === "reasoning") reasoning++
  if (chunk.type === "error") console.log("ERROR:", chunk.error)
  if (chunk.type === "usage") console.log("usage:", JSON.stringify(chunk.usage))
}
console.log(JSON.stringify({ text, textChunks: chunks, reasoningChunks: reasoning, ms: Date.now() - started }))

console.log("\n== 2. turno completo del agente con tool calling ==")
const dir = mkdtempSync(join(tmpdir(), "lunes-live-"))
const db = openDatabase({ path: ":memory:" })
const store = new SessionStore(db)
const session = store.create({ title: "Live NVIDIA", providerID: "nvidia", modelID: MODEL, directory: dir })
const model = (await provider.models()).find((entry) => entry.id === MODEL)!
const runtime = new AgentRuntime({
  db,
  store,
  provider,
  model,
  config: {
    agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 1 },
  } as any,
  tools: new ToolRegistry().register(...builtinTools()),
  permissions: new PermissionManager({ write: "allow", read: "allow", bash: "allow" }),
  onEvent: (event) => {
    if (event.type === "tool.start") console.log("tool.start:", event.tool, JSON.stringify(event.input).slice(0, 160))
    if (event.type === "tool.end") console.log("tool.end:", event.tool, event.isError ? "ERROR" : "ok")
    if (event.type === "step.finish") console.log("step.finish:", event.reason, JSON.stringify(event.usage))
  },
})
const result = await runtime.run({
  sessionID: session.id,
  prompt: `Crea el archivo notas.txt dentro de ${dir} con el contenido exacto "hola desde qwen" usando la herramienta write. Después responde con una frase corta confirmando.`,
})
console.log("resultado:", JSON.stringify({ text: result.text, steps: result.steps, usage: result.usage, error: result.error }))
const file = Bun.file(join(dir, "notas.txt"))
console.log("notas.txt existe:", await file.exists(), "contenido:", (await file.exists()) ? JSON.stringify(await file.text()) : "-")
db.close()
