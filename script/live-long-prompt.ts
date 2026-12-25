#!/usr/bin/env bun
/**
 * Long-prompt instruction-following check with the real NVIDIA model:
 * a numbered multi-task prompt where every point is verified independently.
 */
import { existsSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AgentRuntime,
  OpenAICompatibleProvider,
  PermissionManager,
  SessionStore,
  ToolRegistry,
  builtinTools,
  openDatabase,
} from "../packages/core/src"

const dir = mkdtempSync(join(tmpdir(), "lunes-long-prompt-"))
const provider = new OpenAICompatibleProvider({
  id: "nvidia",
  name: "NVIDIA",
  kind: "openai-compatible",
  baseURL: "https://integrate.api.nvidia.com/v1",
  apiKeyEnv: "NVIDIA_API_KEY",
  models: { "qwen/qwen4-35b-a3b": { name: "Qwen 4 35B A3B", supportsTools: true } },
})
const MODEL = "qwen/qwen4-35b-a3b"
const db = openDatabase({ path: ":memory:" })
const store = new SessionStore(db)
const session = store.create({ title: "Prompt largo", providerID: "nvidia", modelID: MODEL, directory: dir })
const model = (await provider.models()).find((entry) => entry.id === MODEL)!

const prompt = `Ejecuta exactamente estas tres tareas numeradas, en orden, sin omitir ninguna:
1. Crea el archivo uno.md con el contenido exacto "# Uno" seguido de una línea en blanco y "primera sección".
2. Crea el archivo dos.md con el contenido exacto "# Dos" seguido de una línea en blanco y "segunda sección".
3. Crea el archivo tres.md con el contenido exacto "# Tres" seguido de una línea en blanco y "tercera sección".
Al terminar, responde con una lista numerada 1., 2., 3. indicando el nombre de cada archivo creado. Usa la herramienta write, no bash.`

const toolCalls: string[] = []
const runtime = new AgentRuntime({
  db,
  store,
  provider,
  model,
  config: { agent: { maxSteps: 8, temperature: 0, compactionThreshold: 0.99, retries: 1 } } as any,
  tools: new ToolRegistry().register(...builtinTools()),
  permissions: new PermissionManager({ write: "allow", read: "allow" }),
  onEvent: (event) => {
    if (event.type === "tool.start") {
      toolCalls.push(event.tool)
      console.log(`tool.start: ${event.tool} ${JSON.stringify(event.input).slice(0, 120)}`)
    }
    if (event.type === "tool.end") console.log(`tool.end: ${event.tool} ${event.isError ? "ERROR" : "ok"}`)
    if (event.type === "step.finish") console.log(`step.finish: ${event.reason}`)
  },
})

const started = Date.now()
const result = await runtime.run({ sessionID: session.id, prompt })
console.log(`\nfinal (${((Date.now() - started) / 1000).toFixed(1)}s, ${result.steps} pasos):\n${result.text}`)
console.log(`tokens: ${JSON.stringify(result.usage)}`)

const expected = new Map([
  ["uno.md", "# Uno\n\nprimera sección"],
  ["dos.md", "# Dos\n\nsegunda sección"],
  ["tres.md", "# Tres\n\ntercera sección"],
])
let failures = 0
console.log("\n===== VERIFICACIÓN PUNTO POR PUNTO =====")
for (const [file, content] of expected) {
  const path = join(dir, file)
  const exists = existsSync(path)
  const actual = exists ? (await Bun.file(path).text()).trim() : ""
  const ok = exists && actual === content
  if (!ok) failures++
  console.log(`${ok ? "PASS" : "FAIL"} ${file} existe=${exists} contenido=${JSON.stringify(actual)}`)
}
for (const marker of ["1.", "2.", "3.", "uno.md", "dos.md", "tres.md"]) {
  const ok = result.text.includes(marker)
  if (!ok) failures++
  console.log(`${ok ? "PASS" : "FAIL"} respuesta contiene ${JSON.stringify(marker)}`)
}
console.log(`\ntool calls: ${toolCalls.join(", ") || "ninguna"}`)
console.log(`resultado: ${failures === 0 ? "TODO OK" : `${failures} fallo(s)`}`)
db.close()
if (failures > 0) process.exit(1)
