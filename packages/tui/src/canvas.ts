/**
 * Cell-based canvas with 24-bit ANSI output. Every frame is composed as a
 * grid (garden background → panels → text → overlays) and serialized with
 * minimal SGR changes per row.
 */
import { hexToRgb, type Palette } from "./theme"
import { charWidth } from "./width"

export interface CellStyle {
  ch?: string
  fg?: string
  bg?: string
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  inverse?: boolean
  /** OSC 8 hyperlink (URL); empty/undefined means no link. */
  link?: string
}

export interface Cell {
  ch: string
  fg?: string
  bg?: string
  attrs: number
  link?: string
}

const A_BOLD = 1
const A_DIM = 2
const A_ITALIC = 4
const A_UNDERLINE = 8
const A_INVERSE = 16

function attrBits(style: CellStyle): number {
  return (
    (style.bold ? A_BOLD : 0) |
    (style.dim ? A_DIM : 0) |
    (style.italic ? A_ITALIC : 0) |
    (style.underline ? A_UNDERLINE : 0) |
    (style.inverse ? A_INVERSE : 0)
  )
}

export class Canvas {
  readonly width: number
  readonly height: number
  private readonly cells: Cell[]
  private defaultBg: string

  constructor(width: number, height: number, defaultBg = "#000000") {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.defaultBg = defaultBg
    this.cells = Array.from({ length: this.width * this.height }, () => ({ ch: " ", attrs: 0, bg: defaultBg }))
  }

  private index(x: number, y: number): number {
    return y * this.width + x
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
  }

  setBg(bg: string): void {
    this.defaultBg = bg
  }

  defaultBackground(): string {
    return this.defaultBg
  }

  clear(style: CellStyle = {}): void {
    const bg = style.bg ?? this.defaultBg
    for (let i = 0; i < this.cells.length; i++) {
      const cell = this.cells[i]!
      cell.ch = " "
      cell.fg = undefined
      cell.bg = bg
      cell.attrs = 0
      cell.link = undefined
    }
  }

  set(x: number, y: number, ch: string, style: CellStyle = {}): void {
    if (!this.inBounds(x, y)) return
    // Se muta la celda existente para no generar basura en cada frame.
    const cell = this.cells[this.index(x, y)]!
    cell.ch = ch
    cell.fg = style.fg
    cell.bg = style.bg ?? this.defaultBg
    cell.attrs = attrBits(style)
    cell.link = style.link
  }

  /**
   * Writes one glyph taking its terminal display width into account: a wide
   * glyph (CJK, emoji like ⚡) occupies two cells (the second one is marked as
   * a continuation with an empty string), a combining mark is appended to the
   * previous cell and returns 0. Returns the number of columns advanced.
   */
  put(x: number, y: number, ch: string, style: CellStyle = {}): number {
    const width = charWidth(ch)
    if (width === 0) {
      if (x > 0 && this.inBounds(x - 1, y)) {
        const previous = this.cells[this.index(x - 1, y)]!
        if (previous.ch && previous.ch !== " ") previous.ch += ch
      }
      return 0
    }
    if (!this.inBounds(x, y)) return width
    if (width === 2 && x + 1 >= this.width) return width
    const cell = this.cells[this.index(x, y)]!
    cell.ch = ch
    cell.fg = style.fg
    cell.bg = style.bg ?? this.defaultBg
    cell.attrs = attrBits(style)
    cell.link = style.link
    if (width === 2) {
      const next = this.cells[this.index(x + 1, y)]!
      next.ch = ""
      next.fg = style.fg
      next.bg = style.bg ?? this.defaultBg
      next.attrs = attrBits(style)
      next.link = style.link
    }
    return width
  }

  cellBg(x: number, y: number): string | undefined {
    if (!this.inBounds(x, y)) return undefined
    return this.cells[this.index(x, y)]!.bg
  }

  get(x: number, y: number): Cell | undefined {
    if (!this.inBounds(x, y)) return undefined
    return this.cells[this.index(x, y)]
  }

  /** Hyperlink registered at a cell (OSC 8), if any. */
  linkAt(x: number, y: number): string | undefined {
    if (!this.inBounds(x, y)) return undefined
    return this.cells[this.index(x, y)]!.link
  }

  fill(x: number, y: number, w: number, h: number, style: CellStyle = {}): void {
    const bg = style.bg ?? this.defaultBg
    const ch = style.ch ?? " "
    const attrs = attrBits(style)
    const right = Math.min(this.width, x + w)
    const bottom = Math.min(this.height, y + h)
    for (let row = Math.max(0, y); row < bottom; row++) {
      const rowStart = row * this.width
      for (let col = Math.max(0, x); col < right; col++) {
        const cell = this.cells[rowStart + col]!
        cell.ch = ch
        cell.fg = style.fg
        cell.bg = bg
        cell.attrs = attrs
        cell.link = style.link
      }
    }
  }

