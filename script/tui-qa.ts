#!/usr/bin/env bun
/**
 * User-level QA of the TUI: drives the real `lunes` binary with keystrokes and
 * SGR mouse clicks, asserting what a user actually sees.
 *
 * Part 1 uses a copy of the real ~/.lunes config (providers + 61 skills) with
 * an empty MCP list; Part 2 uses a seeded session + mock provider to verify
 * chat formatting, collapsible tool cards, links, @ mentions and live turns.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openDatabase, SessionStore } from "../packages/core/src"
import { stripAnsi } from "../packages/tui/src/theme"

const root = join(import.meta.dir, "..")
const realHome = join(process.env.USERPROFILE ?? "", ".lunes")
const checks: Array<{ name: string; ok: boolean; detail?: string }> = []
const check = (name: string, ok: boolean, detail?: string): void => {
  checks.push({ name, ok, detail })
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` · ${detail}` : ""}`)
}
const lastMatch = (text: string, pattern: RegExp): string => {
  const all = [...text.matchAll(new RegExp(pattern.source, "g"))]
  return all.length ? all[all.length - 1]![0].trim() : ""
}
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

class TuiHarness {
  private proc: ReturnType<typeof Bun.spawn>
  private output = ""
  private decoder = new TextDecoder()
  private pump: Promise<void>
  private plainCache = ""

  constructor(
    private readonly home: string,
    private readonly dbPath: string,
    private readonly extraEnv: Record<string, string> = {},
  ) {
    this.proc = Bun.spawn({
      cmd: ["bun", "run", "packages/cli/src/main.ts"],
      cwd: root,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        LUNES_HOME: home,
        LUNES_DATABASE: dbPath,
        LUNES_THEME: "dark",
        LUNES_ANIMATION: "0",
        LUNES_MCP_AUTH_FILE: join(home, "mcp-auth.json"),
        LUNES_NO_BROWSER: "1",
        ...this.extraEnv,
      },
    })
    const reader = this.proc.stdout.getReader()
    this.pump = (async () => {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        if (value) {
          this.output += this.decoder.decode(value, { stream: true })
          this.plainCache = ""
        }
      }
    })()
  }

  raw(): string {
    return this.output
  }

  plain(): string {
    if (!this.plainCache) this.plainCache = stripAnsi(this.output)
    return this.plainCache
  }

  /** Last rendered frame, stripped of ANSI. */
  frame(): string {
    const index = this.output.lastIndexOf("\x1b[H")
    const raw = index >= 0 ? this.output.slice(index) : this.output
    return stripAnsi(raw).replace(/^\r?\n/, "")
  }

  rawFrame(): string {
    const index = this.output.lastIndexOf("\x1b[H")
    return index >= 0 ? this.output.slice(index) : this.output
  }

  async waitFor(predicate: () => boolean, timeoutMs = 20_000, label = "condición"): Promise<boolean> {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) {
      if (predicate()) return true
      await sleep(50)
    }
    console.error(`(timeout esperando ${label})`)
    return false
  }

  async waitFrame(expected: string | RegExp, timeoutMs = 20_000, label?: string): Promise<boolean> {
    return this.waitFor(
      () => {
        const frame = this.frame()
        return typeof expected === "string" ? frame.includes(expected) : expected.test(frame)
      },
      timeoutMs,
      label ?? String(expected),
    )
  }

  async write(keys: string): Promise<void> {
    await this.proc.stdin.write(keys)
    await this.proc.stdin.flush()
  }

  /** Send keys and wait until `expected` appears in the output emitted after them. */
  async send(keys: string, expected?: string | RegExp, timeoutMs = 20_000): Promise<string> {
    const before = this.plain().length
    await this.write(keys)
    await this.waitFor(
      () => {
        const chunk = this.plain().slice(before)
        if (expected === undefined) return chunk.trim().length > 0
        return typeof expected === "string" ? chunk.includes(expected) : expected.test(chunk)
      },
      timeoutMs,
      `tras enviar ${JSON.stringify(keys)}`,
    )
    await sleep(150)
    return this.plain().slice(before)
  }

  /** Click with SGR mouse (1-based coordinates in the sequence). */
  async click(x: number, y: number, expected?: string | RegExp, timeoutMs = 20_000): Promise<string> {
    const before = this.plain().length
    await this.write(`\x1b[<0;${x + 1};${y + 1}M\x1b[<0;${x + 1};${y + 1}m`)
    if (expected !== undefined) {
      await this.waitFor(
        () => {
          const chunk = this.plain().slice(before)
          return typeof expected === "string" ? chunk.includes(expected) : expected.test(chunk)
        },
        timeoutMs,
        `clic en ${x},${y}`,
      )
    } else {
      await sleep(700)
    }
    await sleep(150)
    return this.plain().slice(before)
  }

  async waitExit(timeoutMs = 10_000): Promise<{ code: number; stderr: string }> {
    const exited = await Promise.race([this.proc.exited, sleep(timeoutMs).then(() => "timeout")])
    if (exited === "timeout") this.proc.kill()
    const code = await this.proc.exited
    await this.pump
    const stderr = await new Response(this.proc.stderr).text()
    return { code, stderr }
  }

  async exit(): Promise<{ code: number; stderr: string }> {
    await this.write("\x03")
    return this.waitExit()
  }
}

/** Column of a chip in the action bar (row 33 of the 34-row frame). */
const chipColumn = (t: TuiHarness, label: string, row = 33): number => {
  const rows = t.frame().split(/\r?\n/)
  return Math.max(0, (rows[row] ?? "").indexOf(label))
}

/**
 * Runs a slash command the way a user does in the TUI: "/" opens the command
 * palette, type the name, Enter inserts (arg commands) or runs (no-arg), then
 * args + Enter when needed.
 */
const runTuiCommand = async (
  t: TuiHarness,
  name: string,
  args: string,
  expected: string | RegExp,
  timeoutMs = 25_000,
): Promise<string> => {
  const matches = (text: string, want: string | RegExp): boolean =>
    typeof want === "string" ? text.includes(want) : want.test(text)
  await t.send("/", "Buscar:")
  await t.send(name, new RegExp(`/${name}`))
  const before = t.plain().length
  await t.write("\r")
  // Los comandos con argumentos (o que aceptan args opcionales) se insertan en el composer;
  // los que no llevan args se ejecutan directamente al elegirlos en la paleta.
  let inserted = false
  const waitStart = Date.now()
  while (Date.now() - waitStart < 1500) {
    const frame = t.frame()
    if (frame.includes(`❯ /${name} `) && !frame.includes("↑↓ navegar")) {
      inserted = true
      break
    }
    await sleep(40)
  }
  if (inserted) {
    await sleep(60)
    if (args) await t.write(args)
    await sleep(60)
    return t.send("\r", expected, timeoutMs)
  }
  await t.waitFor(() => matches(t.plain().slice(before), expected), timeoutMs, `resultado de /${name}`)
  await sleep(150)
  return t.plain().slice(before)
}

