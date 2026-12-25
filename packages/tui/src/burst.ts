/**
 * Soft, controlled cherry-blossom bursts triggered by user actions (pressing
 * keys / activating buttons, opening and closing panels). Particles only land
 * on blank cells so text stays readable.
 */
import type { Canvas } from "./canvas"
import type { Palette } from "./theme"

export interface BurstParticle {
  x: number
  y: number
  vx: number
  vy: number
  glyph: string
  color: string
  bornAt: number
  lifeMs: number
  gravity: number
}

const BURST_GLYPHS = ["❀", "✿", "•", "·", "❀", "✿", "•"]

export interface BurstOptions {
  x: number
  y: number
  time: number
  colors: string[]
  count?: number
  spread?: number
  power?: number
}

export class BurstField {
  private particles: BurstParticle[] = []
  /** Total bursts emitted, useful for tests. */
  emitted = 0

  emit(options: BurstOptions): void {
    const count = options.count ?? 10
    const spread = options.spread ?? Math.PI * 0.85
    const power = options.power ?? 1
    for (let index = 0; index < count; index++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * spread
      const speed = (5 + Math.random() * 9) * power
      this.particles.push({
        x: options.x + (Math.random() - 0.5) * 5,
        y: options.y + (Math.random() - 0.5) * 2,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.55,
        glyph: BURST_GLYPHS[Math.floor(Math.random() * BURST_GLYPHS.length)] ?? "•",
        color: options.colors[Math.floor(Math.random() * options.colors.length)] ?? "#ff9ec4",
        bornAt: options.time,
        lifeMs: 520 + Math.random() * 420,
        gravity: 10 + Math.random() * 4,
      })
    }
    this.emitted++
    if (this.particles.length > 260) this.particles.splice(0, this.particles.length - 260)
  }

  /** Draw alive particles; returns how many are still alive. */
  render(canvas: Canvas, pal: Palette, time: number): number {
    if (this.particles.length === 0) return 0
    const alive: BurstParticle[] = []
    for (const particle of this.particles) {
      const age = time - particle.bornAt
      if (age < 0 || age > particle.lifeMs) continue
      alive.push(particle)
      const t = age / 1000
      const x = Math.round(particle.x + particle.vx * t)
      const y = Math.round(particle.y + particle.vy * t + 0.5 * particle.gravity * t * t)
      if (!canvas.inBounds(x, y)) continue
      // Never cover text: only empty cells receive flowers.
      if (canvas.get(x, y)?.ch !== " ") continue
      const progress = age / particle.lifeMs
      const glyph = progress > 0.7 ? "·" : particle.glyph
      canvas.set(x, y, glyph, {
        fg: particle.color,
        bg: canvas.cellBg(x, y) ?? pal.panel,
        dim: progress > 0.45,
      })
    }
    this.particles = alive
    return alive.length
  }

  get active(): number {
    return this.particles.length
  }

  clear(): void {
    this.particles = []
  }
}

/** Palette colors used for bursts in each theme. */
export function burstColors(pal: Palette): string[] {
  return [pal.sakura, pal.sakuraLight, pal.sakuraMid, pal.sakuraDeep]
}
