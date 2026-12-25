import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EventBus, openDatabase } from "@lunes/core"
import { KanbanBoard, KanbanDispatcher, kanbanTools } from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "lunes-kanban-"))
  const db = openDatabase({ path: join(dir, "k.db") })
  cleanups.push(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  return { db, board: new KanbanBoard(db), bus: new EventBus() }
}

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 4000, label = "condición"): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await condition()) return
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`timeout esperando ${label}`)
}

describe("tablero", () => {
  test("CRUD, filtros, checklist, artefactos, eventos y stats", () => {
    const { board } = setup()
    const card = board.createCard({
      title: "Integrar memoria",
      description: "Conectar el store de memoria",
      priority: 3,
      labels: ["backend"],
      checklist: ["diseñar", "probar"],
    })
    expect(card.status).toBe("backlog")
    expect(board.listCards({ label: "backend" })).toHaveLength(1)
    expect(board.listCards({ search: "memoria" })).toHaveLength(1)
    board.moveCard(card.id, "ready", "listo para dispatch")
    expect(board.getCard(card.id)!.status).toBe("ready")
    const checked = board.toggleChecklistItem(card.id, card.checklist[0]!.id)
    expect(checked.checklist[0]!.done).toBe(true)
    board.addArtifact(card.id, { name: "log", path: "logs/a.log" })
    expect(board.getCard(card.id)!.artifacts).toHaveLength(1)
    const events = board.events(card.id)
    expect(events.map((event) => event.type)).toContain("card.moved")
    expect(board.stats().ready).toBe(1)
  })

  test("herramientas kanban del agente", async () => {
    const { board } = setup()
    const tools = kanbanTools(board)
    const create = tools.find((tool) => tool.id === "kanban_create")!
    const list = tools.find((tool) => tool.id === "kanban_list")!
    const ctx = { sessionID: "s", messageID: "m", directory: ".", abort: new AbortController().signal, agent: "build", askPermission: async () => true, progress: () => {} }
    const created = await create.execute({ title: "Tarea del agente", priority: 2 }, ctx)
    expect(created.output).toContain("creada")
    expect(created.output).toContain("ready")
    expect((await list.execute({}, ctx)).output).toContain("Tarea del agente")
    // Por defecto la tarjeta queda lista para el dispatcher; backlog solo a petición expresa.
    const saved = board.listCards({ search: "Tarea del agente" })[0]!
    expect(saved.status).toBe("ready")
    expect(saved.prompt).toBe("Tarea del agente")
    const waiting = await create.execute({ title: "En espera", status: "backlog" }, ctx)
    expect(waiting.output).toContain("backlog")
    expect(board.listCards({ search: "En espera" })[0]!.status).toBe("backlog")
  })
})