// ── Part 1: real config copy (providers + 61 skills), empty MCP list ───────

const home1 = mkdtempSync(join(tmpdir(), "lunes-tui-qa1-"))
const realConfigPath = join(realHome, "config.json")
if (existsSync(realConfigPath)) {
  const realConfig = JSON.parse(readFileSync(realConfigPath, "utf8"))
  const testConfig = { ...realConfig, mcp: { servers: {} }, permissionMode: "intermediate" }
  // El usuario puede tener un effort guardado: el QA parte siempre de «por defecto».
  delete testConfig.effort
  writeFileSync(join(home1, "config.json"), JSON.stringify(testConfig, null, 2))
}
if (existsSync(join(realHome, "skills"))) cpSync(join(realHome, "skills"), join(home1, "skills"), { recursive: true })
const skillCount = existsSync(join(home1, "skills"))
  ? readdirSync(join(home1, "skills"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).length
  : 0

const tui = new TuiHarness(home1, join(home1, "qa.db"))
const homeReady = await tui.waitFor(() => tui.frame().includes("Describe una tarea para L.U.N.E.S."), 60_000, "primer frame")
const homeRaw = tui.rawFrame()
const homeFrame = tui.frame()
check("home: marca, logo y prompt visibles", homeReady && homeFrame.includes("L.U.N.E.S.") && homeFrame.includes("Local Unified Neural Execution System") && homeFrame.includes("Describe una tarea para L.U.N.E.S."))
check("home: proveedor y modelo activos (SubQ Savant 1.5)", homeFrame.includes("SubQ") && homeFrame.includes("SubQ Savant 1.5"))
check("home: sin bordes de caja (sin ╭ ╰ │)", !homeFrame.includes("╭") && !homeFrame.includes("╰") && !homeFrame.includes("│"), "sin glifos de caja")
check("home: árbol en medio-bloques (▀) y flores (❀)", homeFrame.includes("▀") && homeFrame.includes("❀"))
check("home: luna visible en modo noche (color #f7ecd2)", homeRaw.includes("247;236;210"), "píxeles de luna")
check("home: ratón activado (SGR 1000 + 1006)", tui.raw().includes("\x1b[?1000h") && tui.raw().includes("\x1b[?1006h"))
check(
  "home: barra de acciones clicable con permisos visibles",
  ["Comandos", "Modelo", "Esfuerzo:", "Build", "Chats", "Nueva", "Permisos: Intermedio", "Tema", "Salir"].every((label) => homeFrame.includes(label)),
)

// Vistas con Tab (10)
let frame = await tui.send("\t", "❀ Sesiones")
check("vista 2 Sesiones", frame.includes("❀ Sesiones") && frame.includes("Sin sesiones todavía"))
frame = await tui.send("n", "Describe una tarea para L.U.N.E.S.")
check("n en Sesiones crea y abre una conversación nueva", frame.includes("Nueva sesión") && frame.includes("Describe una tarea para L.U.N.E.S."))
frame = await tui.send("\t", "❀ Sesiones · 1")
check("la nueva sesión aparece en la vista Sesiones", frame.includes("❀ Sesiones · 1") && frame.includes("Nueva sesión"))
frame = await tui.send("\t", "❀ Kanban")
check("vista 3 Kanban", frame.includes("❀ Kanban") && frame.includes("dispatcher:"))
frame = await tui.send("n", "Nueva tarjeta")
frame = await tui.send("Tarjeta QA", "Tarjeta QA")
frame = await tui.send("\r", "Tarjeta QA")
check("n en Kanban crea la tarjeta en BACKLOG", frame.includes("Tarjeta QA") && frame.includes("BACKLOG (1)"))
frame = await tui.send("m", "READY (1)")
check("m mueve la tarjeta a READY", frame.includes("READY (1)"))
frame = await tui.send("\r", "Eventos · Tarjeta QA")
check("Enter en Kanban abre los eventos de la tarjeta", frame.includes("Eventos · Tarjeta QA") && frame.includes("card.created"))
frame = await tui.send("\x1b", "❀ Kanban · 1 tarjetas")
check("Esc cierra el modal de eventos", tui.frame().includes("❀ Kanban · 1 tarjetas"))
frame = await tui.send("\t", "❀ Memoria")
check("vista 4 Memoria a largo plazo", frame.includes("❀ Memoria ·") && frame.includes("Memoria a largo plazo"))
frame = await tui.send("n", "Nueva memoria")
frame = await tui.send("Dato de prueba QA", "Dato de prueba QA")
frame = await tui.send("\r", "Dato de prueba QA")
check("n en Memoria guarda un recuerdo visible", frame.includes("Dato de prueba QA"))
frame = await tui.send("\r", "Memoria ·")
check("Enter en Memoria abre el detalle", frame.includes("Memoria ·"))
frame = await tui.send("\x1b", "❀ Memoria ·")
check("Esc cierra el detalle de memoria", !tui.frame().includes("fuente: "))
frame = await tui.send("d", "¿Olvidar")
check("d en Memoria pide confirmación", frame.includes("¿Olvidar"))
frame = await tui.send("\r", "Memoria olvidada")
check("Enter confirma el modal y borra la memoria", frame.includes("Memoria olvidada") && !tui.frame().includes("Dato de prueba QA"))
frame = await tui.send("\t", "❀ Skills")
check(
  "vista 5 Skills con las skills instaladas y auto-creación",
  frame.includes("❀ Skills ·") && frame.includes("Auto-creación: activada") && frame.includes("aprobación: automática") && frame.includes(`${skillCount} skills`),
  `${skillCount} skills`,
)
frame = await tui.send("\r", "desplazar")
check("Enter en Skills abre el detalle con desplazamiento", frame.includes("Skill ·") && frame.includes("desplazar"))
frame = await tui.send("\x1b", "❀ Skills ·")
check("Esc cierra el detalle de skill", !tui.frame().includes("desplazar"))
frame = await tui.send("\t", "❀ Modelos")
check(
  "vista 6 Modelos lista el catálogo completo de todos los proveedores",
  frame.includes("❀ Modelos ·") &&
    /Modelos · \d+ modelos/.test(frame) &&
    frame.includes("NVIDIA") &&
    frame.includes("Qwen 4 35B A3B"),
)
frame = await tui.send("\r", /Modelo activo:|Error/)
check("Enter en Modelos activa el modelo seleccionado", frame.includes("Modelo activo:"), lastMatch(frame, /Modelo activo: [^\n]+/).slice(0, 80))
// Ctrl+K: abre el selector con el catálogo completo (incluye SubQ 2) y filtra por proveedor
frame = await tui.send("\x0b", "Seleccionar modelo")
check(
  "Ctrl+K abre «Seleccionar modelo» con el catálogo completo",
  frame.includes("Seleccionar modelo") && frame.includes("Buscar") && /· \d+ modelos/.test(frame),
  lastMatch(frame, /· \d+ modelos/),
)
frame = await tui.send("gemini", "Gemini")
check("filtro del selector encuentra Google Gemini", frame.includes("Gemini") && frame.includes("Google"), "filtro gemini")
await tui.send("\x1b", "❀ Modelos ·")
frame = await tui.send("\x0b", "Seleccionar modelo")
frame = await tui.send("savant", "SubQ Savant")
check("filtro del selector encuentra SubQ Savant", frame.includes("SubQ Savant"), "filtro savant")
frame = await tui.send("\r", /Modelo activo: SubQ Savant/, 30_000)
check("Enter en el selector cambia el modelo en caliente (SubQ Savant)", frame.includes("Modelo activo: SubQ Savant"), lastMatch(frame, /Modelo activo: [^\n]+/).slice(0, 80))

// Vista MCP: añadir servidor fixture, abrir detalle, desactivar/activar, eliminar
frame = await tui.send("\x1b", "Describe una tarea para L.U.N.E.S.") // Esc → chat
await tui.send("\t", "❀ Sesiones")
for (const expected of ["❀ Kanban", "❀ Memoria", "❀ Skills", "❀ Modelos"]) frame = await tui.send("\t", expected)
frame = await tui.send("\t", "❀ MCP")
check("vista 7 MCP vacía con instrucciones para añadir", frame.includes("❀ MCP · 0 servidores") && frame.includes("Sin servidores MCP") && frame.includes("Pulsa a para añadir"))
frame = await tui.send("a", "Añadir MCP")
check("a abre el modal para añadir MCP", frame.includes("Añadir MCP · nombre URL o comando"))
frame = await tui.send("echo bun packages/core/test/fixtures/mcp-echo-server.ts", "mcp-echo-server.ts")
frame = await tui.send("\r", "Conectado", 45_000)
check(
  "MCP añadido y conectado con 2 herramientas (fixture real por stdio)",
  frame.includes("echo") && frame.includes("2 herramientas") && frame.includes("Conectado"),
  lastMatch(frame, /echo[^\n]*Conectado[^\n]*/).slice(0, 90),
)
frame = await tui.send("\r", "MCP · echo · conectado")
check("Enter en el MCP conectado abre el detalle con sus herramientas", frame.includes("MCP · echo · conectado") && frame.includes("• echo") && frame.includes("• add_tool"))
frame = await tui.send("\x1b", "❀ MCP · 1 servidores")
check("Esc cierra el detalle del MCP", frame.includes("❀ MCP · 1 servidores"))
frame = await tui.send("t", "Desactivado", 30_000)
check("t desactiva el servidor MCP", frame.includes("Desactivado") && frame.includes("MCP echo: desactivado"))
frame = await tui.send("t", "Conectado", 45_000)
check("t vuelve a activar el servidor MCP", frame.includes("Conectado"))
frame = await tui.send("x", "¿Eliminar el servidor MCP")
check("x pide confirmación para eliminar el MCP", frame.includes("¿Eliminar el servidor MCP «echo»?"))
frame = await tui.send("y", "Sin servidores MCP", 30_000)
check("confirmar elimina el servidor MCP", frame.includes("Sin servidores MCP"))

// Vista Permisos
frame = await tui.send("\t", "❀ Permisos")
check(
  "vista 8 Permisos muestra los 3 modos",
  frame.includes("❀ Permisos · Intermedio (solo los peligrosos)") &&
    frame.includes("Preguntar siempre") &&
    frame.includes("Intermedio (solo los peligrosos)") &&
    frame.includes("Completos"),
)
frame = await tui.send("\r", "Permisos: Preguntar siempre")
check("Enter en Permisos activa «Preguntar siempre»", frame.includes("Permisos: Preguntar siempre") && frame.includes("❀ Permisos · Preguntar siempre"))
check("el modo de permisos se persiste en config.json", JSON.parse(readFileSync(join(home1, "config.json"), "utf8")).permissionMode === "ask")
frame = await tui.send("\x12", "Permisos: Intermedio")
check("Ctrl+R cicla a «Intermedio (solo los peligrosos)»", frame.includes("Permisos: Intermedio") && frame.includes("◈ Permisos: Intermedio"))
frame = await tui.send("\x12", "Permisos: Completos")
check("Ctrl+R cicla a «Completos»", frame.includes("Permisos: Completos"))
frame = await tui.send("\x12", "Permisos: Preguntar siempre")
frame = await tui.send("\x12", "Permisos: Intermedio")
check("Ctrl+R completa el ciclo y vuelve a Intermedio", frame.includes("Permisos: Intermedio") && JSON.parse(readFileSync(join(home1, "config.json"), "utf8")).permissionMode === "intermediate")
frame = await tui.click(30, 8, "Permisos: Completos")
check("clic en la fila «Completos» cambia el modo de permisos", tui.frame().includes("❀ Permisos · Completos") && JSON.parse(readFileSync(join(home1, "config.json"), "utf8")).permissionMode === "full")
frame = await tui.click(30, 6, "Permisos: Intermedio")
check("clic en la fila «Intermedio» restaura el modo intermedio", tui.frame().includes("❀ Permisos · Intermedio (solo los peligrosos)") && JSON.parse(readFileSync(join(home1, "config.json"), "utf8")).permissionMode === "intermediate")

// Vista Claves API
frame = await tui.send("\t", "❀ Claves API")
check(
  "vista 9 Claves API lista todos los proveedores con su variable de entorno",
  /❀ Claves API · \d+\/\d+ configuradas/.test(frame) &&
    frame.includes("NVIDIA") &&
    frame.includes("SubQ") &&
    frame.includes("SubQ 2") &&
    frame.includes("Google") &&
    frame.includes("SUBQ1_API_KEY") &&
    frame.includes("SUBQ2_API_KEY"),
)
frame = await tui.click(66, 2, "Claves actualizadas")
check("clic en un chip de acción de la vista (r Refrescar) ejecuta la acción", frame.includes("Claves actualizadas"))
frame = await tui.click(20, 4, "Clave API de")
check("clic en una clave abre el modal enmascarado", /Clave API de (NVIDIA|SubQ|SubQ 2|Google)/.test(frame) && frame.includes("Guardar"))
const secretTyped = "qa-clave-local-NO-DEBE-VERSE-123"
frame = await tui.send(secretTyped, "•")
check("la clave escrita aparece enmascarada (no se muestra el texto)", !frame.includes("NO-DEBE-VERSE") && frame.includes("•"))
frame = await tui.send("\r", "Clave guardada para")
check("Enter guarda la clave y avisa", frame.includes("Clave guardada para"), lastMatch(frame, /Clave guardada para [^\n]+/).slice(0, 60))
check("la clave no se imprime en ninguna parte de la salida", !tui.raw().includes("NO-DEBE-VERSE"))
check("la clave se guarda en secrets.json del LUNES_HOME", readFileSync(join(home1, "secrets.json"), "utf8").includes(secretTyped))
frame = await tui.send("d", "Clave guardada eliminada")
check("d borra la clave guardada", frame.includes("Clave guardada eliminada"))
check("secrets.json ya no contiene la clave", !readFileSync(join(home1, "secrets.json"), "utf8").includes(secretTyped))

// Vista Ayuda
frame = await tui.send("\t", "❀ Ayuda · atajos y ratón")
check("vista 10 Ayuda documenta ratón, Ctrl+E, Ctrl+R y @", ["ratón", "clic", "ctrl+e", "ctrl+r", "@", "ctrl+o"].every((token) => frame.includes(token)))
frame = await tui.send("\t", "Describe una tarea para L.U.N.E.S.")
check("Tab vuelve a Chat (ciclo completo de 10 vistas)", frame.includes("❀ 1 Chat"))

// Selector de conversaciones Ctrl+E
frame = await tui.send("\x05", "Conversaciones")
check("Ctrl+E abre el selector de conversaciones", frame.includes("Conversaciones") && frame.includes("+ Nueva conversación") && frame.includes("Buscar conversación"))
frame = await tui.send("\x1b", "Describe una tarea para L.U.N.E.S.")
check("Esc cierra el selector de conversaciones", !frame.includes("Buscar conversación"))

// Paleta Ctrl+P
frame = await tui.send("\x10", "Comandos")
check("Ctrl+P abre Comandos con secciones", frame.includes("Comandos") && frame.includes("Vistas") && frame.includes("Acciones") && frame.includes("Skills"))
frame = await tui.send("ayuda", "Ir a Ayuda")
check("filtro de la paleta funciona", frame.includes("Ir a Ayuda"))
frame = await tui.send("\r", "❀ Ayuda · atajos y ratón")
check("Enter en la paleta ejecuta «Ir a Ayuda»", frame.includes("❀ Ayuda · atajos y ratón"))
frame = await tui.send("\x1b", "Describe una tarea para L.U.N.E.S.")

// «/» abre la paleta de comandos internos (referencia v2.5.1 + L.U.N.E.S.)
frame = await tui.send("/", "Buscar:")
check("«/» abre la paleta de comandos", frame.includes("Comandos") && frame.includes("Buscar: /"))
frame = await tui.send("effort", "/effort")
check("el filtro de «/» encuentra /effort con su descripción", frame.includes("/effort") && frame.includes("Muestra o cambia el esfuerzo"))
frame = await tui.send("\x1b", "Describe una tarea para L.U.N.E.S.")
check("Esc cierra la paleta de «/» y deja el campo limpio", !tui.frame().includes("Buscar: /"))

// Rueda del ratón en la paleta: mueve la selección (0 = Ir a Chat → 1 = Ir a Sesiones)
await tui.send("\x10", "Comandos")
await tui.write("\x1b[<65;60;10M")
await sleep(300)
frame = await tui.send("\r", "❀ Sesiones ·")
check("la rueda del ratón mueve la selección en la paleta", frame.includes("❀ Sesiones ·"))
frame = await tui.send("\x1b", "Describe una tarea para L.U.N.E.S.")

// Tema con Ctrl+T y con clic en el chip «Tema»
frame = await tui.send("\x14", "Tema día")
check("Ctrl+T cambia al tema día", frame.includes("Tema día"))
frame = await tui.send("\x14", "Tema noche")
check("Ctrl+T vuelve al tema noche", frame.includes("Tema noche"))
const themeX = chipColumn(tui, "◐ Tema")
frame = await tui.click(themeX + 1, 33, "Tema día")
check("clic en el chip «Tema» cambia al tema día", frame.includes("Tema día"))
frame = await tui.click(themeX + 1, 33, "Tema noche")
check("segundo clic en «Tema» vuelve al tema noche", frame.includes("Tema noche"))

// Clic en el modelo del composer (fila meta del composer, y=30)
frame = await tui.click(10, 30, "Seleccionar modelo")
check("clic en el modelo del composer abre el selector", frame.includes("Seleccionar modelo"))
frame = await tui.send("\x1b", "Describe una tarea para L.U.N.E.S.")

// Picker @ de skills: todas las skills activas
frame = await tui.send("@", "Mencionar skill")
check(
  "«@» abre el selector con TODAS las skills activas",
  frame.includes("Mencionar skill (@)") && frame.includes(`${skillCount} de ${skillCount} skills`),
  `${skillCount} de ${skillCount} skills`,
)
frame = await tui.send("swift", "write-swift")
check("filtrar «@swift» encuentra write-swift", frame.includes("write-swift"))
frame = await tui.send("\r", "write-swift")
check("Enter inserta la mención @write-swift", frame.includes("@write-swift") && !frame.includes("Mencionar skill (@"))
frame = await tui.send("\x15", "Describe una tarea para L.U.N.E.S.")
check(
  "Ctrl+U limpia el campo de texto",
  tui.frame().includes("Describe una tarea para L.U.N.E.S.") && !tui.frame().split(/\r?\n/).some((row) => row.includes("@write-swift") && row.includes("❯")),
)
// Chip «Esfuerzo»: abre el selector de effort y aplica «Alto» (y lo persiste)
const effortX = chipColumn(tui, "✧ Esfuerzo:")
frame = await tui.click(effortX + 2, 33, "Esfuerzo de razonamiento (effort)")
check("clic en el chip «Esfuerzo» abre el selector de effort con los 5 niveles", frame.includes("Esfuerzo de razonamiento (effort)") && frame.includes("Mínimo") && frame.includes("Máximo") && frame.includes("Por defecto"))
frame = await tui.send("\x1b[B\x1b[B\x1b[B\x1b[B\r", "Esfuerzo: Alto")
check("elegir «Alto» cambia el effort y actualiza el chip", frame.includes("Esfuerzo: Alto") && tui.frame().includes("✧ Esfuerzo: alto") && JSON.parse(readFileSync(join(home1, "config.json"), "utf8")).effort === "high", lastMatch(frame, /Esfuerzo: [^\n]+/).slice(0, 60))
await tui.write("\x1b")
await sleep(200)
frame = await tui.send("\x15", "Describe una tarea para L.U.N.E.S.")
check("tras cerrar el selector con Esc, Ctrl+U deja el campo limpio", frame.includes("Describe una tarea para L.U.N.E.S."))

// Ratón: pestaña Claves / Chat, chip Comandos, chip Permisos, +
const viewTabsY = 32
const actionBarY = 33
frame = await tui.click(88, viewTabsY, "❀ Claves API")
check("clic en la pestaña «9 Claves» cambia de vista", frame.includes("❀ Claves API ·"))
frame = await tui.click(5, viewTabsY, "❀ 1 Chat")
check("clic en la pestaña «1 Chat» vuelve al chat", frame.includes("Describe una tarea para L.U.N.E.S."))
frame = await tui.click(5, actionBarY, "Comandos")
check("clic en el botón Comandos abre la paleta", frame.includes("Comandos") && frame.includes("Buscar"))
frame = await tui.click(40, 8, "❀ Sesiones ·")
check("clic en una fila de la paleta ejecuta esa acción", frame.includes("❀ Sesiones ·"))
frame = await tui.click(5, viewTabsY, "Describe una tarea para L.U.N.E.S.")
let permX = chipColumn(tui, "◈ Permisos:")
frame = await tui.click(permX + 2, actionBarY, "Permisos: Completos")
check("clic en el botón Permisos cicla a Completos", frame.includes("Permisos: Completos"))
permX = chipColumn(tui, "◈ Permisos:")
frame = await tui.click(permX + 2, actionBarY, "Permisos: Preguntar siempre")
permX = chipColumn(tui, "◈ Permisos:")
frame = await tui.click(permX + 2, actionBarY, "Permisos: Intermedio")
check("clic en Permisos completa el ciclo", frame.includes("Permisos: Intermedio") && JSON.parse(readFileSync(join(home1, "config.json"), "utf8")).permissionMode === "intermediate")
frame = await tui.click(15, 0, "Nueva conversación")
check("clic en «+» de la cabecera crea una conversación", frame.includes("Nueva conversación") || frame.includes("Nueva sesión"))
await tui.send("\x10", "Comandos")
await tui.send("salir", "Salir")
await tui.write("\r")
const exit1 = await tui.waitExit(10_000)
check(
  "«Salir» desde la paleta cierra la TUI limpiamente y desactiva el ratón",
  exit1.code === 0 && exit1.stderr.trim() === "" && tui.raw().includes("\x1b[?1006l") && tui.raw().includes("\x1b[?1000l"),
  `exit=${exit1.code} stderr=${JSON.stringify(exit1.stderr.trim().slice(0, 160))}`,
)

// ── Part 2: seeded chat with mock provider ────────────────────────────────

const home2 = mkdtempSync(join(tmpdir(), "lunes-tui-qa2-"))
writeFileSync(
  join(home2, "config.json"),
  JSON.stringify({
    provider: "mock",
    model: "mock-1",
    providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true, models: { "mock-1": { name: "Mock 1", contextWindow: 100_000 } } } },
    skills: { autoCreate: false, approval: "manual" },
    permissionMode: "intermediate",
  }),
)
for (let i = 1; i <= 5; i++) {
  mkdirSync(join(home2, "skills", `skill-${i}`), { recursive: true })
  writeFileSync(join(home2, "skills", `skill-${i}`, "SKILL.md"), `---\nname: skill-${i}\ndescription: Skill número ${i} para probar\n---\n# Skill ${i}\n`)
}
const chatDb = openDatabase({ path: join(home2, "chat.db") })
const store = new SessionStore(chatDb)
const seeded = store.create({ title: "Sesión de prueba", providerID: "mock", modelID: "mock-1", directory: root })
store.addMessage(seeded.id, "user", [{ id: "p1", type: "text", text: "Revisa packages/core/src/prompt.ts y abre https://lunes.test/docs" }])
const seededAssistant = store.addMessage(seeded.id, "assistant", [])
const seededReasoning = "Debo leer el prompt y explicar el cambio."
store.appendPart(seededAssistant.id, { id: "p2", type: "reasoning", text: seededReasoning })
store.appendPart(seededAssistant.id, { id: "p3", type: "tool_call", callID: "c1", name: "read", arguments: { path: "packages/core/src/prompt.ts" } })
store.appendPart(seededAssistant.id, { id: "p4", type: "tool_result", callID: "c1", name: "read", output: "linea uno de salida\nlinea dos de salida" })
store.appendPart(seededAssistant.id, { id: "p5", type: "tool_call", callID: "c2", name: "bash", arguments: { command: "bun test" } })
store.appendPart(seededAssistant.id, { id: "p6", type: "tool_result", callID: "c2", name: "bash", output: "10 pass\n0 fail" })
store.appendPart(seededAssistant.id, { id: "p7", type: "text", text: "Listo: revisa `prompt.ts` y entra en https://lunes.test/docs" })
store.updateMessage(seededAssistant.id, { tokens: { input: 1200, output: 50, cacheRead: 1000 }, cost: 0.001 })
chatDb.close()

