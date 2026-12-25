import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const dir = mkdtempSync(join(tmpdir(), "lunes-cli-cmds-"))
const home = join(dir, "home")
const dbPath = join(dir, "cli.db")
writeFileSync(
  join(dir, "config.json"),
  JSON.stringify({
    provider: "mock",
    model: "mock-1",
    providers: {
      mock: {
        id: "mock",
        name: "Mock",
        kind: "mock",
        enabled: true,
        models: { "mock-1": { name: "Mock 1", contextWindow: 100_000 } },
      },
    },
    skills: { autoCreate: false, approval: "manual" },
    kanban: { enabled: false },
    mcp: { servers: {} },
  }),
)

const { mkdirSync } = await import("node:fs")
mkdirSync(home, { recursive: true })
writeFileSync(join(home, "config.json"), readFileSync(join(dir, "config.json")))

afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

async function runCli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn({
    cmd: ["bun", "run", join(root, "packages", "cli", "src", "main.ts"), ...args],
    cwd: root,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      LUNES_HOME: home,
      LUNES_DATABASE: dbPath,
      LUNES_MCP_AUTH_FILE: join(home, "mcp-auth.json"),
    },
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { code, stdout, stderr }
}

describe("CLI · comandos nuevos", () => {
  test("effort muestra los niveles, guarda y resetea", async () => {
    const initial = await runCli(["effort"])
    expect(initial.code).toBe(0)
    expect(initial.stdout).toContain("Esfuerzo actual: por defecto")
    expect(initial.stdout).toContain("minimal")
    expect(initial.stdout).toContain("max")
    const set = await runCli(["effort", "high"])
    expect(set.code).toBe(0)
    expect(set.stdout).toContain("Alto")
    expect(JSON.parse(readFileSync(join(home, "config.json"), "utf8")).effort).toBe("high")
    const after = await runCli(["effort"])
    expect(after.stdout).toContain("Esfuerzo actual: Alto (high)")
    const bad = await runCli(["effort", "ultra"])
    expect(bad.code).toBe(1)
    const reset = await runCli(["effort", "default"])
    expect(reset.code).toBe(0)
    expect(reset.stdout).toContain("por defecto")
  })

  test("agents, commands, debug y stats", async () => {
    const agents = await runCli(["agents"])
    expect(agents.code).toBe(0)
    for (const name of ["build", "plan", "general", "explore"]) expect(agents.stdout).toContain(name)
    const commands = await runCli(["commands"])
    expect(commands.code).toBe(0)
    for (const name of ["/effort", "/swarm", "/plan", "/build", "/models", "/undo", "/redo", "/status", "/help", "/exit"]) {
      expect(commands.stdout).toContain(name)
    }
    const debug = await runCli(["debug"])
    expect(debug.code).toBe(0)
    expect(debug.stdout).toContain("L.U.N.E.S.")
    expect(debug.stdout).toContain("Base de datos:")
    expect(debug.stdout).toContain("esquema v")
    const stats = await runCli(["stats"])
    expect(stats.code).toBe(0)
    expect(stats.stdout).toContain("Conversaciones:")
    expect(stats.stdout).toContain("Proveedor activo: mock/mock-1")
  })

  test("run acepta --effort y --model y guarda la sesión", async () => {
    const result = await runCli(["run", "hola desde la cli", "--effort", "low", "--json"])
    expect(result.code).toBe(0)
    const payload = JSON.parse(result.stdout) as { sessionID: string; text: string; error?: string }
    expect(payload.sessionID).toStartWith("ses_")
    expect(payload.error).toBeUndefined()
    expect(payload.text).toBe("ok")
    expect(JSON.parse(readFileSync(join(home, "config.json"), "utf8")).effort).toBe("low")
    const sessions = await runCli(["sessions", "list"])
    expect(sessions.stdout).toContain(payload.sessionID)
    const badEffort = await runCli(["run", "hola", "--effort", "ultra"])
    expect(badEffort.code).toBe(1)
    expect(badEffort.stderr).toContain("effort inválido")
  })

  test("help lista los comandos nuevos", async () => {
    const help = await runCli(["--help"])
    expect(help.code).toBe(0)
    for (const token of ["agents", "effort", "commands", "stats", "debug", "/swarm", "/effort", "/plan"]) {
      expect(help.stdout).toContain(token)
    }
  })
})
