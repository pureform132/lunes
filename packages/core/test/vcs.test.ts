import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  git,
  isGitRepo,
  isValidBranchName,
  vcsBranches,
  vcsCheckout,
  vcsCreateBranch,
  vcsDiff,
  vcsLog,
  vcsStatus,
  vcsWorktreeAdd,
  vcsWorktreeRemove,
  vcsWorktrees,
} from "../src"

setDefaultTimeout(30_000)

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function tempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "lunes-vcs-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  expect(git(dir, ["init", "-q"]).ok).toBe(true)
  git(dir, ["config", "user.email", "lunes@test.local"])
  git(dir, ["config", "user.name", "L.U.N.E.S."])
  writeFileSync(join(dir, "a.txt"), "hola\n")
  git(dir, ["add", "."])
  expect(git(dir, ["commit", "-q", "-m", "inicial"]).ok).toBe(true)
  return dir
}

describe("vcs (git)", () => {
  test("detecta repositorio, estado limpio y sucio, diff y log", () => {
    const empty = mkdtempSync(join(tmpdir(), "lunes-vcs-empty-"))
    cleanups.push(() => rmSync(empty, { recursive: true, force: true }))
    expect(isGitRepo(empty)).toBe(false)
    expect(vcsStatus(empty).isRepo).toBe(false)

    const dir = tempRepo()
    const clean = vcsStatus(dir)
    expect(clean.isRepo).toBe(true)
    expect(clean.dirty).toBe(false)
    expect(clean.files).toEqual([])
    expect(clean.head).toMatch(/^[0-9a-f]{7,}$/)
    expect(clean.branch).toBeTruthy()

    writeFileSync(join(dir, "a.txt"), "hola\nmundo\n")
    writeFileSync(join(dir, "nuevo.txt"), "nuevo")
    const dirty = vcsStatus(dir)
    expect(dirty.dirty).toBe(true)
    expect(dirty.files.map((file) => file.path).sort()).toEqual(["a.txt", "nuevo.txt"])
    expect(vcsDiff(dir)).toContain("+mundo")
    expect(vcsDiff(dir, { path: "a.txt" })).toContain("+mundo")
    const log = vcsLog(dir)
    expect(log).toHaveLength(1)
    expect(log[0]!.subject).toBe("inicial")
  })

  test("ramas: listar, crear, cambiar y validar nombres", () => {
    const dir = tempRepo()
    const current = vcsBranches(dir).find((branch) => branch.current)!
    expect(current.name).toBeTruthy()

    const created = vcsCreateBranch(dir, "lunes-rama")
    expect(created.ok).toBe(true)
    expect(vcsStatus(dir).branch).toBe("lunes-rama")
    expect(vcsBranches(dir).find((branch) => branch.name === "lunes-rama")?.current).toBe(true)

    const back = vcsCheckout(dir, current.name)
    expect(back.ok).toBe(true)
    expect(vcsStatus(dir).branch).toBe(current.name)
    expect(vcsBranches(dir).map((branch) => branch.name)).toContain("lunes-rama")

    expect(isValidBranchName("ok-rama")).toBe(true)
    expect(isValidBranchName("mal nombre")).toBe(false)
    expect(isValidBranchName("a..b")).toBe(false)
    expect(vcsCreateBranch(dir, "mal nombre").ok).toBe(false)
  })

  test("worktrees: crear, listar y eliminar", () => {
    const dir = tempRepo()
    const worktreePath = join(dir, "..", `lunes-wt-${Date.now()}`)
    const added = vcsWorktreeAdd(dir, worktreePath, { branch: "wt-rama", createBranch: true })
    expect(added.ok).toBe(true)
    const normalized = (value: string) => {
      try {
        return realpathSync.native(value).replace(/\\/g, "/").toLowerCase()
      } catch {
        return value.replace(/\\/g, "/").toLowerCase()
      }
    }
    const list = vcsWorktrees(dir)
    expect(list.some((worktree) => normalized(worktree.path) === normalized(worktreePath))).toBe(true)
    expect(list.some((worktree) => worktree.branch === "wt-rama")).toBe(true)

    const removed = vcsWorktreeRemove(dir, worktreePath)
    expect(removed.ok).toBe(true)
    expect(vcsWorktrees(dir).some((worktree) => worktree.branch === "wt-rama")).toBe(false)
  })
})
