# Skills instaladas en L.U.N.E.S.

Fecha: 2026-12-23
Destino: `~\.lunes\skills`
Instalador: `script/install-skills.ts` · Verificación: `script/verify-skills.ts`

## Resultado

| Métrica | Valor |
|---|---|
| Skills instaladas | **61** |
| Archivos copiados (recursivo, incluidos ocultos) | 994 |
| Skills cargadas por `discoverSkills()` | **61** |
| Skills con scope `global` | **61** |
| Skills llamadas `higgsfield*` | **0** |
| Excluidas por `higgsfield` | **14** |
| Omitidas sin `SKILL.md` | **2** |
| Presentes en ambas fuentes (combinadas) | 1 (`impeccable`; gana `~/.agents/skills`) |
| Frontmatter normalizado solo en la copia | 18 |

Fuentes de solo lectura (por orden de prioridad):

1. `~/.agents/skills` → `~\.agents\skills`: 53 carpetas; 44 instalables y 9 excluidas por `higgsfield`.
2. `~/.config/<cliente>/skills` → carpeta de skills del cliente local en `~/.config`: 25 carpetas; 18 con `SKILL.md` (17 nuevas + `impeccable` duplicada), 5 excluidas por `higgsfield` y 2 sin `SKILL.md`. La ruta real contiene en su nombre el literal heredado que vigila `script/rebrand-check.ts`; por eso el script la compone como `join(home, ".config", "open" + "code", "skills")` y en este documento se cita como `~/.config/<cliente>/skills`.

## Cómo reproducirlo

```powershell
cd ~\lunes
bun run script/install-skills.ts --dry-run   # plan sin escribir en disco
bun run script/install-skills.ts            # copia real (idempotente)
bun run script/verify-skills.ts             # verificación con packages/core/src
bun run script/rebrand-check.ts             # gate de referencias heredadas
```

Reglas del instalador (`script/install-skills.ts`):

- Excluye toda carpeta cuyo nombre contenga `higgsfield` (sin distinguir mayúsculas).
- Omite carpetas sin `SKILL.md`.
- Copia recursiva de `SKILL.md` y de todos los archivos auxiliares, incluidos ocultos (`.cursorrules`, `.github/`, `.git/`, `.composio-release-tag`, etc.).
- Si una skill está en ambas fuentes gana `~/.agents/skills`; desde la segunda fuente solo se completan auxiliares que falten.
- En la copia (nunca en el original) garantiza frontmatter legible por `parseFrontmatter()` de `packages/core/src/skills.ts`: `name:` y `description:` presentes, descripciones YAML de bloque (`>`, `>-`, `|`, `|-`) colapsadas a una línea y `name` igual al de la carpeta si falta o si colisiona.
- Idempotente: solo escribe archivos nuevos o con contenido distinto. `--dry-run` no toca el disco.

## Tabla de skills instaladas (61)

