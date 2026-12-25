/**
 * Skill learning: detect repeated successful workflows, draft a SKILL.md,
 * validate it, version it and register it for reuse.
 */
import type { Database } from "bun:sqlite"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { EventBus, Skill, ToolRegistry } from "@lunes/core"
import { SkillStore, contentHash, id, now, parseFrontmatter, queryAll, queryOne, run, slugify, tokenizeForSkills } from "@lunes/core"

export interface Turn {
  prompt: string
  tools: string[]
  success: boolean
  messageIDs?: string[]
}

export interface SkillCandidate {
  name: string
  description: string
  trigger: string
  tools: string[]
  steps: string[]
  examples: string[]
  confidence: number
  occurrences: number
}

const TOOL_STEPS: Record<string, string> = {
  read: "Lee los archivos relevantes con `read`",
  glob: "Localiza archivos con `glob`",
  grep: "Busca símbolos o texto con `grep`",
  list: "Inspecciona el directorio con `list`",
  write: "Crea el archivo con `write`",
  edit: "Aplica el cambio con `edit`",
  patch: "Aplica el diff con `patch`",
  bash: "Verifica el resultado con `bash` (tests o compilación)",
  webfetch: "Consulta la fuente con `webfetch`",
  task: "Delega la exploración con `task`",
}

function skillTokens(text: string): Set<string> {
  return new Set(tokenizeForSkills(text))
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let intersection = 0
  for (const token of a) if (b.has(token)) intersection++
  return intersection / (a.size + b.size - intersection)
}

/** Cluster similar turns and emit one candidate per repeated successful cluster. */
export function detectCandidates(turns: Turn[], minOccurrences = 2): SkillCandidate[] {
  const clusters: Turn[][] = []
  for (const turn of turns) {
    const tokens = skillTokens(turn.prompt)
    const cluster = clusters.find((group) => jaccard(skillTokens(group[0]!.prompt), tokens) >= 0.45)
    if (cluster) cluster.push(turn)
    else clusters.push([turn])
  }

  const candidates: SkillCandidate[] = []
  for (const cluster of clusters) {
    const successful = cluster.filter((turn) => turn.success && turn.tools.length > 0)
    if (successful.length < minOccurrences) continue

    const toolCounts = new Map<string, number>()
    for (const turn of successful) for (const tool of turn.tools) toolCounts.set(tool, (toolCounts.get(tool) ?? 0) + 1)
    const tools = [...toolCounts.entries()].sort((a, b) => b[1] - a[1]).map(([tool]) => tool)

    const frequencies = new Map<string, number>()
    for (const turn of successful) for (const token of skillTokens(turn.prompt)) frequencies.set(token, (frequencies.get(token) ?? 0) + 1)
    const keywords = [...frequencies.entries()]
      .filter(([, count]) => count >= Math.max(2, Math.ceil(successful.length / 2)))
      .sort((a, b) => b[1] - a[1])
      .map(([token]) => token)
      .slice(0, 3)
    const name = slugify(keywords.join("-") || successful[0]!.prompt.slice(0, 30)) || "tarea-aprendida"
    const trigger = successful[0]!.prompt.split(/\r?\n/)[0]!.slice(0, 140)
    const successRate = successful.length / cluster.length
    candidates.push({
      name,
      description: `Automatiza tareas del tipo "${trigger}" a partir de ${successful.length} ejecuciones exitosas.`,
      trigger,
      tools,
      steps: tools.map((tool) => TOOL_STEPS[tool] ?? `Usa \`${tool}\``).concat("Resume el resultado al usuario y deja constancia de la verificación."),
      examples: successful.slice(0, 2).map((turn) => turn.prompt.slice(0, 180)),
      confidence: Math.min(0.95, 0.5 + 0.1 * successful.length + 0.2 * successRate),
      occurrences: successful.length,
    })
  }
  return candidates.sort((a, b) => b.confidence - a.confidence)
}

export function draftSkill(candidate: SkillCandidate): string {
  return `---
name: ${candidate.name}
description: ${candidate.description.replace(/\n/g, " ")}
allowed-tools: [${candidate.tools.join(", ")}]
metadata:
  origin: auto
  confidence: ${candidate.confidence.toFixed(2)}
  occurrences: ${candidate.occurrences}
---
# ${candidate.name.replace(/-/g, " ")}

## Cuándo usarla
Cuando el usuario pida algo equivalente a: "${candidate.trigger}".
Detectada automáticamente tras ${candidate.occurrences} tareas similares resueltas con éxito.

## Pasos
${candidate.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")}

## Herramientas
${candidate.tools.map((tool) => `- \`${tool}\``).join("\n")}

