import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const cleanups: Array<() => void> = []

afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

async function startFixture(): Promise<string> {
  const proc = Bun.spawn({
    cmd: ["bun", "run", join(root, "packages", "core", "test", "fixtures", "oauth-mcp-server.ts")],
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  })
  cleanups.push(() => {
    proc.kill()
  })
  const reader = proc.stdout.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const line = buffer.split(/\r?\n/).find((entry) => /^http:\/\/127\.0\.0\.1:\d+/.test(entry.trim()))
    if (line) return line.trim()
  }
  throw new Error("el fixture OAuth no anunció su URL")
}

function runCli(args: string[], env: Record<string, string>) {
  const proc = Bun.spawn({
    cmd: ["bun", "run", join(root, "packages", "cli", "src", "main.ts"), ...args],
    cwd: root,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ...env },
  })
  return proc
}

function collect(proc: ReturnType<typeof runCli>) {
  const reader = proc.stdout.getReader()
  const decoder = new TextDecoder()
  let text = ""
  let resolveUrl: (url: string) => void = () => {}
  const urlPromise = new Promise<string>((resolve) => {
    resolveUrl = resolve
  })
  const pump = (async () => {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) {
        text += decoder.decode(value, { stream: true })
        const match = /https?:\/\/\S+/.exec(text)
        if (match) resolveUrl(match[0])
      }
    }
    return text
  })()
  return { urlPromise, pump }
}

describe("CLI lunes mcp login / logout (E2E)", () => {
  test("inicia sesión OAuth con el fixture, registra herramientas y hace logout", async () => {
    const fixtureURL = await startFixture()
    const dir = mkdtempSync(join(tmpdir(), "lunes-cli-login-"))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
    const authFile = join(dir, "mcp-auth.json")
    const config = {
      provider: "mock",
      model: "mock-1",
      providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
      mcp: {
        servers: {
          remoto: { type: "remote", url: `${fixtureURL}/mcp`, oauth: { port: 18990 } },
        },
      },
      skills: { autoCreate: false },
      kanban: { enabled: false },
    }
    await Bun.write(join(dir, "config.json"), JSON.stringify(config, null, 2))
    const env = {
      LUNES_HOME: dir,
      LUNES_DATABASE: join(dir, "lunes.db"),
      LUNES_MCP_AUTH_FILE: authFile,
      LUNES_NO_BROWSER: "1",
    }

    const proc = runCli(["mcp", "login", "remoto"], env)
    const { urlPromise, pump } = collect(proc)
    const url = await Promise.race([
      urlPromise,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("no se imprimió la URL de autorización")), 30_000)),
    ])
    expect(url).toContain("code_challenge=")
    expect(url).toContain("client_id=lunes-cli-client")

    // Simula el navegador: sigue el redirect del proveedor hasta el callback local.
    const callbackResponse = await fetch(url, { redirect: "follow" })
    expect(callbackResponse.status).toBe(200)
    expect(await callbackResponse.text()).toContain("Autorización completada")

    const exitCode = await proc.exited
    const fullOutput = await pump
    const stderr = await new Response(proc.stderr).text()
    const combined = fullOutput + stderr
    expect(exitCode).toBe(0)
    expect(combined).toContain("Sesión iniciada para remoto")
    expect(combined).toContain('"status": "connected"')
    expect(combined).toContain('"ping"')

    const stored = JSON.parse(await Bun.file(authFile).text()) as Record<string, { accessToken: string }>
    expect(stored.remoto?.accessToken).toMatch(/^access-/)

    // Logout
    const logout = runCli(["mcp", "logout", "remoto"], env)
    const logoutCode = await logout.exited
    const logoutOut = (await new Response(logout.stdout).text()) + (await new Response(logout.stderr).text())
    expect(logoutCode).toBe(0)
    expect(logoutOut).toContain("tokens eliminados: true")
    const after = JSON.parse(await Bun.file(authFile).text()) as Record<string, unknown>
    expect(after.remoto).toBeUndefined()
  }, 90_000)
})
