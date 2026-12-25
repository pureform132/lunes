/**
 * Rich text for the chat transcript: inline markdown (bold, italic, inline
 * code, links), automatic link / file-path highlighting, fenced code blocks
 * and wrapping that preserves styles per glyph.
 */
import type { Palette } from "./theme"
import { charWidth, clipByWidth, stringWidth } from "./width"

export interface SpanStyle {
  fg?: string
  bg?: string
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  inverse?: boolean
  link?: string
}

export interface Span extends SpanStyle {
  text: string
  /** Clicking this run of glyphs triggers the callback (chips, buttons in a line). */
  onClick?: () => void
}

export interface HitRegion {
  x: number
  y: number
  w: number
  h: number
  onClick?: () => void
  label?: string
}

export interface Line {
  text: string
  spans?: Span[]
  fg?: string
  bg?: string
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  inverse?: boolean
  marker?: string
  markerFg?: string
  markerBg?: string
  /** Clicking anywhere on the row triggers this. */
  onClick?: () => void
}

export function spansText(spans: Span[]): string {
  return spans.map((span) => span.text).join("")
}

export function spansWidth(spans: Span[]): number {
  let total = 0
  for (const span of spans) total += stringWidth(span.text)
  return total
}

const EXTENSIONS =
  "ts|tsx|js|jsx|mjs|cjs|json|jsonc|md|txt|py|rs|go|java|kt|kts|swift|c|cc|cpp|h|hpp|cs|css|scss|html|vue|svelte|yml|yaml|toml|xml|sql|sh|bash|ps1|bat|cmd|exe|dll|lock|env|log|csv|pdf|png|jpg|jpeg|gif|svg|webp|mp3|mp4|zip|tar|gz|db|sqlite|mdx|ipynb|vue"

