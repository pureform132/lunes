/** Raw terminal key + mouse (SGR 1006) parser. */

export type KeyName =
  | "up"
  | "down"
  | "left"
  | "right"
  | "enter"
  | "escape"
  | "tab"
  | "shift-tab"
  | "backspace"
  | "delete"
  | "home"
  | "end"
  | "page-up"
  | "page-down"
  | "ctrl-a"
  | "ctrl-b"
  | "ctrl-c"
  | "ctrl-d"
  | "ctrl-e"
  | "ctrl-l"
  | "ctrl-n"
  | "ctrl-o"
  | "ctrl-p"
  | "ctrl-k"
  | "ctrl-r"
  | "ctrl-t"
  | "ctrl-u"
  | "ctrl-w"
  | "space"
  | "mouse"
  | "char"

export interface MouseEvent {
  /** 0-based column. */
  x: number
  /** 0-based row. */
  y: number
  /** 0 left, 1 middle, 2 right (for wheel events uses the wheel direction). */
  button: number
  action: "press" | "release" | "move"
  wheel?: "up" | "down" | "left" | "right"
  shift: boolean
  alt: boolean
  ctrl: boolean
}

export interface Key {
  name: KeyName
  char?: string
  mouse?: MouseEvent
}

const CSI: Record<string, KeyName> = {
  A: "up",
  B: "down",
  C: "right",
  D: "left",
  H: "home",
  F: "end",
  Z: "shift-tab",
}

const CSI_TILDE: Record<string, KeyName> = {
  "1": "home",
  "3": "delete",
  "4": "end",
  "5": "page-up",
  "6": "page-down",
  "7": "home",
  "8": "end",
}

const CTRL: Record<string, KeyName> = {
  "\x01": "ctrl-a",
  "\x02": "ctrl-b",
  "\x03": "ctrl-c",
  "\x04": "ctrl-d",
  "\x05": "ctrl-e",
  "\x0b": "ctrl-k",
  "\x0c": "ctrl-l",
  "\x0e": "ctrl-n",
  "\x0f": "ctrl-o",
  "\x10": "ctrl-p",
  "\x12": "ctrl-r",
  "\x14": "ctrl-t",
  "\x15": "ctrl-u",
  "\x17": "ctrl-w",
}

/** Decode an SGR mouse sequence: ESC [ < button ; x ; y (M|m). */
export function decodeMouse(button: number, x: number, y: number, final: string): MouseEvent {
  const base: MouseEvent = {
    x: Math.max(0, x - 1),
    y: Math.max(0, y - 1),
    button: button & 3,
    action: final === "m" ? "release" : "press",
    shift: (button & 4) !== 0,
    alt: (button & 8) !== 0,
    ctrl: (button & 16) !== 0,
  }
  if (button & 32) base.action = "move"
  if (button & 64) {
    const direction = button & 3
    base.wheel = direction === 0 ? "up" : direction === 1 ? "down" : direction === 2 ? "left" : "right"
    base.action = "press"
  }
  return base
}

const MOUSE_PREFIX = "\x1b[<"

export class KeyParser {
  private carry = ""

  feed(chunk: Buffer | string): Key[] {
    const text = this.carry + (typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk, { stream: true }))
    const keys: Key[] = []
    let index = 0
    while (index < text.length) {
      const char = text[index]!
      if (char === "\x1b") {
        const rest = text.slice(index)
        if (rest.length === 1) {
          // Podría ser Escape o el inicio de una secuencia CSI partida: se guarda
          // en carry; app.ts lo vacía como Escape si no llega nada en 25 ms.
          this.carry = rest
          return keys
        }
        if (rest.startsWith(MOUSE_PREFIX)) {
          const match = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(rest)
          if (!match) {
            this.carry = rest
            return keys
          }
          keys.push({ name: "mouse", mouse: decodeMouse(Number(match[1]), Number(match[2]), Number(match[3]), match[4]!) })
          index += match[0].length
          continue
        }
        if (rest[1] === "[") {
          const match = /^\x1b\[([0-9;]*)([A-Za-z~])/.exec(rest)
          if (!match) {
            this.carry = rest
            return keys
          }
          const [, number, final] = match
          const name = final === "~" ? CSI_TILDE[number ?? ""] : CSI[final ?? ""]
          if (name) keys.push({ name })
          index += match[0].length
          continue
        }
        if (rest[1] === "O") {
          const final = rest[2]
          const name = final ? CSI[final] : undefined
          if (name) keys.push({ name })
          index += final ? 3 : 1
          continue
        }
        keys.push({ name: "escape" })
        index += 1
        continue
      }
      if (char === "\r" || char === "\n") {
        keys.push({ name: "enter" })
        index++
        continue
      }
      if (char === "\t") {
        keys.push({ name: "tab" })
        index++
        continue
      }
      if (char === "\x7f" || char === "\b") {
        keys.push({ name: "backspace" })
        index++
        continue
      }
      const ctrl = CTRL[char]
      if (ctrl) {
        keys.push({ name: ctrl })
        index++
        continue
      }
      if (char === " ") {
        keys.push({ name: "space", char: " " })
        index++
        continue
      }
      const code = text.codePointAt(index)!
      const symbol = String.fromCodePoint(code)
      keys.push({ name: "char", char: symbol })
      index += symbol.length
    }
    return keys
  }

  flush(): Key[] {
    const pending = this.carry
    this.carry = ""
    return pending === "\x1b" ? [{ name: "escape" }] : []
  }

  /** True when a lone ESC is waiting for more bytes (or to be flushed). */
  get pendingEscape(): boolean {
    return this.carry === "\x1b"
  }
}
