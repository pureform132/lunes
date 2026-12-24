import { useEffect, useRef } from 'react';
import type { EventStatus, LunesEvent } from './types';

type Listener = (event: LunesEvent) => void;

const listeners = new Set<Listener>();

export function emitLunesEvent(event: LunesEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // un listener roto no debe cortar el stream
    }
  }
}

export function onLunesEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLunesEvents(handler: (event: LunesEvent) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => onLunesEvent((event) => ref.current(event)), []);
}

type StatusCallback = (status: EventStatus) => void;

let active = false;
let baseUrl = '';
let token = '';
let attempt = 0;
let reconnectTimer: number | null = null;
let cleanupBridge: (() => void) | null = null;
let eventSource: EventSource | null = null;
let statusListener: StatusCallback | null = null;

const KNOWN_EVENTS = [
  'run.started',
  'run.finished',
  'session.message.start',
  'session.text.delta',
  'session.reasoning.delta',
  'session.tool.start',
  'session.tool.end',
  'session.step.finish',
  'session.done',
  'permission.request',
  'permission.decided',
  'permission.mode',
  'apikey.updated',
  'mcp.login.completed',
  'mcp.login.failed',
  'mcp.logout',
  'autoskill.proposal',
  'autoskill.approved',
  'question.request',
  'question.answered',
  'question.timeout',
  'kanban.card.updated',
  'kanban.dispatcher',
  'mcp.status',
  'effort.changed',
  'model.changed',
  'config.reloaded',
  'session.agent.changed',
  'session.renamed',
  'session.undone',
  'session.redone',
  'session.shared',
  'session.unshared',
  'session.swarm.plan',
  'session.swarm.subtask.start',
  'session.swarm.subtask.end',
  'session.swarm.done',
];

export async function connectEvents(
  serverUrl: string,
  authToken: string,
  onStatus: StatusCallback,
): Promise<void> {
  disconnectEvents();
  active = true;
  baseUrl = serverUrl.replace(/\/+$/, '');
  token = authToken;
  statusListener = onStatus;
  onStatus('connecting');

  const bridge = window.lunes;
  if (bridge) {
    const offEvent = bridge.sse.onEvent(handleSseMessage);
    const offStatus = bridge.sse.onStatus(handleBridgeStatus);
    cleanupBridge = () => {
      offEvent();
      offStatus();
      void window.lunes?.sse.stop();
    };
    await openBridge();
  } else {
    openEventSource();
  }
}

export function disconnectEvents(): void {
  active = false;
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  cleanupBridge?.();
  cleanupBridge = null;
  eventSource?.close();
  eventSource = null;
  attempt = 0;
  statusListener?.('idle');
  statusListener = null;
}

async function openBridge(): Promise<void> {
  if (!active) return;
  const bridge = window.lunes;
  if (!bridge) return;
  try {
    await bridge.sse.start({ url: `${baseUrl}/api/events`, token: token || undefined });
  } catch {
    scheduleReconnect();
  }
}

function handleBridgeStatus(status: {
  state: 'open' | 'closed' | 'error';
  status?: number;
  message?: string;
}): void {
  if (!active) return;
  if (status.state === 'open') {
    attempt = 0;
    statusListener?.('open');
    return;
  }
  statusListener?.('reconnecting');
  scheduleReconnect();
}

function scheduleReconnect(): void {
  if (!active || reconnectTimer !== null) return;
  const wait = Math.min(15_000, 700 * 2 ** Math.min(attempt, 5)) + Math.random() * 250;
  attempt += 1;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    if (window.lunes) void openBridge();
    else openEventSource();
  }, wait);
}

function handleSseMessage(message: { event: string; data: string }): void {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(message.data);
  } catch {
    // data no JSON: se emite igual con el nombre del evento
  }
  const record =
    typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  const type = typeof record.type === 'string' ? record.type : message.event;
  const properties =
    typeof record.properties === 'object' && record.properties !== null
      ? (record.properties as Record<string, unknown>)
      : record;
  const timestamp = typeof record.timestamp === 'number' ? record.timestamp : Date.now();
  emitLunesEvent({ type, properties, timestamp });
}

function openEventSource(): void {
  if (!active) return;
  eventSource?.close();
  const url = `${baseUrl}/api/events${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  const source = new EventSource(url);
  eventSource = source;
  statusListener?.('connecting');
  source.onopen = () => {
    attempt = 0;
    statusListener?.('open');
  };
  source.onerror = () => {
    source.close();
    if (eventSource === source) eventSource = null;
    statusListener?.('reconnecting');
    scheduleReconnect();
  };
  source.onmessage = (event) => handleSseMessage({ event: 'message', data: event.data });
  for (const name of KNOWN_EVENTS) {
    source.addEventListener(name, (event) =>
      handleSseMessage({ event: name, data: (event as MessageEvent).data }),
    );
  }
}
