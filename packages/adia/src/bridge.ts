/** One facade over aida's REST API and its JSON-RPC gateway, plus agent tools. */
import type { ToolDefinition, ToolResult } from "@lunes/core"
import { truncate } from "@lunes/core"
import { AIDA_OPERATIONS, operationByID } from "./manifest"
import { AidaError, AidaRestClient } from "./client"
import { AidaGatewayClient } from "./gateway"

export interface AidaBridgeOptions {
  baseURL: string
  token?: string
  timeoutMs?: number
  gatewayURL?: string
}

export class AidaBridge {
  readonly rest: AidaRestClient
  readonly gateway: AidaGatewayClient

  constructor(options: AidaBridgeOptions) {
    this.rest = new AidaRestClient({ baseURL: options.baseURL, token: options.token, timeoutMs: options.timeoutMs })
    const wsURL = options.gatewayURL ?? `${options.baseURL.replace(/^http/i, "ws").replace(/\/+$/, "")}/api/ws`
    this.gateway = new AidaGatewayClient({ url: wsURL, token: options.token, timeoutMs: options.timeoutMs })
  }

  async invoke(operationID: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const operation = operationByID(operationID)
    if (!operation) throw new AidaError(`Operación desconocida: ${operationID}`)
    if (operation.transport === "rpc") {
      if (!this.gateway.connected) await this.gateway.connect()
      return this.gateway.call(operation.rpcMethod!, params)
    }
    return this.rest.invoke(operation, params)
  }

  async status(): Promise<{ rest: { ok: boolean; body: unknown }; gateway: { connected: boolean } }> {
    return { rest: await this.rest.health(), gateway: { connected: this.gateway.connected } }
  }

  async connectGateway(): Promise<void> {
    await this.gateway.connect()
  }

  close(): void {
    this.gateway.close()
  }
}

function operationDoc(operationID: string): string {
  const operation = operationByID(operationID)
  if (!operation) return ""
  const params = operation.params?.length ? ` · params: ${operation.params.join(", ")}` : ""
  return `${operation.id}: ${operation.description}${params}`
}

function adiaTool(kind: "read" | "write", bridge: AidaBridge): ToolDefinition {
  const operations = AIDA_OPERATIONS.filter((operation) => operation.kind === kind)
  return {
    id: kind === "read" ? "adia_read" : "adia_write",
    description:
      `Accede a las APIs de tu agente adia (AIDA). Operaciones disponibles:\n` +
      operations.slice(0, 40).map((operation) => operationDoc(operation.id)).join("\n") +
      (operations.length > 40 ? `\n... ${operations.length - 40} más` : "") +
      `\nUsa operation + params (objeto). Los secretos nunca se devuelven.`,
    parameters: {
      type: "object",
      properties: {
        operation: { type: "string", enum: operations.map((operation) => operation.id), description: "Id de la operación." },
        params: { type: "object", description: "Parámetros de la operación (path params, query o body)." },
      },
      required: ["operation"],
    },
    execute: async (input): Promise<ToolResult> => {
      try {
        const result = await bridge.invoke(String(input.operation), (input.params as Record<string, unknown>) ?? {})
        return {
          title: `adia:${String(input.operation)}`,
          output: truncate(JSON.stringify(result, null, 2) ?? "sin respuesta", 30_000),
        }
      } catch (error) {
        return {
          title: `adia:${String(input.operation)}`,
          output: `Error adia: ${error instanceof Error ? error.message : String(error)}`,
          isError: true,
        }
      }
    },
  }
}

export function adiaTools(bridge: AidaBridge): ToolDefinition[] {
  return [adiaTool("read", bridge), adiaTool("write", bridge)]
}
