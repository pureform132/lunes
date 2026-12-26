/**
 * Personality dictionary ("diccionario guía") for L.U.N.E.S.
 * The full user-authored dictionary (identidad/SOUL + núcleo + emociones +
 * conversación + humor + vínculo) lives in `persona-guide.md` and is injected
 * as a stable `<persona-guide>` block of the system prompt, separate from the
 * tools guide. Users can override it with ~/.lunes/persona.md. The original
 * text's botUSE delegation section was adapted to L.U.N.E.S.' real mechanisms
 * (/swarm and the task tool) so the guide never names tools that do not exist.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { lunesHome } from "./config"
import { estimateTokens } from "./util"
import { PERSONA_GUIDE_BUNDLED } from "./persona-guide"

/** Nominal size of the bundled dictionary (~35k tokens; stable cached prefix). */
export const PERSONA_TOKEN_TARGET = 35_000

export const DEFAULT_PERSONA_GUIDE = PERSONA_GUIDE_BUNDLED.trim()

export function personaPath(): string {
  return join(lunesHome(), "persona.md")
}

/** Loads the persona guide from ~/.lunes/persona.md when present, else the built-in one. */
export function loadPersonaGuide(): string {
  const path = personaPath()
  try {
    if (existsSync(path)) {
      const content = readFileSync(path, "utf8").trim()
      if (content) return content
    }
  } catch {
    // Un persona.md ilegible no rompe el arranque: uso el diccionario integrado.
  }
  return DEFAULT_PERSONA_GUIDE
}

export function personaGuideStats(text: string = loadPersonaGuide()): { chars: number; estimatedTokens: number; target: number } {
  return { chars: text.length, estimatedTokens: estimateTokens(text), target: PERSONA_TOKEN_TARGET }
}
