/** In-process typed event bus with a replay buffer for late subscribers. */
import type { LunesEvent } from "./types"
import { now } from "./util"

export type EventListener = (event: LunesEvent) => void

export class EventBus {
  private readonly listeners = new Map<string, Set<EventListener>>()
  private readonly wildcard = new Set<EventListener>()
  private buffer: LunesEvent[] = []

  constructor(private readonly maxBuffer = 1000) {}

  emit(type: string, properties: Record<string, unknown> = {}): LunesEvent {
    const event: LunesEvent = { type, properties, timestamp: now() }
    this.buffer.push(event)
    if (this.buffer.length > this.maxBuffer) this.buffer.splice(0, this.buffer.length - this.maxBuffer)
    for (const listener of this.listeners.get(type) ?? []) listener(event)
    for (const listener of this.wildcard) listener(event)
    return event
  }

  on(type: string, listener: EventListener): () => void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
    return () => set!.delete(listener)
  }

  onAny(listener: EventListener): () => void {
    this.wildcard.add(listener)
    return () => this.wildcard.delete(listener)
  }

  history(type?: string): LunesEvent[] {
    return type ? this.buffer.filter((event) => event.type === type) : [...this.buffer]
  }
}

/** Process-wide bus; server and TUI subscribe to it for live updates. */
export const events = new EventBus()
