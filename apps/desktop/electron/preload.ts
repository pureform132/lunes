import { contextBridge, ipcRenderer } from 'electron';

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const bridge = {
  platform: process.platform,
  http: (req: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }): Promise<{ ok: boolean; status: number; statusText: string; body: string }> =>
    ipcRenderer.invoke('lunes:http', req),
  sse: {
    start: (opts: { url: string; token?: string }): Promise<{ started: boolean }> =>
      ipcRenderer.invoke('lunes:sse:start', opts),
    stop: (): Promise<void> => ipcRenderer.invoke('lunes:sse:stop'),
    onEvent: (callback: (message: { event: string; data: string }) => void): (() => void) =>
      subscribe('lunes:sse:event', callback),
    onStatus: (
      callback: (status: { state: 'open' | 'closed' | 'error'; status?: number; message?: string }) => void,
    ): (() => void) => subscribe('lunes:sse:status', callback),
  },
  window: {
    minimize: (): Promise<void> => ipcRenderer.invoke('lunes:window:minimize'),
    maximize: (): Promise<void> => ipcRenderer.invoke('lunes:window:maximize'),
    close: (): Promise<void> => ipcRenderer.invoke('lunes:window:close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('lunes:window:isMaximized'),
    onMaximizedChange: (callback: (maximized: boolean) => void): (() => void) =>
      subscribe('lunes:window:maximized', callback),
  },
  dialog: {
    pickImages: (): Promise<string[]> => ipcRenderer.invoke('lunes:dialog:pickImages'),
    pickDirectory: (): Promise<string | null> => ipcRenderer.invoke('lunes:dialog:pickDirectory'),
  },
};

contextBridge.exposeInMainWorld('lunes', bridge);