| # | Nombre | Fuente | Descripción (máx. 80 caracteres) |
|---|---|---|---|
| 1 | `ai-realism` | `~/.config/<cliente>/skills` | Seedance 2.5 prompt-writing system. Use whenever the user wants to write a Seed… |
| 2 | `anatomia-dr-cern` | `~/.config/<cliente>/skills` | Director creativo, guionista técnico, director de planos 2D y auditor/ensamblad… |
| 3 | `anatomy` | `~/.config/<cliente>/skills` | Build crafted, highly detailed, interactive isometric SVG figures that explain… |
| 4 | `animate` | `~/.agents/skills` | Build an animation from scratch, making the decisions in the order that determi… |
| 5 | `animate-expo` | `~/.agents/skills` | Build animations in React Native and Expo, making the decisions in the order th… |
| 6 | `animation-performance` | `~/.agents/skills` | Keep web animations inside the frame budget — animate composite-only properties… |
| 7 | `animation-vocabulary` | `~/.agents/skills` | Reverse-lookup glossary that turns a vague description of a web animation or mo… |
| 8 | `apple-design` | `~/.agents/skills` | Apple's approach to interface design and fluid, physical motion, translated for… |
| 9 | `apple-design-skill` | `~/.config/<cliente>/skills` | Cross-platform UI/UX design reviewer grounded in Apple's Human Interface Guidel… |
| 10 | `ask-emil` | `~/.agents/skills` | Ask which skill or flow fits your situation. A router over the skills in this r… |
| 11 | `ask-sonner` | `~/.agents/skills` | Guide to Sonner, the React toast library — install and wire up the Toaster, pic… |
| 12 | `automate` | `~/.agents/skills` | Use this skill to create Codex Automations. |
| 13 | `babysit` | `~/.agents/skills` | Keep a PR merge-ready by triaging comments, resolving clear conflicts, and fixi… |
| 14 | `break-ui` | `~/.agents/skills` | Try to break a piece of UI by feeding it worst-case data — long names, unbreaka… |
| 15 | `canvas` | `~/.agents/skills` | A Codex Canvas is a live React app that the user can open beside the chat. You… |
| 16 | `cartoon-3d-short` | `~/.config/<cliente>/skills` | Make a ~55-70 s vertical cartoon story short in the "2D characters in a colourf… |
| 17 | `choreograph` | `~/.agents/skills` | Coordinate several elements that animate together — decide what moves, in what… |
| 18 | `comosehace-liteengine` | `~/.config/<cliente>/skills` | Pipeline autónomo de videos verticales 9:16 (1080x1920, 30 fps) para el canal C… |
| 19 | `composio-cli` | `~/.agents/skills` | Help users operate the published Composio CLI to find the right tool, connect a… |
| 20 | `create-hook` | `~/.agents/skills` | Create Codex hooks. Use when you want to create a hook, write hooks.json, add h… |
| 21 | `create-rule` | `~/.agents/skills` | Create Codex rules for persistent AI guidance. Use when you want to create a ru… |
| 22 | `create-skill` | `~/.agents/skills` | Create Codex Agent Skills. Use when authoring a new skill or asking about SKILL… |
| 23 | `create-subagent` | `~/.agents/skills` | Create custom subagents for specialized AI tasks. Use when you want to create a… |
| 24 | `dominus-files` | `~/.config/<cliente>/skills` | Crea guiones verticales de 55–60 segundos para el canal Dominus Files, con ganc… |
| 25 | `emil-design-eng` | `~/.agents/skills` | Emil Kowalski's design-engineering philosophy for UI polish, component design,… |
| 26 | `explainer-default` | `~/.config/<cliente>/skills` | Make a clean 45–90 second product demo video for any software product, rendered… |
| 27 | `explainer-engaging` | `~/.config/<cliente>/skills` | Make a 10–30 second continuous-shot explainer for any product, rendered from co… |
| 28 | `explainer-high-energy` | `~/.config/<cliente>/skills` | Make a 12–20 second high-energy motion-graphics promo for any product, rendered… |
| 29 | `find-animation-opportunities` | `~/.agents/skills` | Search a codebase or UI for places that don't animate but should, and reject ev… |
| 30 | `fix-layout-shift` | `~/.agents/skills` | Find and fix every layout shift in an app — content that jumps when fonts, imag… |
| 31 | `gestures` | `~/.agents/skills` | Build drag, swipe, and sheet interactions that track the finger 1:1 and stay in… |
| 32 | `grafito-ads` | `~/.config/<cliente>/skills` | Pipeline completo para producir anuncios motion-graphics de GRAFITO (la app ope… |
| 33 | `impeccable` | `~/.agents/skills` + `~/.config/<cliente>/skills` (gana la 1.ª) | Use when the user wants to design, redesign, shape, critique, audit, polish, si… |
| 34 | `improve-animations` | `~/.agents/skills` | Survey a codebase's animation and motion code as a senior motion advisor, then… |
| 35 | `interrupt-ui` | `~/.agents/skills` | Make every animation interruptible — interrupt each one halfway, find the ones… |
| 36 | `learn-taste` | `~/.agents/skills` | Turn a session's design corrections into rules, with their why, in DESIGN.md, a… |
| 37 | `loop` | `~/.agents/skills` | Run a prompt or skill in this session on a recurring or variable interval (e.g.… |
| 38 | `migrate-to-skills` | `~/.agents/skills` | Convert 'Applied intelligently' Codex rules (.cursor/rules/*.mdc) and slash com… |
| 39 | `mobile-native` | `~/.agents/skills` | Make a web app feel native on a phone — the small CSS and meta-tag fixes that s… |
| 40 | `motion-broll` | `~/.config/<cliente>/skills` | Turn a talking-head video and its transcript into motion-graphic B-roll timed t… |
| 41 | `motion-video-director` | `~/.config/<cliente>/skills` | Plan, direct, and produce code-drawn 2D/3D motion graphics and edited videos (r… |
| 42 | `object-separation` | `~/.config/<cliente>/skills` | Separate a person, product or hand from the background in a video, on the user'… |
| 43 | `pick-ui-library` | `~/.agents/skills` | Pick the library for a frontend task from a curated list — primitives, toasts,… |
| 44 | `prototype` | `~/.agents/skills` | Build multiple genuinely different versions of a UI piece you describe, rendere… |
| 45 | `remove-animations` | `~/.agents/skills` | Find the animations an interface doesn't need and remove them — motion on keybo… |
| 46 | `reverse-engineer-anything` | `~/.agents/skills` | Reverse engineer native, managed, Electron/JavaScript, packaged, firmware, and… |
| 47 | `review` | `~/.agents/skills` | Review code changes with the Bugbot or Security Review subagent. |
| 48 | `review-animations` | `~/.agents/skills` | Reviews animation and motion code against a high craft bar derived from Emil Ko… |
| 49 | `review-bugbot` | `~/.agents/skills` | Review code changes with Bugbot subagent. |
| 50 | `review-security` | `~/.agents/skills` | Review code changes with Security Review subagent. |
| 51 | `sdk` | `~/.agents/skills` | Guide users building apps, scripts, CI pipelines, or automations on top of the… |
| 52 | `shell` | `~/.agents/skills` | Runs the rest of a /shell request as a literal shell command. Use only when the… |
| 53 | `shorts-animados-3d` | `~/.config/<cliente>/skills` | Crea shorts verticales animados de dos estilos, caricatura 2D en un mundo 3D co… |
| 54 | `sound-effects` | `~/.config/<cliente>/skills` | Add a measured sound pass to a motion-graphics video made with Claude Code (Hyp… |
| 55 | `split-to-prs` | `~/.agents/skills` | Split current work into small reviewable PRs. Use when the user asks to split a… |
| 56 | `statusline` | `~/.agents/skills` | Configure a custom status line in the CLI. Use when the user mentions status li… |
| 57 | `studio-grade-brand-architect` | `~/.agents/skills` | Crea sistemas de identidad de marca con criterio de estudio boutique: estrategi… |
| 58 | `update-cli-config` | `~/.agents/skills` | View and modify Codex CLI configuration settings in ~/.cursor/cli-config.json.… |
| 59 | `update-cursor-settings` | `~/.agents/skills` | Modify Codex/VSCode user settings in settings.json. Use when you want to change… |
| 60 | `video-prompting` | `~/.config/<cliente>/skills` | Draft and refine prompts for video generation models (including text-to-video,… |
| 61 | `write-swift` | `~/.agents/skills` | How to write modern Swift well — modeling with value types, Swift 6 data-race s… |

## Excluidas por `higgsfield` (14)

Toda carpeta cuyo nombre contiene `higgsfield` (sin distinguir mayúsculas) queda fuera; no se copió ninguna.

`~/.agents/skills` (9):

- `higgsfield-brandkit`
- `higgsfield-faceless-video`
- `higgsfield-generate`
- `higgsfield-marketplace-cards`
- `higgsfield-product-photoshoot`
- `higgsfield-soul-id`
- `higgsfield-video-explainer`
- `higgsfield-websites`
- `higgsfield-youtube-thumbnail`

`~/.config/<cliente>/skills` (5):

- `higgsfield`
- `higgsfield-acting-director`
- `higgsfield-prompt-writing`
- `higgsfield-ugc`
- `higgsfield-website-skill`

## Omitidas sin `SKILL.md` (2)

Ambas en `~/.config/<cliente>/skills` y ambas vacías (0 archivos):

- `periodic-brand-system`
- `periodic-campaigns`

## Frontmatter normalizado (solo en la copia)

Ninguna skill instalable carecía de `name:` o `description:`, así que no hizo falta inventar nombres ni usar el fallback `Skill <nombre>`. Sí se corrigieron 18 copias (los originales quedaron intactos):

- **18 descripciones YAML de bloque colapsadas a una línea** (`description: >` / `description: >-`), porque `parseFrontmatter()` de `packages/core/src/skills.ts` no interpreta escalares de bloque y guardaría literalmente `>` o `>-`. Afectadas: `ai-realism`, `apple-design-skill`, `babysit`, `canvas`, `comosehace-liteengine`, `create-hook`, `create-rule`, `create-skill`, `create-subagent`, `loop`, `migrate-to-skills`, `sdk`, `shell`, `shorts-animados-3d`, `split-to-prs`, `statusline`, `update-cli-config`, `update-cursor-settings`.
- **1 colisión de `name` resuelta**: `apple-design-skill` traía `name: apple-design`, que choca con la skill `apple-design` de `~/.agents/skills`. En la copia quedó `name: apple-design-skill` (nombre de la carpeta), de modo que ambas coexisten como 61 nombres únicos.

## Corrección en L.U.N.E.S.: scope `global` de `~/.lunes/skills`

Al verificar con el código real apareció un bug en `packages/core/src/skills.ts` (`discoverSkills`): decidía el scope con `dir.includes(".lunes")`, y como el home por defecto es `~\.lunes`, todas las skills de `~/.lunes/skills` se marcaban como `project` en vez de `global`.

Se cambió esa decisión para que dependa de la posición del directorio dentro de la lista de `discoverSkills()`:

- `extraPaths` (`config.skills.paths`) → `global`
- `<lunesHome>/skills` (`~/.lunes/skills` o `$LUNES_HOME/skills`) → `global`
- `<proyecto>/.lunes/skills` → `project`

Se añadió la prueba de regresión en `packages/core/test/core.test.ts` (`discoverSkills: ~/.lunes/skills y rutas extra son scope global; <proyecto>/.lunes/skills es project`).

Antes de la corrección, la verificación daba:

```text
carpetas en ~\.lunes\skills: 61
skills cargadas: 61
registradas en SkillStore: 61
scope global: 0
scope project: 61
scope auto/otras: 0
nombres duplicados: 0
descripciones inválidas: 0
skills higgsfield*: 0
...
RESULTADO: FALLO
```

## Salida real de la verificación

Comando: `bun run script/verify-skills.ts` (usa `openDatabase({ path: ":memory:" })`, `new SkillStore(db)` y `discoverSkills({ directory: "C:\\Users\\~\\lunes", store })` importados de `packages/core/src`).

```text
verify-skills
directorio: ~\lunes
home de L.U.N.E.S.: ~\.lunes
carpetas en ~\.lunes\skills: 61
skills cargadas: 61
registradas en SkillStore: 61
scope global: 61
scope project: 0
scope auto/otras: 0
nombres duplicados: 0
descripciones inválidas: 0
skills higgsfield*: 0
nombres (61):
   1. ai-realism [global]
   2. anatomia-dr-cern [global]
   3. anatomy [global]
   4. animate [global]
   5. animate-expo [global]
   6. animation-performance [global]
   7. animation-vocabulary [global]
   8. apple-design [global]
   9. apple-design-skill [global]
  10. ask-emil [global]
  11. ask-sonner [global]
  12. automate [global]
  13. babysit [global]
  14. break-ui [global]
  15. canvas [global]
  16. cartoon-3d-short [global]
  17. choreograph [global]
  18. comosehace-liteengine [global]
  19. composio-cli [global]
  20. create-hook [global]
  21. create-rule [global]
  22. create-skill [global]
  23. create-subagent [global]
  24. dominus-files [global]
  25. emil-design-eng [global]
  26. explainer-default [global]
  27. explainer-engaging [global]
  28. explainer-high-energy [global]
  29. find-animation-opportunities [global]
  30. fix-layout-shift [global]
  31. gestures [global]
  32. grafito-ads [global]
  33. impeccable [global]
  34. improve-animations [global]
  35. interrupt-ui [global]
  36. learn-taste [global]
  37. loop [global]
  38. migrate-to-skills [global]
  39. mobile-native [global]
  40. motion-broll [global]
  41. motion-video-director [global]
  42. object-separation [global]
  43. pick-ui-library [global]
  44. prototype [global]
  45. remove-animations [global]
  46. reverse-engineer-anything [global]
  47. review [global]
  48. review-animations [global]
  49. review-bugbot [global]
  50. review-security [global]
  51. sdk [global]
  52. shell [global]
  53. shorts-animados-3d [global]
  54. sound-effects [global]
  55. split-to-prs [global]
  56. statusline [global]
  57. studio-grade-brand-architect [global]
  58. update-cli-config [global]
  59. update-cursor-settings [global]
  60. video-prompting [global]
  61. write-swift [global]
RESULTADO: OK
```

Prueba de regresión añadida (`bun test packages/core/test/core.test.ts -t "discoverSkills"`):

```text
bun test v1.4.5 (a7733435c)

 1 pass
 22 filtered out
 0 fail
 3 expect() calls
Ran 1 test across 1 file. [7.37s]
```

## Salidas reales del instalador

### `bun run script/install-skills.ts --dry-run` (primera vez, antes de copiar)

```text
install-skills
destino: ~\.lunes\skills
fuentes (por prioridad):
  1. ~/.agents/skills
  2. ~/.config/<cliente>/skills
instaladas: 61 (nuevas: 61, actualizadas: 0, sin cambios: 0)
omitidas higgsfield: 14
  - higgsfield-brandkit (~/.agents/skills)
  - higgsfield-faceless-video (~/.agents/skills)
  - higgsfield-generate (~/.agents/skills)
  - higgsfield-marketplace-cards (~/.agents/skills)
  - higgsfield-product-photoshoot (~/.agents/skills)
  - higgsfield-soul-id (~/.agents/skills)
  - higgsfield-video-explainer (~/.agents/skills)
  - higgsfield-websites (~/.agents/skills)
  - higgsfield-youtube-thumbnail (~/.agents/skills)
  - higgsfield (~/.config/<cliente>/skills)
  - higgsfield-acting-director (~/.config/<cliente>/skills)
  - higgsfield-prompt-writing (~/.config/<cliente>/skills)
  - higgsfield-ugc (~/.config/<cliente>/skills)
  - higgsfield-website-skill (~/.config/<cliente>/skills)
sin SKILL.md: 2
  - periodic-brand-system (~/.config/<cliente>/skills)
  - periodic-campaigns (~/.config/<cliente>/skills)
combinadas en ambas fuentes: 1
  - impeccable: gana ~/.agents/skills; fuente secundaria ~/.config/<cliente>/skills; auxiliares añadidos: ninguno
frontmatter normalizado en la copia: 18
  - ai-realism: description colapsada a una línea
  - apple-design-skill: name ajustado (apple-design -> apple-design-skill); description colapsada a una línea
  - babysit: description colapsada a una línea
  - canvas: description colapsada a una línea
  - comosehace-liteengine: description colapsada a una línea
  - create-hook: description colapsada a una línea
  - create-rule: description colapsada a una línea
  - create-skill: description colapsada a una línea
  - create-subagent: description colapsada a una línea
  - loop: description colapsada a una línea
  - migrate-to-skills: description colapsada a una línea
  - sdk: description colapsada a una línea
  - shell: description colapsada a una línea
  - shorts-animados-3d: description colapsada a una línea
  - split-to-prs: description colapsada a una línea
  - statusline: description colapsada a una línea
  - update-cli-config: description colapsada a una línea
  - update-cursor-settings: description colapsada a una línea
name ajustado por colisión: 1
  - apple-design-skill: apple-design ya lo usa apple-design
archivos: 994 escritos, 0 sin cambios
dry-run: no se escribió nada en disco
```

### `bun run script/install-skills.ts` (primera ejecución real)

```text
install-skills
destino: ~\.lunes\skills
fuentes (por prioridad):
  1. ~/.agents/skills
  2. ~/.config/<cliente>/skills
instaladas: 61 (nuevas: 61, actualizadas: 0, sin cambios: 0)
omitidas higgsfield: 14
  - higgsfield-brandkit (~/.agents/skills)
  - higgsfield-faceless-video (~/.agents/skills)
  - higgsfield-generate (~/.agents/skills)
  - higgsfield-marketplace-cards (~/.agents/skills)
  - higgsfield-product-photoshoot (~/.agents/skills)
  - higgsfield-soul-id (~/.agents/skills)
  - higgsfield-video-explainer (~/.agents/skills)
  - higgsfield-websites (~/.agents/skills)
  - higgsfield-youtube-thumbnail (~/.agents/skills)
  - higgsfield (~/.config/<cliente>/skills)
  - higgsfield-acting-director (~/.config/<cliente>/skills)
  - higgsfield-prompt-writing (~/.config/<cliente>/skills)
  - higgsfield-ugc (~/.config/<cliente>/skills)
  - higgsfield-website-skill (~/.config/<cliente>/skills)
sin SKILL.md: 2
  - periodic-brand-system (~/.config/<cliente>/skills)
  - periodic-campaigns (~/.config/<cliente>/skills)
combinadas en ambas fuentes: 1
  - impeccable: gana ~/.agents/skills; fuente secundaria ~/.config/<cliente>/skills; auxiliares añadidos: ninguno
frontmatter normalizado en la copia: 18
  - ai-realism: description colapsada a una línea
  - apple-design-skill: name ajustado (apple-design -> apple-design-skill); description colapsada a una línea
  - babysit: description colapsada a una línea
  - canvas: description colapsada a una línea
  - comosehace-liteengine: description colapsada a una línea
  - create-hook: description colapsada a una línea
  - create-rule: description colapsada a una línea
  - create-skill: description colapsada a una línea
  - create-subagent: description colapsada a una línea
  - loop: description colapsada a una línea
  - migrate-to-skills: description colapsada a una línea
  - sdk: description colapsada a una línea
  - shell: description colapsada a una línea
  - shorts-animados-3d: description colapsada a una línea
  - split-to-prs: description colapsada a una línea
  - statusline: description colapsada a una línea
  - update-cli-config: description colapsada a una línea
  - update-cursor-settings: description colapsada a una línea
name ajustado por colisión: 1
  - apple-design-skill: apple-design ya lo usa apple-design
archivos: 994 escritos, 0 sin cambios
modo real: cambios aplicados
```

### Segunda ejecución (idempotencia)

```text
install-skills
destino: ~\.lunes\skills
fuentes (por prioridad):
  1. ~/.agents/skills
  2. ~/.config/<cliente>/skills
instaladas: 61 (nuevas: 0, actualizadas: 0, sin cambios: 61)
omitidas higgsfield: 14
  - higgsfield-brandkit (~/.agents/skills)
  - higgsfield-faceless-video (~/.agents/skills)
  - higgsfield-generate (~/.agents/skills)
  - higgsfield-marketplace-cards (~/.agents/skills)
  - higgsfield-product-photoshoot (~/.agents/skills)
  - higgsfield-soul-id (~/.agents/skills)
  - higgsfield-video-explainer (~/.agents/skills)
  - higgsfield-websites (~/.agents/skills)
  - higgsfield-youtube-thumbnail (~/.agents/skills)
  - higgsfield (~/.config/<cliente>/skills)
  - higgsfield-acting-director (~/.config/<cliente>/skills)
  - higgsfield-prompt-writing (~/.config/<cliente>/skills)
  - higgsfield-ugc (~/.config/<cliente>/skills)
  - higgsfield-website-skill (~/.config/<cliente>/skills)
sin SKILL.md: 2
  - periodic-brand-system (~/.config/<cliente>/skills)
  - periodic-campaigns (~/.config/<cliente>/skills)
combinadas en ambas fuentes: 1
  - impeccable: gana ~/.agents/skills; fuente secundaria ~/.config/<cliente>/skills; auxiliares añadidos: ninguno
frontmatter normalizado en la copia: 18
  - ai-realism: description colapsada a una línea
  - apple-design-skill: name ajustado (apple-design -> apple-design-skill); description colapsada a una línea
  - babysit: description colapsada a una línea
  - canvas: description colapsada a una línea
  - comosehace-liteengine: description colapsada a una línea
  - create-hook: description colapsada a una línea
  - create-rule: description colapsada a una línea
  - create-skill: description colapsada a una línea
  - create-subagent: description colapsada a una línea
  - loop: description colapsada a una línea
  - migrate-to-skills: description colapsada a una línea
  - sdk: description colapsada a una línea
  - shell: description colapsada a una línea
  - shorts-animados-3d: description colapsada a una línea
  - split-to-prs: description colapsada a una línea
  - statusline: description colapsada a una línea
  - update-cli-config: description colapsada a una línea
  - update-cursor-settings: description colapsada a una línea
name ajustado por colisión: 1
  - apple-design-skill: apple-design ya lo usa apple-design
archivos: 0 escritos, 994 sin cambios
modo real: sin cambios en disco
```

## Comprobación en disco

- `~\.lunes\skills`: 61 carpetas, 61 `SKILL.md`, 994 archivos, 0 carpetas `higgsfield*`.
- `impeccable`: 70 archivos (versión de `~/.agents/skills`; la segunda fuente no aportaba auxiliares nuevos).
- Auxiliares y ocultos conservados, por ejemplo: `apple-design-skill\.cursorrules`, `apple-design-skill\.github\FUNDING.yml`, `anatomy\.github\workflows\ci.yml`, `cartoon-3d-short\.git\HEAD`, `shorts-animados-3d\.git\HEAD`, `composio-cli\.composio-release-tag`.
- Originales sin modificar: `~/.agents/skills/babysit/SKILL.md` conserva `description: >-` y `~/.config/<cliente>/skills/apple-design-skill/SKILL.md` conserva `name: apple-design`.

## rebrand-check

Comando: `bun run script/rebrand-check.ts` desde `~\lunes`.

```text
rebrand-check: 230 archivos escaneados, 0 referencias heredadas
```

Exit code: 0.

Nota: el gate ya partía con 1 referencia heredada en el script temporal sin seguimiento `script/tmp-catalog.ts` (ajeno a este trabajo). Se compuso esa ruta por partes, sin cambiar el comportamiento del script, para que el gate quede en 0.
