/** Git integration: status, diff, log, branches and worktrees. */
import { truncate } from "./util"

export interface VcsResult {
  ok: boolean
  exitCode: number
  output: string
}

export interface VcsFileChange {
  status: string
  path: string
}

export interface VcsStatus {
  isRepo: boolean
  branch?: string
  head?: string
  dirty?: boolean
  ahead?: number
  behind?: number
  files: VcsFileChange[]
  error?: string
}

export interface VcsLogEntry {
  hash: string
  subject: string
  author?: string
  date?: string
}

export interface VcsBranch {
  name: string
  current: boolean
}

export interface VcsWorktree {
  path: string
  head?: string
  branch?: string
}

const BRANCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/

export function isValidBranchName(name: string): boolean {
  return BRANCH_NAME.test(name) && !name.includes("..") && !name.endsWith("/") && !name.endsWith(".lock")
}

/** Run a git command in `directory` without interactive prompts. */
export function git(directory: string, args: string[], timeoutMs = 30_000): VcsResult {
  try {
    const proc = Bun.spawnSync({
      cmd: ["git", ...args],
      cwd: directory,
      stdout: "pipe",
      stderr: "pipe",
      timeout: timeoutMs,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat" },
    })
    const stdout = proc.stdout.toString()
    const stderr = proc.stderr.toString()
    return {
      ok: proc.exitCode === 0,
      exitCode: proc.exitCode ?? -1,
      // trimEnd (not trim): porcelain status relies on a leading space.
      output: `${stdout}${stderr}`.trimEnd(),
    }
  } catch (error) {
    return { ok: false, exitCode: -1, output: `git no disponible: ${error instanceof Error ? error.message : String(error)}` }
  }
}

export function isGitRepo(directory: string): boolean {
  const result = git(directory, ["rev-parse", "--is-inside-work-tree"])
  return result.ok && result.output.trim() === "true"
}

export function vcsStatus(directory: string): VcsStatus {
  if (!isGitRepo(directory)) return { isRepo: false, files: [], error: "El directorio no es un repositorio git" }
  const branch = git(directory, ["rev-parse", "--abbrev-ref", "HEAD"]).output.trim()
  const head = git(directory, ["rev-parse", "--short", "HEAD"]).output.trim()
  const porcelain = git(directory, ["status", "--porcelain=v1"]).output
  const files: VcsFileChange[] = porcelain
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => ({ status: line.slice(0, 2).trim(), path: line.slice(3) }))
  let ahead: number | undefined
  let behind: number | undefined
  const ab = git(directory, ["rev-list", "--left-right", "--count", "@{upstream}...HEAD"])
  if (ab.ok) {
    const [left, right] = ab.output.trim().split(/\s+/).map(Number)
    behind = Number.isFinite(left) ? left : undefined
    ahead = Number.isFinite(right) ? right : undefined
  }
  return { isRepo: true, branch, head, dirty: files.length > 0, ahead, behind, files }
}

export function vcsDiff(directory: string, options: { path?: string; staged?: boolean; maxChars?: number } = {}): string {
  if (!isGitRepo(directory)) return "El directorio no es un repositorio git"
  const args = ["diff", "--no-color"]
  if (options.staged) args.push("--staged")
  if (options.path) args.push("--", options.path)
  const result = git(directory, args)
  if (!result.ok) return result.output || "git diff falló"
  return truncate(result.output, options.maxChars ?? 60_000)
}

export function vcsLog(directory: string, limit = 10): VcsLogEntry[] {
  if (!isGitRepo(directory)) return []
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)))
  const result = git(directory, ["log", `-n${safeLimit}`, "--format=%h%x1f%s%x1f%an%x1f%ad", "--date=short"])
  if (!result.ok) return []
  return result.output
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [hash, subject, author, date] = line.split("\x1f")
      return { hash: hash ?? "", subject: subject ?? "", author, date }
    })
}

export function vcsBranches(directory: string): VcsBranch[] {
  if (!isGitRepo(directory)) return []
  // `git branch --format` does not expand %x1f; a literal pipe is used instead.
  const result = git(directory, ["branch", "--format=%(HEAD)|%(refname:short)"])
  if (!result.ok) return []
  return result.output
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [mark, name] = line.split("|")
      return { name: name ?? "", current: mark === "*" }
    })
}

export function vcsCreateBranch(directory: string, name: string, checkout = true): VcsResult {
  if (!isGitRepo(directory)) return { ok: false, exitCode: -1, output: "El directorio no es un repositorio git" }
  if (!isValidBranchName(name)) return { ok: false, exitCode: -1, output: `Nombre de rama inválido: ${name}` }
  return git(directory, checkout ? ["checkout", "-b", name] : ["branch", name])
}

export function vcsCheckout(directory: string, name: string): VcsResult {
  if (!isGitRepo(directory)) return { ok: false, exitCode: -1, output: "El directorio no es un repositorio git" }
  if (!isValidBranchName(name)) return { ok: false, exitCode: -1, output: `Nombre de rama inválido: ${name}` }
  return git(directory, ["checkout", name])
}

export function vcsWorktrees(directory: string): VcsWorktree[] {
  if (!isGitRepo(directory)) return []
  const result = git(directory, ["worktree", "list", "--porcelain"])
  if (!result.ok) return []
  const worktrees: VcsWorktree[] = []
  let current: VcsWorktree | undefined
  for (const line of result.output.split(/\r?\n/)) {
    if (line.startsWith("worktree ")) {
      if (current) worktrees.push(current)
      current = { path: line.slice(9).trim() }
    } else if (line.startsWith("HEAD ") && current) {
      current.head = line.slice(5).trim()
    } else if (line.startsWith("branch ") && current) {
      current.branch = line.slice(7).trim().replace(/^refs\/heads\//, "")
    }
  }
  if (current) worktrees.push(current)
  return worktrees
}

export function vcsWorktreeAdd(
  directory: string,
  path: string,
  options: { branch?: string; createBranch?: boolean } = {},
): VcsResult {
  if (!isGitRepo(directory)) return { ok: false, exitCode: -1, output: "El directorio no es un repositorio git" }
  if (!path?.trim()) return { ok: false, exitCode: -1, output: "Falta la ruta del worktree" }
  const args = ["worktree", "add"]
  if (options.createBranch) {
    if (!options.branch || !isValidBranchName(options.branch)) return { ok: false, exitCode: -1, output: "Falta un nombre de rama válido para crear el worktree" }
    args.push("-b", options.branch, path)
  } else if (options.branch) {
    if (!isValidBranchName(options.branch)) return { ok: false, exitCode: -1, output: `Nombre de rama inválido: ${options.branch}` }
    args.push(path, options.branch)
  } else {
    args.push(path)
  }
  return git(directory, args, 120_000)
}

export function vcsWorktreeRemove(directory: string, path: string, force = false): VcsResult {
  if (!isGitRepo(directory)) return { ok: false, exitCode: -1, output: "El directorio no es un repositorio git" }
  if (!path?.trim()) return { ok: false, exitCode: -1, output: "Falta la ruta del worktree" }
  return git(directory, ["worktree", "remove", ...(force ? ["--force"] : []), path], 60_000)
}