const chat = new TuiHarness(home2, join(home2, "chat.db"))
await chat.waitFor(() => chat.frame().includes("Describe una tarea para L.U.N.E.S."), 60_000, "primer frame chat")
frame = await chat.send("\x05", "Conversaciones")
check("Ctrl+E lista la conversación guardada", frame.includes("Sesión de prueba") && frame.includes("+ Nueva conversación"))
frame = await chat.send("\x1b[B\r", "Revisa packages/core/src/prompt.ts", 30_000)
check("abrir la conversación muestra el mensaje del usuario en la TUI", frame.includes("❯ Revisa packages/core/src/prompt.ts") || chat.frame().includes("❯ Revisa packages/core/src/prompt.ts"))
check("el mensaje del usuario y la respuesta del asistente son visibles", chat.frame().includes("Revisa packages/core/src/prompt.ts y abre https://lunes.test/docs") && chat.frame().includes("Listo: revisa prompt.ts y entra en https://lunes.test/docs"))
check("el contexto y la caché reales salen de los tokens persistidos", chat.frame().includes("ctx 1.2K/100.0K") && chat.frame().includes("caché 83%"), lastMatch(chat.frame(), /ctx [^\n]+/).slice(0, 90))
check("los enlaces tienen OSC 8", chat.rawFrame().includes("\x1b]8;;https://lunes.test/docs\x07"))
check("los nombres de archivo se resaltan con el color de archivo", chat.rawFrame().includes("38;2;155;224;176"), "color #9be0b0")
check("las tools aparecen como tarjeta gris colapsada", chat.frame().includes("▸ 1 comando · 1 lectura") && !chat.frame().includes("linea uno de salida"))
check("el razonamiento aparece colapsado", chat.frame().includes(`∴ ▸ Razonamiento · ${[...seededReasoning].length} caracteres`) && !chat.frame().includes(seededReasoning))

