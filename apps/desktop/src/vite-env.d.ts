/// <reference types="vite/client" />

export interface LunesHttpRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface LunesHttpResponse {
  ok: boolean;
  status: number;
  statusText: string;
  body: string;
}

export interface LunesSseMessage {
  event: string;
  data: string;
}

export interface LunesSseStatus {
  state: 'open' | 'closed' | 'error';
  status?: number;
  message?: string;
}

export interface LunesBridge {
  platform: string;
  http(request: LunesHttpRequest): Promise<LunesHttpResponse>;
  sse: {
    start(options: { url: string; token?: string }): Promise<{ started: boolean }>;
    stop(): Promise<void>;
    onEvent(callback: (message: LunesSseMessage) => void): () => void;
    onStatus(callback: (status: LunesSseStatus) => void): () => void;
  };
  window: {
    minimize(): Promise<void>;
    maximize(): Promise<void>;
    close(): Promise<void>;
    isMaximized(): Promise<boolean>;
    onMaximizedChange(callback: (maximized: boolean) => void): () => void;
  };
  dialog: {
    pickImages(): Promise<string[]>;
    pickDirectory(): Promise<string | null>;
  };
}

declare global {
  interface Window {
    lunes?: LunesBridge;
    __lunesNavigate?: (view: string) => void;
  }
}
