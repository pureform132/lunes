/** Tiny typed router shared by the HTTP server and the OpenAPI generator. */
import type { LunesApp } from "@lunes/app"

export interface RouteContext {
  req: Request
  url: URL
  params: Record<string, string>
  body: <T = Record<string, unknown>>() => Promise<T>
  app: LunesApp
}

export interface RouteDefinition {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  path: string
  summary: string
  tags?: string[]
  handler: (ctx: RouteContext) => unknown | Promise<unknown>
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  })
}

export function errorResponse(message: string, status = 400): Response {
  return json({ error: message }, status)
}

/** Thrown by handlers; the server maps it to an HTTP response. */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
    this.name = "HttpError"
  }
}

export function matchRoute(
  route: RouteDefinition,
  method: string,
  pathname: string,
): Record<string, string> | undefined {
  if (route.method !== method) return undefined
  const routeSegments = route.path.split("/").filter(Boolean)
  const pathSegments = pathname.split("/").filter(Boolean)
  if (routeSegments.length !== pathSegments.length) return undefined
  const params: Record<string, string> = {}
  for (let i = 0; i < routeSegments.length; i++) {
    const expected = routeSegments[i]!
    const actual = pathSegments[i]!
    if (expected.startsWith(":")) {
      params[expected.slice(1)] = decodeURIComponent(actual)
      continue
    }
    if (expected !== actual) return undefined
  }
  return params
}

export function openapi(routes: RouteDefinition[], info: { title: string; version: string; description?: string }) {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const route of routes) {
    const path = route.path.replace(/:([A-Za-z_]+)/g, "{$1}")
    paths[path] ??= {}
    paths[path]![route.method.toLowerCase()] = {
      summary: route.summary,
      tags: route.tags ?? [route.path.split("/")[2] ?? "general"],
      parameters: [...route.path.matchAll(/:([A-Za-z_]+)/g)].map((match) => ({
        name: match[1],
        in: "path",
        required: true,
        schema: { type: "string" },
      })),
      responses: {
        "200": { description: "OK" },
        "400": { description: "Petición inválida" },
        "404": { description: "No encontrado" },
      },
    }
  }
  return {
    openapi: "3.1.0",
    info: { title: info.title, version: info.version, description: info.description },
    paths,
  }
}