// Clic en la tarjeta de tools: expandir / contraer
const cardRow = chat.frame().split(/\r?\n/).findIndex((row) => row.includes("▸ 1 comando · 1 lectura"))
frame = await chat.click(20, cardRow, "linea uno de salida")
check("clic en la tarjeta gris la expande y muestra los comandos completos", frame.includes("linea uno de salida") && frame.includes("bun test") && frame.includes("10 pass"))
frame = await chat.click(20, cardRow, "▸ 1 comando · 1 lectura")
check("segundo clic contrae la tarjeta", !chat.frame().includes("linea uno de salida"))

// Clic en el razonamiento: expandir / contraer
const reasonLabel = `Razonamiento · ${[...seededReasoning].length} caracteres`
const reasonRow = chat.frame().split(/\r?\n/).findIndex((row) => row.includes(reasonLabel))
frame = await chat.click(20, reasonRow, "Debo leer el prompt")
check("clic en el razonamiento lo expande", frame.includes(seededReasoning))
frame = await chat.click(20, reasonRow, `▸ ${reasonLabel}`)
check("segundo clic en el razonamiento lo contrae", !chat.frame().includes(seededReasoning))

// Clic en un enlace
const rows = chat.frame().split(/\r?\n/)
const linkRow = rows.findIndex((row) => row.includes("https://lunes.test/docs"))
const linkCol = linkRow >= 0 ? rows[linkRow]!.indexOf("https://lunes.test/docs") : -1
frame = await chat.click(linkCol + 2, linkRow, "Abriendo https://lunes.test/docs")
check("clic en un enlace lo intenta abrir (estado «Abriendo …»)", frame.includes("Abriendo https://lunes.test/docs"))

