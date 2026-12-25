#!/usr/bin/env bun
/**
 * Prints the persona dictionary metrics. With --live it asks the active
 * provider for the real prompt_tokens of the guide (no key is printed).
 */
import { join } from "node:path"
import {
  DEFAULT_PERSONA_GUIDE,
  PERSONA_TOKEN_TARGET,
  createProvider,
  estimateTokens,
  loadConfig,
  loadPersonaGuide,
  personaGuideStats,
  personaPath,
} from "../packages/core/src/index"

const live = process.argv.includes("--live")
const guide = loadPersonaGuide()
const stats = personaGuideStats(guide)
console.log(`persona: ${personaPath()}`)
console.log(`chars=${stats.chars} estimatedTokens=${estimateTokens(guide)} target=${PERSONA_TOKEN_TARGET}`)
console.log(`builtinChars=${DEFAULT_PERSONA_GUIDE.length} usesFile=${guide !== DEFAULT_PERSONA_GUIDE}`)

if (live) {
  const config = await loadConfig(join(import.meta.dir, ".."))
  const providerConfig = config.providers[config.provider]!
  const provider = createProvider(providerConfig, { retries: 0 })
  const model = config.model
  const measure = async (system: string): Promise<number> => {
    let input = 0
    let error: string | undefined
    for await (const chunk of provider.stream({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: "x" },
      ],
      maxTokens: 8,
      temperature: config.agent.temperature,
    })) {
      if (chunk.type === "usage") input = chunk.usage.input
      if (chunk.type === "error") error = chunk.error
    }
    if (error) throw new Error(error)
    return input
  }
  const baseline = await measure("x")
  const withGuide = await measure(guide)
  console.log(`live provider=${providerConfig.id}/${model} baselineInput=${baseline} withPersonaInput=${withGuide} personaTokens=${withGuide - baseline}`)
  if (Math.abs(withGuide - baseline - PERSONA_TOKEN_TARGET) > PERSONA_TOKEN_TARGET * 0.1) {
    console.log(`AVISO: la guía se aleja más de un 10 % del objetivo de ${PERSONA_TOKEN_TARGET} tokens`)
    process.exitCode = 1
  }
}
