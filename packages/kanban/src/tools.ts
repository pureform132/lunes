/** Kanban tools the agent can use to create and steer work items. */
import type { ToolDefinition } from "@lunes/core"
import type { KanbanBoard } from "./board"
import type { KanbanStatus } from "@lunes/core"

export function kanbanTools(board: KanbanBoard): ToolDefinition[] {
  return [
    {
      id: "kanban_create",
      description:
        "Crea una tarea en el tablero Kanban y la deja lista para ejecutar: por defecto entra en ready y el dispatcher la ejecuta en su próximo tick (≤70 s). Usa status=backlog solo si quieres dejarla en espera sin ejecutar.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Título corto." },
          description: { type: "string", description: "Detalle de la tarea." },
          prompt: { type: "string", description: "Prompt que ejecutará el agente despachador." },
          priority: { type: "number", description: "Mayor = antes." },
          labels: { type: "array", items: { type: "string" }, description: "Etiquetas." },
          status: { type: "string", enum: ["backlog", "ready"], description: "Columna inicial. Por defecto ready (se ejecuta); backlog = en espera." },
        },
        required: ["title"],
      },
      execute: async (input) => {
        const title = String(input.title)
        const card = board.createCard({
          title,
          description: input.description ? String(input.description) : undefined,
          prompt: input.prompt ? String(input.prompt) : title,
          priority: typeof input.priority === "number" ? input.priority : 0,
          labels: Array.isArray(input.labels) ? input.labels.map(String) : [],
          status: input.status === "backlog" ? "backlog" : "ready",
        })
        return {
          output:
            card.status === "ready"
              ? `Tarjeta ${card.id} creada en ready: ${card.title}. El dispatcher la ejecutará en su próximo tick (≤70 s).`
              : `Tarjeta ${card.id} creada en backlog (en espera, no se ejecuta): ${card.title}`,
          title: "kanban_create",
        }
      },
    },
    {
      id: "kanban_list",
      description: "Lista tarjetas del tablero Kanban, opcionalmente filtradas por columna o texto.",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", description: "Columna a filtrar." },
          search: { type: "string", description: "Texto a buscar." },
          limit: { type: "number", description: "Máximo de tarjetas." },
        },
      },
      execute: async (input) => {
        const cards = board.listCards({
          status: input.status ? (String(input.status) as KanbanStatus) : undefined,
          search: input.search ? String(input.search) : undefined,
          limit: typeof input.limit === "number" ? input.limit : 50,
        })
        return {
          output: cards.length
            ? cards.map((card) => `${card.id} [${card.status}] p${card.priority} ${card.title}`).join("\n")
            : "El tablero está vacío.",
          title: "kanban_list",
        }
      },
    },
    {
      id: "kanban_move",
      description: "Mueve una tarjeta a otra columna (backlog, ready, in_progress, review, blocked, done).",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "Id de la tarjeta." },
          status: { type: "string", enum: ["backlog", "ready", "in_progress", "review", "blocked", "done"] },
          reason: { type: "string", description: "Motivo del movimiento." },
        },
        required: ["id", "status"],
      },
      execute: async (input) => {
        const card = board.moveCard(String(input.id), String(input.status) as KanbanStatus, input.reason ? String(input.reason) : undefined)
        return { output: `${card.id} → ${card.status}`, title: "kanban_move" }
      },
    },
    {
      id: "kanban_check",
      description: "Marca o desmarca un ítem del checklist de una tarjeta.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "Id de la tarjeta." },
          item: { type: "string", description: "Id del ítem del checklist." },
        },
        required: ["id", "item"],
      },
      execute: async (input) => {
        const card = board.toggleChecklistItem(String(input.id), String(input.item))
        return { output: `Checklist actualizado: ${card.checklist.filter((item) => item.done).length}/${card.checklist.length}`, title: "kanban_check" }
      },
    },
  ]
}