const PATH_RE = new RegExp(
  `(?:[A-Za-z]:[\\\\/]|(?:\\.{0,2}[\\\\/]))?[\\w.@-]+(?:[\\\\/][\\w.@-]+)+\\.[A-Za-z0-9]{1,12}(?::\\d+(?::\\d+)?)?|\\b[\\w.-]+\\.(?:${EXTENSIONS})(?::\\d+(?::\\d+)?)?\\b`,
)
const URL_RE = /https?:\/\/[^\s<>()[\]"']+/i
const LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/i
const BOLD_RE = /\*\*([^*]+)\*\*/
const BOLD2_RE = /__([^_]+)__/
const ITALIC_RE = /\*([^*\n]+)\*/
const CODE_RE = /`([^`]+)`/

/**
 * Parse inline markdown into styled spans. Order of precedence at each
 * position: inline code → markdown link → autolink → bold → italic → path.
 */
export function parseInline(text: string, pal: Palette, base: SpanStyle = {}): Span[] {
  const spans: Span[] = []
  const push = (value: string, style: SpanStyle = {}): void => {
    if (!value) return
    const merged: Span = { ...base, ...style, text: value }
    const last = spans[spans.length - 1]
    if (last && sameStyle(last, merged)) last.text += value
    else spans.push(merged)
  }
  let index = 0
  let plain = ""
  const flushPlain = (): void => {
    if (plain) {
      push(plain)
      plain = ""
    }
  }
  while (index < text.length) {
    const rest = text.slice(index)
    // Inline code
    const code = CODE_RE.exec(rest)
    if (code && code.index === 0) {
      flushPlain()
      push(code[1]!, { fg: pal.code, bold: false })
      index += code[0].length
      continue
    }
    // Explicit markdown link
    const mdLink = LINK_RE.exec(rest)
    if (mdLink && mdLink.index === 0) {
      flushPlain()
      push(mdLink[1]!, { fg: pal.link, underline: true, link: mdLink[2]! })
      index += mdLink[0].length
      continue
    }
    // Autolink
    const url = URL_RE.exec(rest)
    if (url && url.index === 0) {
      flushPlain()
      push(url[0], { fg: pal.link, underline: true, link: url[0] })
      index += url[0].length
      continue
    }
    // Bold
    const bold = BOLD_RE.exec(rest)
    if (bold && bold.index === 0) {
      flushPlain()
      const inner = parseInline(bold[1]!, pal, { ...base, bold: true })
      for (const span of inner) push(span.text, span)
      index += bold[0].length
      continue
    }
    const bold2 = BOLD2_RE.exec(rest)
    if (bold2 && bold2.index === 0) {
      flushPlain()
      const inner = parseInline(bold2[1]!, pal, { ...base, bold: true })
      for (const span of inner) push(span.text, span)
      index += bold2[0].length
      continue
    }
    // Italic (single asterisk not part of a bullet)
    const italic = ITALIC_RE.exec(rest)
    if (italic && italic.index === 0) {
      flushPlain()
      const inner = parseInline(italic[1]!, pal, { ...base, italic: true })
      for (const span of inner) push(span.text, span)
      index += italic[0].length
      continue
    }
    // File path / filename
    const path = PATH_RE.exec(rest)
    if (path && path.index === 0) {
      flushPlain()
      push(path[0], { fg: pal.file, bold: true })
      index += path[0].length
      continue
    }
    const ch = rest[0]!
    plain += ch
    index += 1
  }
  flushPlain()
  return spans.length ? spans : [{ ...base, text: "" }]
}

function sameStyle(a: Span, b: Span): boolean {
  return (
    a.fg === b.fg &&
    a.bg === b.bg &&
    a.bold === b.bold &&
    a.dim === b.dim &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.inverse === b.inverse &&
    a.link === b.link &&
    a.onClick === b.onClick
  )
}

interface Glyph {
  ch: string
  style: SpanStyle
}

function toGlyphs(spans: Span[]): Glyph[] {
  const glyphs: Glyph[] = []
  for (const span of spans) {
    const style: SpanStyle = { ...span }
    delete (style as { text?: string }).text
    for (const ch of span.text) {
      if (ch === "\t") {
        glyphs.push({ ch: " ", style }, { ch: " ", style })
      } else if (ch !== "\n" && ch !== "\r") {
        glyphs.push({ ch, style })
      }
    }
  }
  return glyphs
}

function glyphsToSpans(glyphs: Glyph[]): Span[] {
  const spans: Span[] = []
  for (const glyph of glyphs) {
    const last = spans[spans.length - 1]
    const candidate: Span = { ...glyph.style, text: glyph.ch }
    if (last && sameStyle(last, candidate)) last.text += glyph.ch
    else spans.push(candidate)
  }
  return spans
}

/** Wrap one paragraph of styled spans to `width` display columns (word-aware, wide-glyph aware). */
export function wrapSpans(spans: Span[], width: number): Span[][] {
  const limit = Math.max(1, width)
  const glyphs = toGlyphs(spans)
  if (glyphs.length === 0) return [[]]
  const widths = glyphs.map((glyph) => charWidth(glyph.ch))
  const rows: Span[][] = []
  let start = 0
  while (start < glyphs.length) {
    let used = 0
    let end = start
    while (end < glyphs.length && used + widths[end]! <= limit) {
      used += widths[end]!
      end++
    }
    if (end === start) end = start + 1 // un glifo ancho que no cabe en 1 columna avanza igualmente
    if (end >= glyphs.length) {
      rows.push(glyphsToSpans(glyphs.slice(start)))
      break
    }
    // Busca el último espacio dentro de la ventana para cortar por palabra.
    let cut = -1
    for (let i = end - 1; i > start + Math.max(1, Math.floor(limit * 0.35)); i--) {
      if (glyphs[i]!.ch === " ") {
        cut = i
        break
      }
    }
    if (cut <= start) cut = end
    rows.push(glyphsToSpans(glyphs.slice(start, cut)))
    start = cut
    while (start < glyphs.length && glyphs[start]!.ch === " ") start++
  }
  return rows
}

export interface MarkdownOptions {
  base?: SpanStyle
  /** Texto detrás del primer renglón (p. ej. marcador). */
  onClickLine?: (line: Line, lineIndex: number) => () => void
}

/** Render markdown-ish text into wrapped Lines (no marker). */
export function markdownLines(text: string, width: number, pal: Palette, options: MarkdownOptions = {}): Line[] {
  const base: SpanStyle = options.base ?? { fg: pal.text }
  const out: Line[] = []
  const rawLines = text.replace(/\r\n/g, "\n").split("\n")
  let inCode = false
  let codeLang = ""
  const pushSpans = (spans: Span[], extra: Partial<Line> = {}): void => {
    const wrapped = wrapSpans(spans, width)
    for (const row of wrapped) {
      out.push({ text: spansText(row), spans: row, ...extra })
    }
  }
  for (const raw of rawLines) {
    const fence = /^\s*```(.*)$/.exec(raw)
    if (fence) {
      inCode = !inCode
      codeLang = inCode ? (fence[1] ?? "").trim() : ""
      if (inCode && codeLang) {
        out.push({ text: `  ▸ ${codeLang}`, fg: pal.faint, italic: true })
      }
      continue
    }
    if (inCode) {
      const trimmed = raw.trimStart()
      let fg = pal.code
      if (trimmed.startsWith("+") && !trimmed.startsWith("+++")) fg = pal.success
      else if (trimmed.startsWith("-") && !trimmed.startsWith("---")) fg = pal.danger
      else if (trimmed.startsWith("@@")) fg = pal.gold
      const spans: Span[] = [{ ...base, text: raw || " ", fg, bg: pal.codeBg }]
      pushSpans(spans, { bg: pal.codeBg })
      continue
    }
    const line = raw.replace(/\s+$/, "")
    if (!line.trim()) {
      out.push({ text: "", spans: [{ ...base, text: "" }] })
      continue
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push({ text: "· · ·", fg: pal.faint })
      continue
    }
    const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const spans: Span[] = [{ ...base, text: heading[2]!, fg: pal.sakura, bold: true }]
      pushSpans(spans)
      continue
    }
    const bullet = /^(\s*)[-*•]\s+(.*)$/.exec(line)
    if (bullet) {
      const prefix: Span[] = [{ ...base, text: `${bullet[1]}• `, fg: pal.sakura, bold: true }]
      const rest = parseInline(bullet[2]!, pal, base)
      pushSpans([...prefix, ...rest])
      continue
    }
    const numbered = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line)
    if (numbered) {
      const prefix: Span[] = [{ ...base, text: `${numbered[1]}${numbered[2]}. `, fg: pal.sakura, bold: true }]
      const rest = parseInline(numbered[3]!, pal, base)
      pushSpans([...prefix, ...rest])
      continue
    }
    const quote = /^\s*>\s?(.*)$/.exec(line)
    if (quote) {
      const prefix: Span[] = [{ ...base, text: "▏ ", fg: pal.moss }]
      const rest = parseInline(quote[1]!, pal, { ...base, italic: true, fg: pal.muted })
      pushSpans([...prefix, ...rest])
      continue
    }
    pushSpans(parseInline(line, pal, base))
  }
  if (out.length === 0) out.push({ text: "", spans: [{ ...base, text: "" }] })
  return out
}

