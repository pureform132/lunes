# Prompts de imagen para L.U.N.E.S. (jardín japonés)

Los fondos y el cerezo de la app son **procedurales** (canvas/SVG dibujados por código), así que las imágenes son opcionales: úsalas si quieres un fondo ilustrado de mayor resolución.
Los prompts están en inglés porque los modelos de imagen funcionan mejor así.
Modo de trabajo: **FAST** (un pase de escritura + las diez comprobaciones).

---

## 1 · Fondo nocturno (modo oscuro)

```text
Pixel-art illustration of a serene Japanese garden at night, used as a desktop app background.
A single large cherry blossom tree (sakura) stands right of center, its trunk in warm dark wood tones (#5a3a24, #8a5a3a) and its wide canopy in layered pinks (#ffc4dc, #ff9ec4, #f47fae, #d4558a, with #8f2f5c shadows), painted with crisp square pixels and subtle dithering at the edges of the foliage.
A dark plum night sky (#120d14 fading to #0c0810) with a thin crescent moon in the upper right and a handful of tiny twinkling stars.
Small pink petals and cherry blossoms drift down across the frame, sparse and calm, each petal a few pixels wide.
Low moss (#5d8a4f, #a3c47c) and grass silhouette along the bottom edge.
Serene, clean, quiet, generous empty space in the center-left for interface panels.
Strict palette: deep plum black, sakura pink, moss green, wood brown, pale moon cream.
No text, no logos, no characters, no gradients other than soft vertical sky bands.
Pixel-art, 16-bit retro terminal aesthetic, sharp edges, 1x pixel scale, 2560x1600.
```

## 2 · Fondo diurno (modo claro)

```text
Pixel-art illustration of a quiet Japanese garden in the morning, used as a light desktop app background.
Warm washi paper sky (#f3ebdc fading to #e8dcc6), a pale golden sun low on the right, soft pink clouds in flat pixel bands.
A large cherry blossom tree right of center with a branching brown trunk (#7a4a2a, #4e2e18) and a wide canopy in soft pinks (#f3a8c4, #e27ba3, #d6487f, #b03364), crisp square pixels with gentle dithering.
A few pink petals float through the air.
Moss-green ground (#4f7a45, #355a30) with small stones and two tiny moss cushions at the bottom.
Calm, airy, minimal, lots of clean empty space in the left half for interface panels.
Strict palette: washi cream, ink brown, sakura pink, moss green.
No text, no logos, no people.
16-bit pixel-art, sharp edges, 2560x1600.
```

## 3 · Bonsái en habitación japonesa (ilustración de marca)

```text
Pixel-art illustration of a meticulously pruned bonsai tree in a shallow ceramic pot, sitting on a dark wooden table inside a traditional Japanese room.
The bonsai has a curved trunk, dense pads of deep green foliage (#2f4a2c, #4e7a4a, #8fb36a) and a cream pot.
Behind it, a shoji window with wooden lattice reveals a soft sunlit garden; warm beige wall, dark timber beams, tatami floor.
Retro 16-bit terminal palette, crisp square pixels, flat lighting, serene mood.
Strict palette: warm cream, dark wood browns, forest greens, soft rose accents.
No text, no logos, no people.
1024x1024.
```

## 4 · Icono de la app (sakura)

```text
App icon for "L.U.N.E.S.", a serene Japanese-garden AI desktop agent.
A cherry blossom (sakura) with five petals in pink (#ff9ec4 with #ffc4dc highlights and #d4558a center), centered inside a rounded square of deep plum (#120d14), with a tiny crescent moon tucked in the upper right corner and two small drifting petals.
Flat pixel-art vector style, crisp edges, high contrast, readable at 16x16.
No text, no letters.
1024x1024.
```

---

## Notas rápidas

- Los prompts evitan nombrar elementos no deseados (por ejemplo "no text" solo al final) para no inducirlos; si aparece texto, genera de nuevo o edita indicando "remove all text".
- Para integrar una imagen como fondo: colócala en `apps/desktop/src/assets/` y úsala como `background-image` del `.app-shell` por encima del `SakuraBackground` (o sustitúyelo); en la TUI el fondo siempre es el terminal.
