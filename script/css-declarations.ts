#!/usr/bin/env bun
/** Extract custom-property declarations per selector family (e.g. dark theme). */
const [file, selectorFilter] = process.argv.slice(2)
if (!file) {
  console.error("uso: bun script/css-declarations.ts <archivo.css> [filtro-selector]")
  process.exit(1)
}
const css = await Bun.file(file).text()
const wanted = (selectorFilter ?? "data-mode=dark").toLowerCase()

interface Block {
  selector: string
  declarations: Map<string, string>
}
const blocks: Block[] = []
const stack: string[] = []
let index = 0
let buffer = ""
while (index < css.length) {
  const char = css[index]!
  if (char === "{") {
    const selector = buffer.trim().replace(/\s+/g, " ")
    stack.push(selector)
    buffer = ""
    index++
    continue
  }
  if (char === "}") {
    const selector = stack.pop() ?? ""
    if (stack.length >= 0 && buffer.trim()) {
      const declarations = new Map<string, string>()
      for (const match of buffer.matchAll(/--([\w-]+)\s*:\s*([^;]+)/g)) declarations.set(match[1]!, match[2]!.trim())
      if (declarations.size && selector.toLowerCase().includes(wanted)) blocks.push({ selector, declarations })
    }
    buffer = ""
    index++
    continue
  }
  if (char === ";" && stack.length > 0) {
    buffer += char
    index++
    continue
  }
  buffer += char
  index++
}

const merged = new Map<string, { value: string; selector: string }>()
for (const block of blocks) {
  for (const [name, value] of block.declarations) {
    if (!merged.has(name) || block.selector.includes("[data-mode=dark]")) merged.set(name, { value, selector: block.selector })
  }
}
const filter = process.argv[4]
for (const [name, entry] of [...merged.entries()].sort()) {
  if (filter && !new RegExp(filter, "i").test(name)) continue
  console.log(`--${name} = ${entry.value}`)
}
console.error(`bloques: ${blocks.length} · variables: ${merged.size}`)
