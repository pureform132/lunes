#!/usr/bin/env bun
/** Extract design tokens from a CSS bundle: custom properties, palette, fonts, dark-theme selectors. */
const file = process.argv[2]
if (!file) {
  console.error("uso: bun script/css-tokens.ts <archivo.css>")
  process.exit(1)
}
const css = await Bun.file(file).text()

const vars = new Map<string, string>()
for (const match of css.matchAll(/--([\w-]+)\s*:\s*([^;}]+)/g)) {
  if (!vars.has(match[1]!)) vars.set(match[1]!, match[2]!.trim())
}

const colors = new Map<string, number>()
for (const match of css.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
  const key = match[0].toLowerCase()
  colors.set(key, (colors.get(key) ?? 0) + 1)
}
const rgbColors = new Map<string, number>()
for (const match of css.matchAll(/rgba?\([^)]+\)/gi)) {
  const key = match[0].toLowerCase().replace(/\s+/g, "")
  rgbColors.set(key, (rgbColors.get(key) ?? 0) + 1)
}

const fonts = [...new Set([...css.matchAll(/font-family\s*:\s*([^;}]+)/g)].map((match) => match[1]!.trim()))]
const fontSizes = new Map<string, number>()
for (const match of css.matchAll(/font-size\s*:\s*([^;}]+)/g)) {
  const key = match[1]!.trim()
  fontSizes.set(key, (fontSizes.get(key) ?? 0) + 1)
}
const radii = new Map<string, number>()
for (const match of css.matchAll(/border-radius\s*:\s*([^;}]+)/g)) {
  const key = match[1]!.trim()
  radii.set(key, (radii.get(key) ?? 0) + 1)
}

const themeSelectors = new Set<string>()
for (const match of css.matchAll(/([^{}]{0,120}(?:dark|theme|color-scheme)[^{}]{0,60})\{/gi)) {
  const selector = match[1]!.trim().replace(/\s+/g, " ")
  if (selector.length < 160) themeSelectors.add(selector)
}

const sortByCount = (map: Map<string, number>, limit: number) =>
  [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)

const report = {
  file,
  bytes: css.length,
  customProperties: vars.size,
  vars: Object.fromEntries(vars),
  hexColors: sortByCount(colors, 40),
  rgbColors: sortByCount(rgbColors, 20),
  fonts: fonts.slice(0, 12),
  fontSizes: sortByCount(fontSizes, 20),
  radii: sortByCount(radii, 15),
  themeSelectors: [...themeSelectors].slice(0, 60),
}
console.log(JSON.stringify(report, null, 2))