## Ejemplos
${candidate.examples.map((example) => `- ${example}`).join("\n")}

## Verificación
- Comprueba el resultado antes de responder.
- Si la tarea falla, explica el error y no repitas el mismo comando a ciegas.
`
}

export interface DraftValidation {
  ok: boolean
  errors: string[]
  name?: string
  description?: string
  tools: string[]
}

/** Static sandbox validation: structure, limits and tool availability. */
export function validateDraft(draft: string, availableTools: Set<string>): DraftValidation {
  const errors: string[] = []
  const parsed = parseFrontmatter(draft)
  const name = String(parsed.frontmatter.name ?? "").trim()
  const description = String(parsed.frontmatter.description ?? "").trim()
  const tools = (parsed.frontmatter["allowed-tools"] as string[] | undefined) ?? []
  if (!name) errors.push("falta name")
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(name)) errors.push("name debe ser slug (a-z0-9-)")
  if (!description) errors.push("falta description")
  if (description.length > 240) errors.push("description excede 240 caracteres")
  if (!/## Pasos/.test(parsed.body)) errors.push("falta la sección ## Pasos")
  if (parsed.body.length > 12_000) errors.push("borrador demasiado largo (>12000)")
  for (const tool of tools) if (!availableTools.has(tool)) errors.push(`herramienta desconocida: ${tool}`)
  return { ok: errors.length === 0, errors, name, description, tools }
}

export interface Proposal {
  id: string
  name: string
  description: string
  draft: string
  status: "pending" | "approved" | "rejected" | "superseded"
  confidence: number
  evidence: { occurrences: number; tools: string[]; messageIDs?: string[] }
  createdAt: number
  updatedAt: number
}

interface ProposalRow {
  id: string
  name: string
  description: string
  draft: string
  status: Proposal["status"]
  confidence: number
  evidence: string
  created_at: number
  updated_at: number
}

function mapProposal(row: ProposalRow): Proposal {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    draft: row.draft,
    status: row.status,
    confidence: row.confidence,
    evidence: JSON.parse(row.evidence || "{}"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export interface CuratorOptions {
  db: Database
  store: SkillStore
  registry: ToolRegistry
  skillsDir: string
  approval: "auto" | "manual"
  minOccurrences: number
  maxDraftsPerRun?: number
  bus?: EventBus
}

export class AutoSkillCurator {
  constructor(private readonly options: CuratorOptions) {}

  /** Record a turn as a learning signal and maybe turn it into a proposal. */
  observe(info: { sessionID: string; prompt: string; response: string; messages: Array<{ role: string; parts: Array<{ type: string; isError?: boolean }> }> }): Proposal | Skill | undefined {
    const tools = info.messages
      .filter((message) => message.role === "assistant")
      .flatMap((message) => message.parts.filter((part) => part.type === "tool_call").map((part) => (part as { name?: string }).name ?? "unknown"))
    const failed = info.messages.some((message) => message.parts.some((part) => part.type === "tool_result" && part.isError))
    const success = !failed
    run(
      this.options.db,
      "INSERT INTO skill_signals(id, session_id, prompt, tools, success, created_at) VALUES(?,?,?,?,?,?)",
      id("sig"),
      info.sessionID,
      info.prompt,
      JSON.stringify(tools),
      success ? 1 : 0,
      now(),
    )
    return this.process(info.sessionID)
  }

  /** Run detection over the recent signals of all sessions (cross-session learning). */
  process(sessionID: string): Proposal | Skill | undefined {
    void sessionID
    const rows = queryAll<{ prompt: string; tools: string; success: number }>(
      this.options.db,
      "SELECT prompt, tools, success FROM skill_signals ORDER BY created_at DESC, rowid DESC LIMIT 200",
    )
    const turns: Turn[] = rows.map((row) => ({ prompt: row.prompt, tools: JSON.parse(row.tools), success: row.success === 1 })).reverse()
    const candidates = detectCandidates(turns, this.options.minOccurrences)
    const availableTools = new Set(this.options.registry.list().map((tool) => tool.id))
    let created: Proposal | Skill | undefined
    let drafts = 0
    for (const candidate of candidates) {
      if (drafts >= (this.options.maxDraftsPerRun ?? 2)) break
      if (this.isDuplicate(candidate)) continue
      const draft = draftSkill(candidate)
      const validation = validateDraft(draft, availableTools)
      if (!validation.ok) continue
      const proposal = this.insertProposal(candidate, draft)
      drafts++
      this.options.bus?.emit("autoskill.proposal", { proposal })
      if (this.options.approval === "auto") {
        created = this.approve(proposal.id)
      } else {
        created = proposal
      }
    }
    return created
  }

  private isDuplicate(candidate: SkillCandidate): boolean {
    const existingSkill = this.options.store.byName(candidate.name)
    if (existingSkill) return true
    const pending = this.listProposals("pending")
    const candidateTokens = skillTokens(candidate.description)
    return pending.some((proposal) => jaccard(skillTokens(proposal.description), candidateTokens) > 0.7)
  }

  private insertProposal(candidate: SkillCandidate, draft: string): Proposal {
    const timestamp = now()
    const proposalID = id("skp")
    run(
      this.options.db,
      `INSERT INTO skill_proposals(id, name, description, draft, status, confidence, evidence, created_at, updated_at)
       VALUES(?,?,?,?, 'pending', ?, ?, ?, ?)`,
      proposalID,
      candidate.name,
      candidate.description,
      draft,
      candidate.confidence,
      JSON.stringify({ occurrences: candidate.occurrences, tools: candidate.tools }),
      timestamp,
      timestamp,
    )
    return this.getProposal(proposalID)!
  }

  getProposal(proposalID: string): Proposal | undefined {
    const row = queryOne<ProposalRow>(this.options.db, "SELECT * FROM skill_proposals WHERE id = ?", proposalID)
    return row ? mapProposal(row) : undefined
  }

  listProposals(status?: Proposal["status"]): Proposal[] {
    const rows = queryAll<ProposalRow>(
      this.options.db,
      `SELECT * FROM skill_proposals ${status ? "WHERE status = ?" : ""} ORDER BY created_at DESC LIMIT 100`,
      ...(status ? [status] : []),
    )
    return rows.map(mapProposal)
  }

  approve(proposalID: string): Skill {
    const proposal = this.getProposal(proposalID)
    if (!proposal) throw new Error(`Propuesta inexistente: ${proposalID}`)
    if (proposal.status === "approved") {
      const existing = this.options.store.byName(proposal.name)
      if (existing) return existing
    }
    const validation = validateDraft(proposal.draft, new Set(this.options.registry.list().map((tool) => tool.id)))
    if (!validation.ok) throw new Error(`Borrador inválido: ${validation.errors.join("; ")}`)
    const skill = this.options.store.upsert({
      name: proposal.name,
      description: proposal.description,
      content: proposal.draft,
      scope: "auto",
      status: "active",
    })
    const dir = join(this.options.skillsDir, proposal.name)
    mkdirSync(dir, { recursive: true })
    const path = join(dir, "SKILL.md")
    writeFileSync(path, proposal.draft, "utf8")
    run(this.options.db, "UPDATE skill_proposals SET status = 'approved', updated_at = ? WHERE id = ?", now(), proposalID)
    this.options.bus?.emit("autoskill.approved", { proposalID, skill })
    return { ...skill, path }
  }

  reject(proposalID: string): void {
    run(this.options.db, "UPDATE skill_proposals SET status = 'rejected', updated_at = ? WHERE id = ?", now(), proposalID)
  }

  stats(): { signals: number; pending: number; approved: number } {
    const count = (sql: string) => Number((queryOne<{ n: number }>(this.options.db, sql) ?? { n: 0 }).n)
    return {
      signals: count("SELECT COUNT(*) AS n FROM skill_signals"),
      pending: count("SELECT COUNT(*) AS n FROM skill_proposals WHERE status = 'pending'"),
      approved: count("SELECT COUNT(*) AS n FROM skill_proposals WHERE status = 'approved'"),
    }
  }
}

export function proposalHash(proposal: Proposal): string {
  return contentHash(proposal.draft)
}
