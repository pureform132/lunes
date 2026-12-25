/**
 * L.U.N.E.S. theme: Japanese garden retro-terminal ("sakura + bonsái").
 * Two complete modes (dark / light) selected with Ctrl+T or LUNES_THEME.
 */

export type ThemeMode = "light" | "dark"

export interface Palette {
  mode: ThemeMode
  sky: string
  skyDeep: string
  panel: string
  panelAlt: string
  panelHigh: string
  border: string
  borderSoft: string
  borderBright: string
  text: string
  muted: string
  faint: string
  sakura: string
  sakuraLight: string
  sakuraMid: string
  sakuraDeep: string
  sakuraShadow: string
  moss: string
  mossDeep: string
  mossDark: string
  wood: string
  woodDark: string
  gold: string
  danger: string
  success: string
  warning: string
  inverseBg: string
  inverseText: string
  moon: string
  /** Rich text: links, inline code, file paths and collapsible tool cards. */
  link: string
  code: string
  codeBg: string
  file: string
  card: string
  cardHover: string
  cardText: string
  cardDim: string
}

export const PALETTES: Record<ThemeMode, Palette> = {
  dark: {
    mode: "dark",
    sky: "#120d14",
    skyDeep: "#0c0810",
    panel: "#19121d",
    panelAlt: "#221828",
    panelHigh: "#2a1e31",
    border: "#3b2b3f",
    borderSoft: "#2a1f2e",
    borderBright: "#5c4260",
    text: "#f3e9df",
    muted: "#b09aa6",
    faint: "#7a6673",
    sakura: "#ff9ec4",
    sakuraLight: "#ffc4dc",
    sakuraMid: "#f47fae",
    sakuraDeep: "#d4558a",
    sakuraShadow: "#8f2f5c",
    moss: "#a3c47c",
    mossDeep: "#5d8a4f",
    mossDark: "#2f4a2c",
    wood: "#8a5a3a",
    woodDark: "#5a3a24",
    gold: "#e8c27a",
    danger: "#ff7b7b",
    success: "#8fd694",
    warning: "#e8c27a",
    inverseBg: "#ff9ec4",
    inverseText: "#1a1218",
    moon: "#f7ecd2",
    link: "#7fc8ff",
    code: "#f2c879",
    codeBg: "#1d1522",
    file: "#9be0b0",
    card: "#231a29",
    cardHover: "#2e2237",
    cardText: "#a696a3",
    cardDim: "#7d6b79",
  },
  light: {
    mode: "light",
    sky: "#f3ebdc",
    skyDeep: "#e8dcc6",
    panel: "#fbf6ec",
    panelAlt: "#f2e7d3",
    panelHigh: "#eadbc0",
    border: "#d5c2a4",
    borderSoft: "#e3d5bd",
    borderBright: "#b89f7c",
    text: "#2a1c20",
    muted: "#6b565c",
    faint: "#9a858a",
    sakura: "#d6487f",
    sakuraLight: "#f3a8c4",
    sakuraMid: "#e27ba3",
    sakuraDeep: "#b03364",
    sakuraShadow: "#7e2248",
    moss: "#4f7a45",
    mossDeep: "#355a30",
    mossDark: "#223b20",
    wood: "#7a4a2a",
    woodDark: "#4e2e18",
    gold: "#a8751b",
    danger: "#b42318",
    success: "#2f7d3a",
    warning: "#946200",
    inverseBg: "#2a1c20",
    inverseText: "#fbf6ec",
    moon: "#d9a441",
    link: "#1f5f9e",
    code: "#8a5a00",
    codeBg: "#ece0cc",
    file: "#2f6b3a",
    card: "#eee3d1",
    cardHover: "#e5d6bf",
    cardText: "#5d4d52",
    cardDim: "#8a7a7e",
  },
}

let mode: ThemeMode =
  process.env.LUNES_THEME === "light" ? "light" : process.env.LUNES_THEME === "dark" ? "dark" : "dark"

export function themeMode(): ThemeMode {
  return mode
}

export function setThemeMode(next: ThemeMode): void {
  mode = next
}

export function toggleThemeMode(): ThemeMode {
  mode = mode === "dark" ? "light" : "dark"
  return mode
}

export function palette(): Palette {
  return PALETTES[mode]
}

export const ESC = "\x1b["

export function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "")
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
}

export function fg(hex: string): string {
  const [r, g, b] = hexToRgb(hex)
  return `${ESC}38;2;${r};${g};${b}m`
}

export function bg(hex: string): string {
  const [r, g, b] = hexToRgb(hex)
  return `${ESC}48;2;${r};${g};${b}m`
}

/** Blend two hex colors (t = 0 → a, t = 1 → b). */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a)
  const [r2, g2, b2] = hexToRgb(b)
  const channel = (x: number, y: number) =>
    Math.max(0, Math.min(255, Math.round(x + (y - x) * t)))
      .toString(16)
      .padStart(2, "0")
  return `#${channel(r1, r2)}${channel(g1, g2)}${channel(b1, b2)}`
}

export const style = {
  get reset(): string {
    return `${ESC}0m`
  },
  get bold(): string {
    return `${ESC}1m`
  },
  get dim(): string {
    return `${ESC}2m`
  },
  get italic(): string {
    return `${ESC}3m`
  },
  get underline(): string {
    return `${ESC}4m`
  },
  get inverse(): string {
    return `${ESC}7m`
  },
  get muted(): string {
    return fg(palette().muted)
  },
  get faint(): string {
    return fg(palette().faint)
  },
  get accent(): string {
    return fg(palette().sakura)
  },
  get accentBold(): string {
    return fg(palette().sakura) + `${ESC}1m`
  },
  get success(): string {
    return fg(palette().success)
  },
  get danger(): string {
    return fg(palette().danger)
  },
  get warning(): string {
    return fg(palette().warning)
  },
  get text(): string {
    return fg(palette().text)
  },
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "")
}

export function visibleLength(text: string): number {
  return [...stripAnsi(text)].length
}

export function truncateAnsi(text: string, width: number): string {
  if (width <= 0) return ""
  if (visibleLength(text) <= width) return text
  let out = ""
  let visible = 0
  let index = 0
  while (index < text.length && visible < width - 1) {
    const match = /^\x1b\[[0-9;]*m/.exec(text.slice(index))
    if (match) {
      out += match[0]
      index += match[0].length
      continue
    }
    out += text[index]
    index++
    visible++
  }
  return out + "…" + style.reset
}

export function padAnsi(text: string, width: number): string {
  const truncated = truncateAnsi(text, width)
  const padding = Math.max(0, width - visibleLength(truncated))
  return truncated + " ".repeat(padding)
}

export function wrapText(text: string, width: number): string[] {
  if (width <= 1) return [text]
  const out: string[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine) {
      out.push("")
      continue
    }
    let line = rawLine
    while (line.length > width) {
      let cut = line.lastIndexOf(" ", width)
      if (cut < width * 0.4) cut = width
      out.push(line.slice(0, cut))
      line = line.slice(cut).trimStart()
    }
    out.push(line)
  }
  return out
}