  /** Write text and return the x after the last written glyph (display columns). */
  text(x: number, y: number, value: string, style: CellStyle = {}): number {
    let cursor = x
    for (const ch of value) {
      if (ch === "\n") break
      const width = charWidth(ch)
      this.put(cursor, y, ch, style)
      cursor += width
    }
    return cursor
  }

  /** Text clipped to a max display width in columns. */
  textClipped(x: number, y: number, value: string, maxWidth: number, style: CellStyle = {}): number {
    if (maxWidth <= 0) return x
    let cursor = x
    let count = 0
    for (const ch of value) {
      const width = charWidth(ch)
      if (count + width > maxWidth) break
      this.put(cursor, y, ch, style)
      cursor += width
      count += width
    }
    return cursor
  }

  hline(x: number, y: number, w: number, ch = "─", style: CellStyle = {}): void {
    for (let col = x; col < x + w; col++) this.set(col, y, ch, style)
  }

  vline(x: number, y: number, h: number, ch = "│", style: CellStyle = {}): void {
    for (let row = y; row < y + h; row++) this.set(x, row, ch, style)
  }

  /** Rounded box drawn with box-drawing characters. */
  box(x: number, y: number, w: number, h: number, style: CellStyle = {}, options: { fill?: boolean; title?: string; titleStyle?: CellStyle } = {}): void {
    if (w < 2 || h < 2) return
    const bg = style.bg ?? this.defaultBg
    if (options.fill !== false) this.fill(x, y, w, h, { bg })
    const lineStyle = { ...style, ch: undefined }
    this.set(x, y, "╭", lineStyle)
    this.set(x + w - 1, y, "╮", lineStyle)
    this.set(x, y + h - 1, "╰", lineStyle)
    this.set(x + w - 1, y + h - 1, "╯", lineStyle)
    this.hline(x + 1, y, w - 2, "─", lineStyle)
    this.hline(x + 1, y + h - 1, w - 2, "─", lineStyle)
    this.vline(x, y + 1, h - 2, "│", lineStyle)
    this.vline(x + w - 1, y + 1, h - 2, "│", lineStyle)
    if (options.title) {
      this.textClipped(x + 2, y, ` ${options.title} `, Math.max(0, w - 4), options.titleStyle ?? style)
    }
  }

  /** Serialize to ANSI. The last cell of the last row is omitted to avoid scroll. */
  toAnsi(): string {
    const out: string[] = []
    for (let y = 0; y < this.height; y++) {
      let currentFg = ""
      let currentBg = ""
      let currentAttrs = -1
      let currentLink = ""
      // El reset va al inicio de la MISMA fila: si fuera una entrada separada del
      // array, el join con "\r\n" duplicaría la altura (una fila por línea).
      let rowText = "\x1b[0m"
      // Never write the bottom-right cell: it would trigger autowrap/scroll.
      const lastRow = y === this.height - 1
      const columns = lastRow ? this.width - 1 : this.width
      for (let x = 0; x < columns; x++) {
        const cell = this.cells[this.index(x, y)]!
        // Celda de continuación de un glifo ancho: ya la pintó el glifo anterior.
        if (cell.ch === "") continue
        if (cell.fg !== currentFg || cell.bg !== currentBg || cell.attrs !== currentAttrs) {
          const parts: string[] = ["0"]
          if (cell.attrs & A_BOLD) parts.push("1")
          if (cell.attrs & A_DIM) parts.push("2")
          if (cell.attrs & A_ITALIC) parts.push("3")
          if (cell.attrs & A_UNDERLINE) parts.push("4")
          if (cell.attrs & A_INVERSE) parts.push("7")
          if (cell.fg) {
            const [r, g, b] = hexToRgb(cell.fg)
            parts.push(`38;2;${r};${g};${b}`)
          }
          if (cell.bg) {
            const [r, g, b] = hexToRgb(cell.bg)
            parts.push(`48;2;${r};${g};${b}`)
          }
          rowText += `\x1b[${parts.join(";")}m`
          currentFg = cell.fg ?? ""
          currentBg = cell.bg ?? ""
          currentAttrs = cell.attrs
        }
        const link = cell.link ?? ""
        if (link !== currentLink) {
          rowText += link ? `\x1b]8;;${link}\x07` : "\x1b]8;;\x07"
          currentLink = link
        }
        rowText += cell.ch
      }
      // Cierra el enlace al final de cada fila para no arrastrarlo al salto de línea.
      if (currentLink) rowText += "\x1b]8;;\x07"
      out.push(rowText)
    }
    return "\x1b[H" + out.join("\r\n") + "\x1b[0m"
  }
}

/** Convert a palette to a Canvas background helper. */
export function canvasWithPalette(width: number, height: number, pal: Palette): Canvas {
  const canvas = new Canvas(width, height, pal.sky)
  canvas.clear({ bg: pal.sky })
  return canvas
}
