/** Small dependency-free helpers shared by every L.U.N.E.S. package. */

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz"

/** Monotonic-ish, sortable id: `<prefix>_<base36 time><random>`. */
export function id(prefix: string): string {
  const time = Date.now().toString(36)
  let random = ""
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  for (const byte of bytes) random += ALPHABET[byte % ALPHABET.length]
  return `${prefix}_${time}${random}`
}

export function now(): number {
  return Date.now()
}

export function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "session"
}

/** Rough token estimate: ~4 chars per token for English/Spanish prose. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const head = text.slice(0, Math.floor(max * 0.7))
  const tail = text.slice(-Math.floor(max * 0.2))
  return `${head}\n... [${text.length - head.length - tail.length} caracteres omitidos] ...\n${tail}`
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error("aborted"))
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new Error("aborted"))
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Deep merge where `override` wins; arrays are replaced, not merged. */
export function deepMerge<T>(base: T, override: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return (override === undefined ? base : override) as T
  }
  const result: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(override)) {
    result[key] = key in result ? deepMerge(result[key], value) : value
  }
  return result as T
}

/** Strip // and /* *\/ comments plus trailing commas so JSONC configs parse. */
export function stripJsonComments(input: string): string {
  let out = ""
  let inString = false
  let escaped = false
  for (let i = 0; i < input.length; i++) {
    const char = input[i]!
    const next = input[i + 1]
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      continue
    }
    if (char === "/" && next === "/") {
      while (i < input.length && input[i] !== "\n") i++
      out += "\n"
      continue
    }
    if (char === "/" && next === "*") {
      i += 2
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i++
      i++
      continue
    }
    out += char
  }
  return out.replace(/,\s*([}\]])/g, "$1")
}

/** Convert a glob (supports *, **, ?) into an anchored RegExp. */
export function globToRegExp(glob: string): RegExp {
  let source = ""
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i]!
    if (char === "*") {
      if (glob[i + 1] === "*") {
        source += ".*"
        i++
        if (glob[i + 1] === "/") i++
      } else {
        source += "[^/]*"
      }
      continue
    }
    if (char === "?") {
      source += "[^/]"
      continue
    }
    source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`^${source}$`, "i")
}

/** Match a bash command against a permission pattern: glob, or `prefix *`. */
export function matchCommandPattern(pattern: string, command: string): boolean {
  const normalized = command.trim().replace(/\s+/g, " ")
  const lower = normalized.toLowerCase()
  const lowerPattern = pattern.toLowerCase()
  // Prefijo simple ("git push*", "rm -rf *"): insensible a mayúsculas (Windows).
  if (lowerPattern.endsWith("*") && !lowerPattern.slice(0, -1).includes("*")) {
    const prefix = lowerPattern.slice(0, -1)
    return lower.startsWith(prefix) || lower.startsWith(prefix.trimEnd())
  }
  // Glob completo de comandos: "*" casa con cualquier cosa, incluidos espacios y "/".
  let source = ""
  for (const char of lowerPattern) {
    if (char === "*") source += ".*"
    else if (char === "?") source += "."
    else source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`^${source}$`).test(lower)
}

/**
 * Decompose a shell command into the individual commands it may run:
 * separators (&&, ||, ;, |, &, newlines), command substitutions ($(…),
 * backticks) and common wrappers (`cmd /c`, `powershell -Command`, `bash -c`).
 * The full command is always the first element.
 */
export function splitShellSegments(command: string): string[] {
  const segments: string[] = []
  const seen = new Set<string>()
  const add = (value: string): void => {
    const cleaned = value
      .trim()
      .replace(/^[({]\s*/, "")
      .replace(/\s*[)}]$/, "")
      .trim()
    if (!cleaned || seen.has(cleaned)) return
    seen.add(cleaned)
    segments.push(cleaned)
  }
  const addWithParts = (value: string): void => {
    add(value)
    for (const part of value.split(/&&|\|\||;|\||&|\r?\n/)) add(part)
  }
  addWithParts(command)
  for (const match of command.matchAll(/\$\(([^()]+)\)|`([^`]+)`/g)) {
    addWithParts(match[1] ?? match[2] ?? "")
  }
  const snapshots = [...segments]
  for (const segment of snapshots) {
    const unwrappers: Array<RegExp> = [
      /^cmd(?:\.exe)?\s+\/[ck]\s+([\s\S]+)$/i,
      /^(?:powershell(?:\.exe)?|pwsh(?:\.exe)?)\s+(?:-[a-z]+\s+)*-command\s+([\s\S]+)$/i,
      /^(?:powershell(?:\.exe)?|pwsh(?:\.exe)?)\s+(?:-[a-z]+\s+)*-c\s+([\s\S]+)$/i,
      /^(?:bash|sh|zsh)\s+-c\s+([\s\S]+)$/i,
    ]
    for (const regex of unwrappers) {
      const inner = regex.exec(segment)?.[1]
      if (!inner) continue
      const cleaned = inner.trim().replace(/^["']|["']$/g, "")
      addWithParts(cleaned)
    }
  }
  return segments
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.round((ms % 60_000) / 1000)
  return `${minutes}m ${seconds}s`
}

export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"]
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`
}

export async function readJsonFile<T>(path: string): Promise<T | undefined> {
  try {
    const file = Bun.file(path)
    if (!(await file.exists())) return undefined
    return (await file.json()) as T
  } catch {
    return undefined
  }
}

export async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await Bun.write(path, JSON.stringify(value, null, 2) + "\n")
}

/** Content hash (djb2) used for memory dedup and skill version ids. */
export function contentHash(text: string): string {
  let hash = 5381
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0
  return hash.toString(36)
}

export function unique<T>(items: T[]): T[] {
  return [...new Set(items)]
}

const SKILL_STOPWORDS = new Set(
  "para como cuando donde entre sobre desde hasta tambien porque quiero puede hacer esto esto esa este ese unos unas del los las por con que the and for with this that from into file files code".split(/\s+/),
)

/** Lowercase, accent-insensitive tokens for skill clustering. */
export function tokenizeForSkills(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9_]+/)
    .filter((token) => token.length > 2 && !SKILL_STOPWORDS.has(token))
}
