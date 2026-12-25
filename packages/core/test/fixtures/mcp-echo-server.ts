#!/usr/bin/env bun
/**
 * Minimal MCP stdio server used by the integration tests: echoes back tools,
 * exposes one "echo" tool and one prompt.
 */
let extraTool = false
let buffer = ""
const decoder = new TextDecoder()
export {}

// Watchdog: si el proceso padre desaparece, el fixture se cierra solo.
const parentPid = process.ppid
if (parentPid > 0) {
  setInterval(() => {
    try {
      process.kill(parentPid, 0)
    } catch {
      process.exit(0)
    }
  }, 2000)
}

function send(message: Record<string, unknown>) {
  process.stdout.write(JSON.stringify(message) + "\n")
}

function handle(message: { id?: number; method?: string; params?: any }) {
  if (message.id === undefined) return // notification
  switch (message.method) {
    case "initialize":
      return send({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          protocolVersion: "2025-06-18",
          capabilities: { tools: {}, prompts: {} },
          serverInfo: { name: "fixture-mcp", version: "1.0.0" },
        },
      })
    case "tools/list":
      return send({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          tools: [
            {
              name: "echo",
              description: "Devuelve el texto recibido.",
              inputSchema: {
                type: "object",
                properties: { text: { type: "string" } },
                required: ["text"],
              },
            },
            {
              name: "add_tool",
              description: "Añade la herramienta extra y notifica el cambio.",
              inputSchema: { type: "object", properties: {} },
            },
            ...(extraTool
              ? [
                  {
                    name: "extra",
                    description: "Herramienta añadida en caliente.",
                    inputSchema: { type: "object", properties: {} },
                  },
                ]
              : []),
          ],
        },
      })
    case "tools/call":
      if (message.params?.name === "add_tool") {
        extraTool = true
        // Notificación servidor → cliente (sin id) tras responder.
        send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })
        return send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "herramienta extra añadida" }] } })
      }
      return send({
        jsonrpc: "2.0",
        id: message.id,
        result: { content: [{ type: "text", text: `echo: ${message.params?.arguments?.text ?? ""}` }] },
      })
    case "resources/list":
      return send({ jsonrpc: "2.0", id: message.id, result: { resources: [] } })
    case "prompts/list":
      return send({
        jsonrpc: "2.0",
        id: message.id,
        result: { prompts: [{ name: "saludo", description: "Saluda" }] },
      })
    default:
      return send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "método no soportado" } })
  }
}

for await (const chunk of process.stdin as any) {
  buffer += decoder.decode(chunk, { stream: true })
  let newline: number
  while ((newline = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, newline).trim()
    buffer = buffer.slice(newline + 1)
    if (!line) continue
    try {
      handle(JSON.parse(line))
    } catch {
      // ignore malformed input
    }
  }
}
