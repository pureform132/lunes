#!/usr/bin/env bun
/**
 * Prints every configured provider with its key source (never the key), the
 * full model catalog (configured + remote /models) and, with --live, a tiny
 * real completion against each provider to prove the credentials work.
 */
import { join } from "node:path"
import { LunesApp } from "../packages/app/src/index"
import { apiKeyStatus, createProvider, loadConfig } from "../packages/core/src/index"

const root = join(import.meta.dir, "..")
const live = process.argv.includes("--live")
const config = await loadConfig(root)
const app = await LunesApp.create({ directory: root, config, startMcp: false, startKanban: false })
try {
  await app.refreshCatalog(true)
  console.log(`proveedor activo: ${config.provider} · modelo activo: ${config.model}`)
  for (const providerConfig of Object.values(config.providers)) {
    const status = apiKeyStatus(providerConfig)
    const configured = Object.keys(providerConfig.models ?? {})
    const catalog = app.catalogModels(providerConfig.id)
    const source = status.source === "file" ? "secrets.json" : status.source === "env" ? `env ${status.envVar}` : "sin clave"
    console.log("")
    console.log(`proveedor: ${providerConfig.id} · ${providerConfig.name} · clave=${source} · configurados=${configured.length} · catálogo=${catalog.length}`)
    console.log(`  modelos (${catalog.length}): ${catalog.map((model) => model.id).join(", ")}`)
    if (!live) continue
    if (!status.configured) {
      console.log("  vivo: OMITIDO (sin clave)")
      continue
    }
    const provider = createProvider(providerConfig, { retries: 0 })
    const chosen = configured[0] ?? catalog[0]?.id
    if (!chosen) {
      console.log("  vivo: OMITIDO (sin modelos)")
      continue
    }
    const started = Date.now()
    let text = ""
    let usage: { input?: number; output?: number; cacheRead?: number } | undefined
    let error: string | undefined
    for await (const chunk of provider.stream({
      model: chosen,
      messages: [{ role: "user", content: "Responde solo con la palabra OK" }],
      maxTokens: 32,
      temperature: 0,
    })) {
      if (chunk.type === "text") text += chunk.text
      if (chunk.type === "usage") usage = chunk.usage
      if (chunk.type === "error") error = chunk.error
    }
    if (error) {
      console.log(`  vivo: ERROR ${error.slice(0, 160)}`)
      process.exitCode = 1
    } else {
      console.log(`  vivo: OK en ${Date.now() - started}ms · modelo=${chosen} · input=${usage?.input ?? 0} output=${usage?.output ?? 0} cacheRead=${usage?.cacheRead ?? 0} · texto=${JSON.stringify(text.trim().slice(0, 20))}`)
    }
  }
} finally {
  await app.close()
}
