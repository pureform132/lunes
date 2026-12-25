import { describe, expect, test } from "bun:test"
import { KeyParser, decodeMouse } from "../src/keys"
import { Canvas } from "../src/canvas"
import { PALETTES } from "../src/theme"
import {
  clipText,
  markdownLines,
  parseInline,
  previewOutput,
  spansText,
  summarizeTools,
  toolCallSummary,
  wrapSpans,
} from "../src/richtext"

describe("KeyParser · ratón y atajos", () => {
  test("decodifica click izquierdo, release, rueda y modificadores SGR", () => {
    const parser = new KeyParser()
    const press = parser.feed("\x1b[<0;12;5M")
    expect(press).toHaveLength(1)
    expect(press[0]!.name).toBe("mouse")
    expect(press[0]!.mouse).toMatchObject({ x: 11, y: 4, button: 0, action: "press" })
    const release = parser.feed("\x1b[<0;12;5m")
    expect(release[0]!.mouse).toMatchObject({ action: "release" })
    const wheelUp = parser.feed("\x1b[<64;1;1M")
    expect(wheelUp[0]!.mouse?.wheel).toBe("up")
    const wheelDown = parser.feed("\x1b[<65;1;1M")
    expect(wheelDown[0]!.mouse?.wheel).toBe("down")
    const ctrlClick = decodeMouse(16, 3, 4, "M")
    expect(ctrlClick).toMatchObject({ ctrl: true, x: 2, y: 3 })
    expect(decodeMouse(4, 1, 1, "M").shift).toBe(true)
  })
  test("nuevos atajos ctrl", () => {
    const parser = new KeyParser()
    const keys = parser.feed("\x05\x0e\x12\x02\x0f\x15\x17\x01")
    expect(keys.map((key) => key.name)).toEqual([
      "ctrl-e",
      "ctrl-n",
      "ctrl-r",
      "ctrl-b",
      "ctrl-o",
      "ctrl-u",
      "ctrl-w",
      "ctrl-a",
    ])
  })
  test("secuencia de ratón partida entre chunks se recompone", () => {
    const parser = new KeyParser()
    expect(parser.feed("\x1b[<0;10")).toEqual([])
    const keys = parser.feed(";5M")
    expect(keys).toHaveLength(1)
    expect(keys[0]!.mouse).toMatchObject({ x: 9, y: 4, action: "press" })
  })
})

describe("Canvas · enlaces OSC 8", () => {
  test("emite hipervínculos por celda sin cambiar la altura de filas", () => {
    const canvas = new Canvas(20, 2, "#000000")
    canvas.text(0, 0, "ab", { fg: "#ffffff", link: "https://lunes.test" })
    canvas.text(2, 0, "cd", { fg: "#ffffff" })
    const ansi = canvas.toAnsi()
    expect(ansi).toContain("\x1b]8;;https://lunes.test\x07")
    expect(ansi).toContain("\x1b]8;;\x07")
    expect(canvas.linkAt(0, 0)).toBe("https://lunes.test")
    expect(canvas.linkAt(2, 0)).toBeUndefined()
    // Exactamente `height` filas tras el cursor-home: una línea extra desplazaría
    // la pantalla alternativa (el bug de la cabecera que se «filtraba»).
    expect(ansi.startsWith("\x1b[H")).toBe(true)
    expect(ansi.split("\r\n")).toHaveLength(2)
  })

  test("un glifo ancho (⚡) ocupa dos celdas y no ensancha la fila", () => {
    const canvas = new Canvas(10, 2, "#000000")
    const end = canvas.text(0, 0, "⚡x", { fg: "#ffffff" })
    expect(end).toBe(3)
    expect(canvas.get(0, 0)?.ch).toBe("⚡")
    expect(canvas.get(1, 0)?.ch).toBe("")
    expect(canvas.get(2, 0)?.ch).toBe("x")
    const ansi = canvas.toAnsi()
    expect(ansi.split("\r\n")).toHaveLength(2)
    // La fila no debe superar el ancho útil: 10 columnas visibles como mucho.
    const firstRow = ansi.split("\r\n")[0]!.replace(/\x1b\[[0-9;]*m/g, "").replace(/\x1b\[H/g, "")
    expect([...firstRow]).toHaveLength(9)
  })
})

describe("richtext", () => {
  const pal = PALETTES.dark
  test("parseInline reconoce código, negrita, enlaces, URLs y archivos", () => {
    const spans = parseInline("Revisa `main.ts` y **apps/desktop/main.ts** en https://lunes.test o [docs](https://docs.lunes.test)", pal)
    expect(spansText(spans)).toBe("Revisa main.ts y apps/desktop/main.ts en https://lunes.test o docs")
    const code = spans.find((span) => span.text === "main.ts")
    expect(code?.fg).toBe(pal.code)
    const file = spans.find((span) => span.text === "apps/desktop/main.ts")
    expect(file?.fg).toBe(pal.file)
    expect(file?.bold).toBe(true)
    const link = spans.find((span) => span.text === "https://lunes.test")
    expect(link?.link).toBe("https://lunes.test")
    expect(link?.underline).toBe(true)
    const mdLink = spans.find((span) => span.text === "docs")
    expect(mdLink?.link).toBe("https://docs.lunes.test")
  })

  test("wrapSpans respeta el ancho y conserva estilos", () => {
    const spans = parseInline("uno dos tres cuatro cinco seis siete ocho", pal)
    const rows = wrapSpans(spans, 12)
    expect(rows.length).toBeGreaterThan(1)
    for (const row of rows) expect(spansText(row).length).toBeLessThanOrEqual(12)
    expect(rows.map((row) => spansText(row)).join(" ")).toBe("uno dos tres cuatro cinco seis siete ocho")
  })

  test("markdownLines separa bloques de código, listas y encabezados", () => {
    const lines = markdownLines("# Título\n\n- uno\n- dos\n\n```ts\nconst a = 1\n- viejo\n+ nuevo\n```", 40, pal)
    expect(lines.some((line) => line.text === "Título" && line.spans?.[0]?.bold)).toBe(true)
    expect(lines.some((line) => line.text.includes("• uno"))).toBe(true)
    expect(lines.some((line) => line.text.includes("▸ ts"))).toBe(true)
    const removed = lines.find((line) => line.text.startsWith("- viejo"))
    expect(removed?.spans?.[0]?.fg).toBe(pal.danger)
    const added = lines.find((line) => line.text.startsWith("+ nuevo"))
    expect(added?.spans?.[0]?.fg).toBe(pal.success)
  })

  test("resumen de tools por categoría y preview de salida", () => {
    expect(summarizeTools(["bash", "bash", "bash", "bash", "edit"])).toBe("4 comandos · 1 edición")
    expect(summarizeTools(["read", "grep", "glob"])).toBe("3 lecturas")
    expect(toolCallSummary("read", { path: "src/app.ts" })).toBe("src/app.ts")
    expect(toolCallSummary("bash", { command: "bun test" })).toBe("bun test")
    expect(toolCallSummary("task", { description: "explorar" })).toBe("explorar")
    const preview = previewOutput("a\nb\nc\nd\ne\nf\ng\nh", 6, 10)
    expect(preview.lines).toHaveLength(6)
    expect(preview.hidden).toBe(2)
    expect(preview.total).toBe(8)
    expect(clipText("abcdefghijkl", 8)).toBe("abcdefg…")
  })
})
