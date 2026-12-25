#!/usr/bin/env bun
/**
 * Live verification of context size and prompt caching:
 *   - builds the real app with the real config + MCP servers,
 *   - prints how many tool schemas are sent vs. deferred,
 *   - sends the same tiny prompt twice to the active provider and prints
 *     input / cached tokens reported by the API (2nd request should be cached).
 *
 * Does NOT print API keys. Makes two small real API requests.
 */
import { join } from "node:path"
import { LunesApp } from "../packages/app/src/index"
import { buildSystemPrompt, skillsPromptIndex, type TokenUsage } from "../packages/core/src/index"

const root = join(import.meta.dir, "..")
const app = await LunesApp.create({ directory: root, startMcp: true, startKanban: false })
try {
  const registered = app.tools.list().length
  const selection = app.runtime.selectProviderTools(undefined, "probe-session")
  const toolsChars = JSON.stringify(selection.tools).length
  const allChars = JSON.stringify(app.tools.toProviderTools()).length
  const skills = skillsPromptIndex(app.skills.list())
  const system = await buildSystemPrompt({
    directory: root,
    skills,
    deferredTools: selection.deferred,
    providerID: app.provider.id,
    modelID: app.model.id,
  })
  console.log(`proveedor: ${app.provider.id}/${app.model.id}`)
  console.log(`tools registradas: ${registered}`)
  console.log(`tools enviadas al modelo: ${selection.tools.length} (${toolsChars} chars) vs ${registered} completas (${allChars} chars)`)
  console.log(`tools diferidas (catálogo en prompt): ${selection.deferred.length}`)
  console.log(`system prompt: ${system.length} chars · skills indexadas: ${skills.length}`)
  console.log(`estimado por petición: ~${Math.ceil((system.length + toolsChars) / 4)} tokens (texto+esquemas)`)

  const usages: Array<TokenUsage & { ms: number }> = []
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now()
    let usage: TokenUsage = { input: 0, output: 0 }
    let error: string | undefined
    for await (const chunk of app.provider.stream({
      model: app.model.id,
      messages: [
        { role: "system", content: system },
        { role: "user", content: "ok?" },
      ],
      tools: selection.tools,
      temperature: app.config.agent.temperature,
      maxTokens: 64,
    })) {
      if (chunk.type === "usage") usage = chunk.usage
      if (chunk.type === "error") error = chunk.error
    }
    if (error) {
      console.log(`petición ${attempt}: ERROR ${error}`)
      process.exitCode = 1
      break
    }
    const ms = Date.now() - started
    usages.push({ ...usage, ms })
    const pct = usage.input > 0 ? ((usage.cacheRead ?? 0) / usage.input) * 100 : 0
    console.log(
      `petición ${attempt}: input=${usage.input} output=${usage.output} cacheRead=${usage.cacheRead ?? 0} (${pct.toFixed(1)}% caché) ${ms}ms`,
    )
  }
  if (usages.length === 2) {
    const second = usages[1]!
    console.log(`5 preguntas «ok?» estimadas ahora: ~${(second.input * 5).toLocaleString()} tokens de entrada (antes: ~390.218)`)
    if ((second.cacheRead ?? 0) <= 0) {
      console.log("AVISO: la segunda petición no reportó tokens cacheados")
      process.exitCode = 1
    }
  }
} finally {
  await app.close()
}
