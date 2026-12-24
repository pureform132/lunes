import { useSyncExternalStore } from 'react';
import { HttpClient } from '../lib/api';
import { DemoClient } from '../lib/demo';
import { connectEvents, disconnectEvents } from '../lib/sse';
import type {
  Connection,
  EventStatus,
  LunesClient,
  Settings,
  Toast,
  ViewId,
} from '../lib/types';

const SETTINGS_KEY = 'lunes.settings.v1';
const params = new URLSearchParams(window.location.search);
const FORCE_DEMO = params.get('demo') === '1';

const prefersReducedMotion =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const DEFAULT_SETTINGS: Settings = {
  serverUrl: 'http://127.0.0.1:4096',
  token: '',
  reducedMotion: prefersReducedMotion,
  workdir: '',
  theme: 'dark',
};

function loadSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export type ResolvedTheme = 'light' | 'dark';

const urlTheme = new URLSearchParams(window.location.search).get('theme');
let themeOverride: ResolvedTheme | null =
  urlTheme === 'light' || urlTheme === 'dark' ? urlTheme : null;

/** El cambio rápido de tema del TitleBar anula el ?theme= inicial. */
export function clearThemeOverride(): void {
  themeOverride = null;
}

/** Resuelve el tema efectivo (?theme= fuerza al arrancar, 'system' mira el SO). */
export function resolveTheme(theme: Settings['theme']): ResolvedTheme {
  if (themeOverride) return themeOverride;
  if (theme === 'system') {
    return typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  return theme;
}

const INITIAL_SETTINGS = loadSettings();

// El tema y el movimiento quedan aplicados en <html> antes de montar React,
// para que el canvas del jardín dibuje con la paleta correcta desde el primer frame.
if (typeof document !== 'undefined') {
  document.documentElement.dataset.theme = resolveTheme(INITIAL_SETTINGS.theme);
  document.documentElement.dataset.motion = INITIAL_SETTINGS.reducedMotion ? 'reduced' : 'full';
}

interface AppState {
  view: ViewId;
  settings: Settings;
  connection: Connection;
  client: LunesClient;
  eventStatus: EventStatus;
  toasts: Toast[];
  sessionId: string | null;
  booted: boolean;
  connectedOnce: boolean;
}

class AppStore {
  private listeners = new Set<() => void>();
  state: AppState;

  constructor() {
    const settings = INITIAL_SETTINGS;
    this.state = {
      view: 'chat',
      settings,
      connection: FORCE_DEMO ? { phase: 'demo' } : { phase: 'connecting' },
      client: FORCE_DEMO
        ? new DemoClient()
        : new HttpClient(settings.serverUrl, settings.token),
      eventStatus: 'idle',
      toasts: [],
      sessionId: null,
      booted: false,
      connectedOnce: FORCE_DEMO,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AppState => this.state;

  private set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  navigate(view: ViewId): void {
    this.set({ view });
  }

  openSession(id: string): void {
    this.set({ sessionId: id, view: 'chat' });
  }

  toast(title: string, description?: string, tone: Toast['tone'] = 'default'): void {
    const id = Date.now() + Math.random();
    this.set({ toasts: [...this.state.toasts, { id, title, description, tone }] });
    window.setTimeout(() => this.dismissToast(id), 4200);
  }

  dismissToast(id: number): void {
    this.set({ toasts: this.state.toasts.filter((toast) => toast.id !== id) });
  }

  setEventStatus(eventStatus: EventStatus): void {
    this.set({ eventStatus });
  }

  saveSettings(patch: Partial<Settings>): void {
    const settings = { ...this.state.settings, ...patch };
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // localStorage puede estar lleno o bloqueado
    }
    this.set({ settings });
  }

  async boot(): Promise<void> {
    if (this.state.booted) return;
    this.set({ booted: true });
    await this.connect();
  }

  async connect(): Promise<void> {
    disconnectEvents();
    const { serverUrl, token } = this.state.settings;

    if (FORCE_DEMO) {
      const demo = new DemoClient();
      const info = await demo.info().catch(() => undefined);
      this.set({
        client: demo,
        connection: { phase: 'demo', info },
        eventStatus: 'idle',
        connectedOnce: true,
      });
      return;
    }

    this.set({ connection: { phase: 'connecting' } });
    const live = new HttpClient(serverUrl, token);
    const started = performance.now();
    let lastError: unknown;
    // Tres intentos: un servidor local recién arrancado o cargado puede tardar >2 s.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const health = await live.health(5000);
        const info = await live.info().catch(() => undefined);
        this.set({
          client: live,
          connection: {
            phase: 'online',
            health,
            info,
            latencyMs: Math.round(performance.now() - started),
          },
          connectedOnce: true,
        });
        await connectEvents(serverUrl, token, (status) => this.setEventStatus(status));
        return;
      } catch (error) {
        lastError = error;
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
    {
      const demo = new DemoClient();
      const info = await demo.info().catch(() => undefined);
      this.set({
        client: demo,
        connection: {
          phase: 'demo',
          info,
          error: lastError instanceof Error ? lastError.message : 'El servidor no respondió',
        },
        eventStatus: 'idle',
        connectedOnce: true,
      });
    }
  }
}

export const appStore = new AppStore();

export function useAppStore(): AppState {
  return useSyncExternalStore(appStore.subscribe, appStore.getSnapshot, appStore.getSnapshot);
}

export function useClient(): LunesClient {
  return useAppStore().client;
}

export function useSettings(): Settings {
  return useAppStore().settings;
}

export function useConnection(): Connection {
  return useAppStore().connection;
}

export function isDemoMode(): boolean {
  return appStore.state.connection.phase === 'demo';
}
