/** HTTP server factory: routing, auth, CORS, OpenAPI and SSE. */
import type { LunesApp } from "@lunes/app"
import { ApprovalBroker, QuestionBroker, RunManager } from "./state"
import { createRoutes } from "./routes"
import { HttpError, json, matchRoute, openapi } from "./router"

export const LUNES_VERSION = "0.1.0"

export interface LunesServerOptions {
  port?: number
  hostname?: string
  password?: string
  version?: string
  runs?: RunManager
  approvals?: ApprovalBroker
  questions?: QuestionBroker
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? ""
  const allowed = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || origin === "null"
  return {
    ...(allowed ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Lunes-Token",
    "Access-Control-Max-Age": "600",
  }
}

function withCors(response: Response, request: Request): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(corsHeaders(request))) headers.set(key, value)
  return new Response(response.body, { status: response.status, headers })
}

function authorized(request: Request, url: URL, password?: string): boolean {
  if (!password) return true
  if (url.pathname === "/api/health") return true
  const header = request.headers.get("x-lunes-token") ?? ""
  const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "")
  return header === password || bearer === password
}

export function createLunesServer(app: LunesApp, options: LunesServerOptions = {}) {
  const startedAt = Date.now()
  const version = options.version ?? LUNES_VERSION
  const runs = options.runs ?? new RunManager(app.bus)
  const approvals = options.approvals ?? new ApprovalBroker(app.bus)
  const questions = options.questions ?? new QuestionBroker(app.bus)
  const routes = createRoutes({ runs, approvals, questions, startedAt, version })
  const spec = openapi(routes, {
    title: "L.U.N.E.S. API",
    version,
    description: "API HTTP del agente de escritorio L.U.N.E.S. (sesiones, chat, memoria, skills, kanban, adia, MCP).",
  })

  const server = Bun.serve({
    port: options.port ?? app.config.server.port,
    hostname: options.hostname ?? app.config.server.hostname,
    idleTimeout: 120,
    async fetch(request) {
      const url = new URL(request.url)
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) })
      if (!authorized(request, url, options.password ?? app.config.server.password)) {
        return withCors(json({ error: "No autorizado: falta X-Lunes-Token" }, 401), request)
      }
      if (url.pathname === "/openapi.json") return withCors(json(spec), request)
      for (const route of routes) {
        const params = matchRoute(route, request.method, url.pathname)
        if (!params) continue
        try {
          const body = async <T = Record<string, unknown>>(): Promise<T> => {
            try {
              return (await request.json()) as T
            } catch {
              throw new HttpError("Cuerpo JSON inválido")
            }
          }
          const result = await route.handler({ req: request, url, params, body, app })
          const response = result instanceof Response ? result : json(result)
          return withCors(response, request)
        } catch (error) {
          const status = error instanceof HttpError ? error.status : 500
          const message = error instanceof Error ? error.message : String(error)
          return withCors(json({ error: message }, status), request)
        }
      }
      return withCors(json({ error: `Ruta no encontrada: ${request.method} ${url.pathname}` }, 404), request)
    },
  })

  return {
    server,
    routes,
    spec,
    runs,
    approvals,
    questions,
    url: `http://${server.hostname}:${server.port}`,
    stop: () => server.stop(true),
  }
}

export type LunesServer = ReturnType<typeof createLunesServer>