// @ y turno en vivo con el proveedor mock
frame = await chat.send("@", "Mencionar skill")
check("«@» en el chat real lista las 5 skills de la prueba", frame.includes("5 de 5 skills"), "5 de 5 skills")
frame = await chat.send("3", "skill-3")
frame = await chat.send("\r", "@skill-3")
frame = await chat.send("hola mock", "hola mock")
frame = await chat.send("\r", "❀ ok", 20_000)
check("al enviar, el mensaje del usuario se ve de inmediato y responde el asistente", chat.frame().includes("@skill-3 hola mock") && chat.frame().includes("❀ ok"))
await chat.waitFor(() => /(^|\s)Listo(\s|$)/.test(chat.frame()) && /ctx [\d.]+[KM]\//.test(chat.frame()), 10_000, "estado final del turno")
check(
  "el estado final es «Listo» y el contexto/caché se lee una sola vez a la derecha (sin duplicar)",
  /(^|\s)Listo(\s|$)/.test(chat.frame()) && /ctx [\d.]+[KM]\/[\d.]+[KM]/.test(chat.frame()) && !/Listo · ctx/.test(chat.frame()),
  lastMatch(chat.frame(), /ctx [^\n]+/).slice(0, 90),
)

// Sidebar con Ctrl+B
frame = await chat.send("\x02", "Panel lateral oculto")
check("Ctrl+B oculta la barra lateral", frame.includes("Panel lateral oculto") && !chat.frame().includes("acumulado"))
frame = await chat.send("\x02", "Panel lateral visible")
check("Ctrl+B vuelve a mostrar la barra lateral", chat.frame().includes("acumulado"))

// Ctrl+O expande / contrae todas las tarjetas
frame = await chat.send("\x0f", "Tarjetas expandidas")
check("Ctrl+O expande todas las tarjetas y razonamientos", chat.frame().includes("linea uno de salida") && chat.frame().includes("Debo leer el prompt y explicar el cambio."))
frame = await chat.send("\x0f", "Tarjetas contraídas")
check("Ctrl+O contrae todas las tarjetas", !chat.frame().includes("linea uno de salida"))

// ── Comandos slash internos en el chat (TUI) ─────────────────────────────
frame = await runTuiCommand(chat, "effort", "high", "Esfuerzo: Alto")
check(
  "comando /effort high cambia el effort, el chip y lo persiste",
  chat.frame().includes("✧ Esfuerzo: alto") && JSON.parse(readFileSync(join(home2, "config.json"), "utf8")).effort === "high",
  lastMatch(frame, /Esfuerzo: [^\n]+/).slice(0, 60),
)
frame = await runTuiCommand(chat, "effort", "default", "Esfuerzo: por defecto")
check(
  "comando /effort default vuelve al esfuerzo por defecto",
  chat.frame().includes("✧ Esfuerzo: def") && JSON.parse(readFileSync(join(home2, "config.json"), "utf8")).effort === undefined,
)
frame = await chat.send("/effort low\r", "Esfuerzo: Bajo")
check(
  "escribir «/effort low» directamente en el chat (sin pasar por la paleta) ejecuta el comando",
  frame.includes("Esfuerzo: Bajo") && chat.frame().includes("✧ Esfuerzo: bajo"),
)
frame = await chat.send("/effort default\r", "Esfuerzo: por defecto")
check("y «/effort default» lo devuelve a por defecto", chat.frame().includes("✧ Esfuerzo: def"))
frame = await runTuiCommand(chat, "plan", "", "Modo Plan activado")
check("comando /plan activa el modo Plan y el chip lo refleja", frame.includes("Modo Plan activado") && chat.frame().includes("✎ Plan"))
frame = await runTuiCommand(chat, "build", "", "Modo Build activado")
check("comando /build vuelve al modo Build", frame.includes("Modo Build activado") && chat.frame().includes("✎ Build"))
const planXToggle = chipColumn(chat, "✎ Build")
frame = await chat.click(planXToggle + 2, 33, "Modo Plan activado")
check("clic en el chip «✎ Build» cambia a modo Plan", frame.includes("Modo Plan activado") && chat.frame().includes("✎ Plan"))
frame = await chat.click(chipColumn(chat, "✎ Plan") + 2, 33, "Modo Build activado")
check("segundo clic en el chip «✎ Plan» vuelve a Build", frame.includes("Modo Build activado") && chat.frame().includes("✎ Build"))
frame = await runTuiCommand(chat, "status", "", "Estado")
check(
  "comando /status abre el detalle con modelo, effort, modo y permisos",
  frame.includes("Esfuerzo (effort): por defecto") && frame.includes("Modo: build") && frame.includes("Permisos:") && frame.includes("Conversación:"),
)
await chat.write("\x1b")
await chat.waitFor(() => !chat.frame().includes("Esfuerzo (effort): por defecto"), 5_000, "cerrar /status")
frame = await runTuiCommand(chat, "help", "", "Ayuda · comandos de L.U.N.E.S.")
check("comando /help abre la ayuda con los comandos (incluye /swarm y /undo)", frame.includes("/swarm") && frame.includes("/undo") && frame.includes("Conversación"))
await chat.write("\x1b")
await chat.waitFor(() => !chat.frame().includes("Ayuda · comandos de L.U.N.E.S."), 5_000, "cerrar /help")
frame = await runTuiCommand(chat, "help", "effort", "Ayuda · /effort")
check("comando /help effort muestra la ayuda concreta del comando", frame.includes("minimal|low|medium|high|max|default") && frame.includes("Alias"))
await chat.write("\x1b")
await chat.waitFor(() => !chat.frame().includes("Ayuda · /effort"), 5_000, "cerrar /help effort")
frame = await runTuiCommand(chat, "effort", "", "Esfuerzo de razonamiento (effort)")
check("comando /effort sin argumentos abre el selector de effort", frame.includes("Esfuerzo de razonamiento (effort)") && frame.includes("Máximo"))
await chat.write("\x1b")
await chat.waitFor(() => !chat.frame().includes("Esfuerzo de razonamiento (effort)"), 5_000, "cerrar picker /effort")

// Ctrl+N nueva conversación
frame = await chat.send("\x0e", "Describe una tarea para L.U.N.E.S.")
check("Ctrl+N crea una conversación nueva", frame.includes("Describe una tarea para L.U.N.E.S.") && frame.includes("Nueva conversación"))
const headerRow = chat.frame().split(/\r?\n/)[0] ?? ""
const tabTitleStart = headerRow.indexOf("Sesión de prueba")
check("la cabecera muestra las pestañas de conversación con botón ✕", tabTitleStart >= 0 && headerRow.includes("✕"), headerRow.trim().slice(0, 90))
frame = await chat.click(tabTitleStart + " Sesión de prueba ".length, 0, "Pestaña cerrada")
check(
  "clic en ✕ cierra la pestaña de la conversación",
  !(chat.frame().split(/\r?\n/)[0] ?? "").includes("Sesión de prueba") && frame.includes("Pestaña cerrada: Sesión de prueba"),
)
frame = await chat.send("\t", "❀ Sesiones")
check("la conversación cerrada sigue disponible en la vista Sesiones", frame.includes("Sesión de prueba"))
await chat.send("\x1b", "Describe una tarea para L.U.N.E.S.")
const exit2 = await chat.exit()
check("Ctrl+C sale limpiamente en el chat (exit 0, sin stderr)", exit2.code === 0 && exit2.stderr.trim() === "", `exit=${exit2.code} stderr=${JSON.stringify(exit2.stderr.trim().slice(0, 160))}`)

// ── Part 3: dos conversaciones trabajando a la vez (proveedor HTTP lento) ─
const qaModelId = "qa-model"
const qaProviderServer = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname.endsWith("/models")) return Response.json({ data: [{ id: qaModelId }] })
    if (url.pathname.endsWith("/chat/completions")) {
      const body = (await request.json()) as { messages: Array<{ role: string; content: string }> }
      const system = String(body.messages[0]?.content ?? "")
      const lastUser = [...body.messages].reverse().find((message) => message.role === "user")?.content ?? ""
      let text: string
      if (/Planificas enjambres/i.test(system)) {
        text = JSON.stringify({
          strategy: "reparto QA",
          subtasks: [
            { title: "Parte uno", role: "disenador", agent: "general", prompt: "Haz la parte uno" },
            { title: "Parte dos", role: "programador", agent: "general", prompt: "Haz la parte dos" },
          ],
        })
      } else if (/coordinar un enjambre/i.test(system)) {
        await sleep(200)
        text = "SÍNTESIS-SWARM-TUI"
      } else if (lastUser.includes("Tu parte (subagente")) {
        const index = /Tu parte \(subagente (\d+)\//.exec(lastUser)?.[1] ?? "?"
        await sleep(250)
        text = `INFORME-SUBAGENTE-${index}`
      } else {
        const slow = lastUser.includes("LENTA")
        await sleep(slow ? 4500 : 120)
        text = `RESPUESTA-${slow ? "LENTA" : "RAPIDA"}`
      }
      const stream = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}`,
        `data: ${JSON.stringify({ usage: { prompt_tokens: 25, completion_tokens: 4 } })}`,
        "data: [DONE]",
        "",
        "",
      ].join("\n")
      return new Response(stream, { headers: { "content-type": "text/event-stream" } })
    }
    return new Response("no", { status: 404 })
  },
})
const home3 = mkdtempSync(join(tmpdir(), "lunes-tui-qa3-"))
writeFileSync(
  join(home3, "config.json"),
  JSON.stringify({
    provider: "qa",
    model: qaModelId,
    providers: {
      qa: {
        id: "qa",
        name: "QA",
        kind: "openai-compatible",
        baseURL: `http://127.0.0.1:${qaProviderServer.port}/v1`,
        apiKeyEnv: "LUNES_QA_KEY",
        enabled: true,
        models: { [qaModelId]: { name: "QA Model", contextWindow: 100_000 } },
      },
    },
    skills: { autoCreate: false, approval: "manual" },
    permissionMode: "full",
    mcp: { servers: {} },
    agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 },
  }),
)
const parallel = new TuiHarness(home3, join(home3, "qa3.db"), { LUNES_QA_KEY: "clave-qa-local" })
await parallel.waitFor(() => parallel.frame().includes("Describe una tarea para L.U.N.E.S."), 60_000, "primer frame paralelo")
const slowStarted = Date.now()
frame = await parallel.send("tarea LENTA", "tarea LENTA")
frame = await parallel.send("\r", "pensando")
check("conversación A empieza a trabajar (se ve el mensaje del usuario)", parallel.frame().includes("tarea LENTA") && frame.includes("pensando"))
await sleep(300)
frame = await parallel.send("\x0e", "Describe una tarea para L.U.N.E.S.")
check(
  "con A trabajando, Ctrl+N crea y abre una conversación nueva (no bloquea)",
  frame.includes("Describe una tarea para L.U.N.E.S.") && parallel.frame().includes("⚡tarea LENTA"),
  lastMatch(frame, /tarea LENTA/).slice(0, 60),
)
await parallel.send("tarea RAPIDA", "tarea RAPIDA")
const fastStarted = Date.now()
await parallel.write("\r")
const fastOk = await parallel.waitFrame("RESPUESTA-RAPIDA", 3500, "respuesta rápida en paralelo")
const fastMs = Date.now() - fastStarted
const slowStillRunning = Date.now() - slowStarted < 4500 && parallel.frame().includes("tarea LENTA")
check(
  "con A trabajando, B recibe su respuesta sin esperar a A",
  fastOk && fastMs < 3500 && slowStillRunning,
  `${fastMs}ms · A sigue en marcha=${slowStillRunning}`,
)
const parallelRow = parallel.frame().split(/\r?\n/)[0] ?? ""
const slowCol = parallelRow.indexOf("tarea LENTA")
frame = await parallel.click(Math.max(1, slowCol + 1), 0, "RESPUESTA-LENTA", 12_000)
check("al cambiar a la pestaña de A se ve su respuesta en vivo", frame.includes("RESPUESTA-LENTA") || parallel.frame().includes("RESPUESTA-LENTA"))
const parallelCheckDb = openDatabase({ path: join(home3, "qa3.db"), readonly: true })
const parallelSessions = parallelCheckDb.query("SELECT id, title FROM sessions ORDER BY created_at").all() as Array<{ id: string; title: string }>
const counts = parallelSessions.map((entry) => Number((parallelCheckDb.query("SELECT COUNT(*) AS n FROM messages WHERE session_id = ?").get(entry.id) as { n: number }).n))
parallelCheckDb.close()
check("las dos conversaciones guardaron su turno completo", parallelSessions.length === 2 && counts.every((count) => count === 2), `sesiones=${parallelSessions.length} mensajes=${JSON.stringify(counts)}`)
// /swarm: panel dedicado por agente, sin líneas de tool sueltas ni solapes
await parallel.send("/swarm tarea del enjambre", "/swarm")
await parallel.write("\r")
let sawSwarmPanel = false
let sawSwarmDoneLine = false
let sawOldToolLine = false
const swarmWaitStart = Date.now()
while (Date.now() - swarmWaitStart < 15000) {
  const current = parallel.frame()
  if (current.includes("⚡ Enjambre")) sawSwarmPanel = true
  if (current.includes("✓ 1/2 · Parte uno") && current.includes("INFORME-SUBAGENTE-1")) sawSwarmDoneLine = true
  if (current.includes("→ Parte")) sawOldToolLine = true
  if (current.includes("SÍNTESIS-SWARM-TUI")) break
  await sleep(80)
}
check(
  "el panel del enjambre muestra cada agente por separado (cabecera, estado, meta e informe)",
  sawSwarmPanel && sawSwarmDoneLine,
  `panel=${sawSwarmPanel} informe=${sawSwarmDoneLine}`,
)
check(
  "el enjambre ya no vuelca líneas «⚡ [i/N] → título» en el chat",
  !sawOldToolLine && sawSwarmPanel,
)
check("la síntesis del enjambre llega al chat", parallel.frame().includes("SÍNTESIS-SWARM-TUI"))
const swarmFooter = parallel.frame().split(/\r?\n/).find((line) => line.includes("1 Chat")) ?? ""
check("la fila de vistas queda en su propia línea tras el enjambre (sin solapes)", swarmFooter.includes("2 Sesiones") && swarmFooter.includes("0 Ayuda"), swarmFooter.trim().slice(0, 80))
// La vista Sesiones no lista las sesiones hijas del enjambre por defecto
frame = await parallel.send("\t", "❀ Sesiones")
check(
  "la vista Sesiones oculta por defecto las sesiones de subagentes (solo conversaciones)",
  parallel.frame().includes("Solo conversaciones principales") && !parallel.frame().includes("swarm-1-disenador") && !parallel.frame().includes("⚡ 1/2"),
)
await parallel.send("s", "Mostrando también las sesiones hijas")
check("tecla s en Sesiones muestra también los subagentes", parallel.frame().includes("Mostrando también las sesiones hijas") && parallel.frame().includes("swarm-1-disenador"))
await parallel.write("\x1b")
await sleep(500)
check("Esc vuelve al chat desde Sesiones", parallel.frame().includes("❀ 1 Chat") && !parallel.frame().includes("❀ Sesiones ·"))
// /abort funciona aunque la conversación esté trabajando
await parallel.send("otra LENTA", "otra LENTA")
frame = await parallel.send("\r", "pensando")
check("otro turno lento arranca en la conversación activa", frame.includes("pensando"))
const abortStart = Date.now()
await parallel.send("/abort\r", undefined, 10_000)
const stopped = await parallel.waitFor(() => !parallel.frame().includes("pensando…") && /Turno cancelado|Listo/.test(parallel.frame()), 3000, "abortar turno lento")
check("comando /abort cancela el turno en curso (termina antes que el retardo de 4,5 s)", stopped && Date.now() - abortStart < 3000, `${Date.now() - abortStart}ms`)
const exit3 = await parallel.exit()
check("Ctrl+C sale limpiamente tras el turno paralelo", exit3.code === 0 && exit3.stderr.trim() === "", `exit=${exit3.code} stderr=${JSON.stringify(exit3.stderr.trim().slice(0, 160))}`)
qaProviderServer.stop()
rmSync(home3, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })

// ── Resumen y evidencias ──────────────────────────────────────────────────

const failed = checks.filter((entry) => !entry.ok)
console.log(`tui-qa: ${checks.length - failed.length}/${checks.length} OK`)
await Bun.write(
  join(root, "docs", "evidence", "tui-qa.txt"),
  `checks=${JSON.stringify(checks, null, 2)}\nexit1=${exit1.code}\nexit2=${exit2.code}\nstderr=${JSON.stringify((exit1.stderr + exit2.stderr).trim().slice(0, 500))}\n`,
)
rmSync(home1, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
rmSync(home2, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
if (failed.length) process.exit(1)
