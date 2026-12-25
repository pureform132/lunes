/** Alternate-screen output: raw frames come pre-composed from Canvas.toAnsi(). */
export class Screen {
  width = 120
  height = 34
  private entered = false

  constructor(private readonly out: NodeJS.WriteStream = process.stdout) {
    this.resize()
  }

  resize(): void {
    this.width = Math.max(40, this.out.columns || 120)
    this.height = Math.max(12, this.out.rows || 34)
  }

  enter(): void {
    if (this.entered) return
    this.entered = true
    // Pantalla alternativa, cursor oculto, y ratón (click + rueda) en modo SGR 1006.
    this.out.write("\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[2J")
    if (process.stdin.isTTY) process.stdin.setRawMode(true)
    process.stdin.resume()
  }

  exit(): void {
    if (!this.entered) return
    this.entered = false
    if (process.stdin.isTTY) process.stdin.setRawMode(false)
    this.out.write("\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l")
    process.stdin.pause()
  }

  /** Write one pre-composed frame. */
  render(frame: string): void {
    this.out.write(frame)
  }
}
