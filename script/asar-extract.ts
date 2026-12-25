#!/usr/bin/env bun
/**
 * Read-only ASAR inventory + selective text extraction.
 * Usage: bun script/asar-extract.ts <app.asar> <output-dir> [maxBytes]
 * The ASAR header is a pickle: [u32 payload][u32 jsonLength][jsonHeader].
 * File offsets are relative to the content base (8 + headerSize).
 */
import { closeSync, mkdirSync, openSync, readSync } from "node:fs"
import { dirname, join } from "node:path"

const [archive, outputDir, maxBytesArg] = process.argv.slice(2)
if (!archive || !outputDir) {
  console.error("uso: bun script/asar-extract.ts <app.asar> <output-dir> [maxBytes]")
  process.exit(1)
}
const maxBytes = Number(maxBytesArg ?? 2_000_000)
const TEXT_EXT = /\.(css|html|htm|json|svg|txt|md|map|xml|yml|yaml|toml)$/i

interface AsarEntry {
  offset?: string
  size?: number
  unpacked?: boolean
  executable?: boolean
  files?: Record<string, AsarEntry>
}

const fd = openSync(archive, "r")
const head = Buffer.alloc(8)
readSync(fd, head, 0, 8, 0)
const headerSize = head.readUInt32LE(4)
const headerBuf = Buffer.alloc(headerSize)
readSync(fd, headerBuf, 0, headerSize, 8)
const jsonLength = headerBuf.readUInt32LE(4)
const header = JSON.parse(headerBuf.subarray(8, 8 + jsonLength).toString("utf8")) as { files: Record<string, AsarEntry> }
const base = 8 + headerSize

const manifest: Array<{ path: string; size: number; unpacked: boolean; extracted: boolean }> = []
let extracted = 0
let bytes = 0

function walk(entry: AsarEntry, prefix: string): void {
  for (const [name, child] of Object.entries(entry.files ?? {})) {
    const path = prefix ? `${prefix}/${name}` : name
    if (child.files) {
      walk(child, path)
      continue
    }
    const size = child.size ?? 0
    const unpacked = Boolean(child.unpacked)
    let didExtract = false
    if (!unpacked && TEXT_EXT.test(name) && size <= maxBytes) {
      const buffer = Buffer.alloc(size)
      readSync(fd, buffer, 0, size, base + Number(child.offset ?? 0))
      const target = join(outputDir, path)
      mkdirSync(dirname(target), { recursive: true })
      Bun.write(target, buffer)
      didExtract = true
      extracted++
      bytes += size
    }
    manifest.push({ path, size, unpacked, extracted: didExtract })
  }
}

walk(header, "")
closeSync(fd)
mkdirSync(outputDir, { recursive: true })
Bun.write(join(outputDir, "inventory.json"), JSON.stringify(manifest, null, 1))
const total = manifest.reduce((sum, entry) => sum + entry.size, 0)
console.log(`inventario: ${manifest.length} archivos, ${(total / 1024 / 1024).toFixed(1)} MB`)
console.log(`extraídos: ${extracted} archivos de texto, ${(bytes / 1024).toFixed(1)} KB`)
const css = manifest.filter((entry) => entry.path.endsWith(".css"))
const html = manifest.filter((entry) => entry.path.endsWith(".html"))
console.log(`css: ${css.length} · html: ${html.length}`)
for (const entry of [...css, ...html].slice(0, 25)) console.log(`  ${entry.path} (${entry.size} B)`)