// ── Tool cards ────────────────────────────────────────────────────────────

export type ToolCategory = "read" | "edit" | "bash" | "task" | "web" | "mcp" | "other"

export function toolCategory(name: string): ToolCategory {
  if (["read", "glob", "grep", "list"].includes(name)) return "read"
  if (["write", "edit", "patch"].includes(name)) return "edit"
  if (name === "bash" || name === "shell") return "bash"
  if (name === "task") return "task"
  if (name === "webfetch" || name === "websearch") return "web"
  if (name.startsWith("mcp_")) return "mcp"
  return "other"
}

const CATEGORY_LABELS: Record<ToolCategory, [string, string]> = {
  read: ["lectura", "lecturas"],
  edit: ["edición", "ediciones"],
  bash: ["comando", "comandos"],
  task: ["subagente", "subagentes"],
  web: ["búsqueda web", "búsquedas web"],
  mcp: ["MCP", "MCP"],
  other: ["herramienta", "herramientas"],
}

/** "4 comandos · 1 edición · 2 lecturas" */
export function summarizeTools(names: string[]): string {
  const counts = new Map<ToolCategory, number>()
  for (const name of names) {
    const category = toolCategory(name)
    counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  const order: ToolCategory[] = ["bash", "edit", "read", "task", "web", "mcp", "other"]
  const parts: string[] = []
  for (const category of order) {
    const count = counts.get(category)
    if (!count) continue
    const [one, many] = CATEGORY_LABELS[category]
    parts.push(`${count} ${count === 1 ? one : many}`)
  }
  return parts.join(" · ") || "herramientas"
}

/** Short human summary of a tool call's arguments. */
export function toolCallSummary(name: string, args: Record<string, unknown> = {}): string {
  const firstString = (value: unknown): string => {
    if (typeof value === "string") return value
    if (Array.isArray(value)) return value.map(firstString).filter(Boolean).join(" ")
    if (value && typeof value === "object") {
      for (const entry of Object.values(value as Record<string, unknown>)) {
        const text = firstString(entry)
        if (text) return text
      }
    }
    return ""
  }
  switch (name) {
    case "read":
    case "write":
    case "edit":
    case "patch":
      return firstString(args.path ?? args.file ?? args)
    case "bash":
    case "shell":
      return firstString(args.command ?? args)
    case "grep":
    case "glob":
      return [args.pattern, args.path].filter(Boolean).join(" · ")
    case "list":
      return firstString(args.path ?? "")
    case "webfetch":
      return firstString(args.url ?? "")
    case "websearch":
      return firstString(args.query ?? "")
    case "task":
      return firstString(args.description ?? args.prompt ?? "")
    case "skill_load":
      return firstString(args.name ?? "")
    case "execute":
      return firstString(args.code ?? "").replace(/\s+/g, " ").slice(0, 80)
    default: {
      const direct = firstString(args)
      return direct.replace(/\s+/g, " ").slice(0, 90)
    }
  }
}

export interface OutputPreview {
  lines: string[]
  hidden: number
  total: number
}

/** First `maxLines` non-empty lines of a tool output, clipped to `maxWidth`. */
export function previewOutput(output: string, maxLines = 6, maxWidth = 120): OutputPreview {
  const all = String(output ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.trim().length > 0)
  const shown = all.slice(0, maxLines).map((line) => clipText(line, maxWidth))
  return { lines: shown, hidden: Math.max(0, all.length - shown.length), total: all.length }
}

export function clipText(text: string, width: number): string {
  return clipByWidth(text, width)
}