describe("dispatcher", () => {
  test("procesa ready por prioridad, respeta concurrencia y llega a done", async () => {
    const { db, board, bus } = setup()
    const order: string[] = []
    let active = 0
    let maxActive = 0
    const cards = [
      board.createCard({ title: "baja", status: "ready", priority: 1 }),
      board.createCard({ title: "alta", status: "ready", priority: 9 }),
      board.createCard({ title: "media", status: "ready", priority: 5 }),
    ]
    const dispatcher = new KanbanDispatcher({
      db,
      bus,
      intervalMs: 40,
      concurrency: 2,
      executor: async (card) => {
        order.push(card.title)
        active++
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 40))
        active--
        return { ok: true, summary: `hecho ${card.title}` }
      },
    })
    dispatcher.start()
    await waitFor(() => cards.every((card) => board.getCard(card.id)!.status === "done"), 5000, "todas done")
    dispatcher.stop()
    expect(order[0]).toBe("alta")
    expect(order[1]).toBe("media")
    expect(maxActive).toBeLessThanOrEqual(2)
    expect(board.events(cards[1]!.id).map((event) => event.type)).toContain("dispatch.completed")
  })

  test("reintenta con backoff y bloquea al agotar intentos", async () => {
    const { db, board, bus } = setup()
    const card = board.createCard({ title: "falla siempre", status: "ready", maxAttempts: 2 })
    let calls = 0
    const dispatcher = new KanbanDispatcher({
      db,
      bus,
      intervalMs: 30,
      concurrency: 1,
      backoffBaseMs: 20,
      executor: async () => {
        calls++
        throw new Error("boom")
      },
    })
    dispatcher.start()
    await waitFor(() => board.getCard(card.id)!.status === "blocked", 5000, "bloqueada")
    dispatcher.stop()
    expect(calls).toBeGreaterThanOrEqual(2)
    const events = board.events(card.id).map((event) => event.type)
    expect(events).toContain("dispatch.retry")
    expect(events).toContain("dispatch.failed")
  })

  test("pausa, reanudación y cancelación", async () => {
    const { db, board, bus } = setup()
    const card = board.createCard({ title: "cancelable", status: "ready" })
    const second = board.createCard({ title: "después", status: "ready", priority: -1 })
    let started = false
    const dispatcher = new KanbanDispatcher({
      db,
      bus,
      intervalMs: 30,
      concurrency: 1,
      executor: async (_card, signal) => {
        started = true
        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => resolve(), { once: true })
          setTimeout(resolve, 3000)
        })
        return { ok: true, summary: "terminó" }
      },
    })
    dispatcher.pause()
    dispatcher.start()
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(board.getCard(card.id)!.status).toBe("ready")
    dispatcher.resume()
    await waitFor(() => started, 3000, "inicio")
    expect(board.getCard(second.id)!.status).toBe("ready")
    expect(dispatcher.cancel(card.id)).toBe(true)
    await waitFor(() => board.getCard(card.id)!.status === "blocked", 3000, "cancelada")
    dispatcher.stop()
  })

  test("lock rancio se recupera y no hay doble dispatch", async () => {
    const { db, board, bus } = setup()
    const card = board.createCard({ title: "colgada", status: "in_progress" })
    db.query("UPDATE kanban_cards SET locked_by = 'muerto', locked_at = ? WHERE id = ?").run(Date.now() - 60 * 60_000, card.id)
    let executions = 0
    const dispatcher = new KanbanDispatcher({
      db,
      bus,
      intervalMs: 40,
      concurrency: 1,
      staleLockMs: 1000,
      executor: async () => {
        executions++
        return { ok: true, summary: "ok" }
      },
    })
    dispatcher.start()
    await waitFor(() => board.getCard(card.id)!.status === "done", 4000, "recuperada")
    dispatcher.stop()
    expect(executions).toBe(1)
    expect(board.events(card.id).map((event) => event.type)).toContain("dispatch.stale-reclaimed")
  })

  test("tarjeta movida a mano a in_progress (sin lock) se reclama y ejecuta", async () => {
    const { db, board, bus } = setup()
    // Caso real: tarjeta en in_progress con locked_at NULL y attempts=0.
    // El dispatcher debe reclamarla (no es un lock rancio: nunca arrancó).
    const card = board.createCard({ title: "movida a mano", status: "in_progress" })
    expect(card.attempts).toBe(0)
    let executions = 0
    const dispatcher = new KanbanDispatcher({
      db,
      bus,
      intervalMs: 40,
      concurrency: 1,
      executor: async () => {
        executions++
        return { ok: true, summary: "ejecutada tras rescate" }
      },
    })
    dispatcher.start()
    await waitFor(() => board.getCard(card.id)!.status === "done", 4000, "rescatada y done")
    dispatcher.stop()
    expect(executions).toBe(1)
    expect(board.getCard(card.id)!.attempts).toBe(1)
    const claimed = board.events(card.id).find((event) => event.type === "dispatch.claimed")
    expect(claimed?.from).toBe("in_progress")
  })

  test("el dispatcher hace su primer tick al arrancar, sin esperar al intervalo", async () => {
    const { db, board, bus } = setup()
    const card = board.createCard({ title: "urgente al boot", status: "ready" })
    const dispatcher = new KanbanDispatcher({
      db,
      bus,
      intervalMs: 60_000,
      concurrency: 1,
      executor: async () => ({ ok: true, summary: "ok" }),
    })
    dispatcher.start()
    await waitFor(() => board.getCard(card.id)!.status === "done", 3000, "done sin esperar 60s")
    dispatcher.stop()
    expect(dispatcher.status().ticks).toBeGreaterThanOrEqual(1)
  })

  test("timeout de ejecución bloquea la tarjeta aunque el ejecutor se cuelgue", async () => {
    const { db, board, bus } = setup()
    const card = board.createCard({ title: "cuelgue", status: "ready" })
    const dispatcher = new KanbanDispatcher({
      db,
      bus,
      intervalMs: 20,
      concurrency: 1,
      executionTimeoutMs: 120,
      executor: () => new Promise(() => {}),
    })
    dispatcher.start()
    await waitFor(() => board.getCard(card.id)!.status === "blocked", 4000, "bloqueada por timeout")
    dispatcher.stop()
    const event = board.events(card.id).find((entry) => entry.type === "dispatch.cancelled")
    expect(String(event?.data.summary)).toContain("timeout")
  })

  test("checklist pendiente deja la tarjeta en review", async () => {
    const { db, board, bus } = setup()
    const card = board.createCard({ title: "con checklist", status: "ready", checklist: ["paso 1"] })
    const dispatcher = new KanbanDispatcher({ db, bus, intervalMs: 30, executor: async () => ({ ok: true, summary: "ejecutado" }) })
    dispatcher.start()
    await waitFor(() => board.getCard(card.id)!.status === "review", 4000, "review")
    dispatcher.stop()
  })
})
