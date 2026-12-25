import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from 'electron';

let sseController: AbortController | null = null;

export function abortSse(): void {
  sseController?.abort();
  sseController = null;
}

export function registerWindowIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('lunes:window:minimize', () => getWindow()?.minimize());
  ipcMain.handle('lunes:window:maximize', () => {
    const win = getWindow();
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.handle('lunes:window:close', () => getWindow()?.close());
  ipcMain.handle('lunes:window:isMaximized', () => getWindow()?.isMaximized() ?? false);
}

export function registerDialogIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('lunes:dialog:pickImages', async (): Promise<string[]> => {
    const options: OpenDialogOptions = {
      title: 'Adjuntar imágenes',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }],
    };
    const win = getWindow();
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle('lunes:dialog:pickDirectory', async (): Promise<string | null> => {
    const options: OpenDialogOptions = {
      title: 'Directorio de trabajo',
      properties: ['openDirectory', 'createDirectory'],
    };
    const win = getWindow();
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });
}

export function registerHttpIpc(): void {
  ipcMain.handle(
    'lunes:http',
    async (
      _event,
      req: { url: string; method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number },
    ) => {
      let parsed: URL;
      try {
        parsed = new URL(req.url);
      } catch {
        return { ok: false, status: 0, statusText: 'URL inválida', body: '' };
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, status: 0, statusText: 'Protocolo no permitido', body: '' };
      }
      const timeoutMs = Math.min(Math.max(req.timeoutMs ?? 15000, 500), 120000);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(req.url, {
          method: req.method ?? 'GET',
          headers: req.headers,
          body: req.body,
          signal: controller.signal,
        });
        const body = await res.text();
        return { ok: res.ok, status: res.status, statusText: res.statusText, body };
      } catch (error) {
        const aborted = controller.signal.aborted;
        return {
          ok: false,
          status: 0,
          statusText: aborted ? 'Tiempo de espera agotado' : 'No se pudo conectar',
          body: error instanceof Error && !aborted ? error.message : '',
        };
      } finally {
        clearTimeout(timer);
      }
    },
  );
}

export function registerSseIpc(): void {
  ipcMain.handle('lunes:sse:start', (event, opts: { url: string; token?: string }) => {
    let target: URL;
    try {
      target = new URL(opts.url);
    } catch {
      throw new Error('URL de eventos inválida');
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      throw new Error('Protocolo no permitido para SSE');
    }
    sseController?.abort();
    const controller = new AbortController();
    sseController = controller;
    const wc = event.sender;
    const send = (channel: string, payload: unknown): void => {
      if (!wc.isDestroyed()) wc.send(channel, payload);
    };

    void (async () => {
      const connectTimer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(opts.url, {
          headers: {
            Accept: 'text/event-stream',
            ...(opts.token ? { 'X-Lunes-Token': opts.token } : {}),
          },
          signal: controller.signal,
        });
        clearTimeout(connectTimer);
        if (!res.ok || !res.body) {
          send('lunes:sse:status', { state: 'error', status: res.status, message: `HTTP ${res.status}` });
          return;
        }
        send('lunes:sse:status', { state: 'open' });
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          buffer = buffer.replace(/\r\n/g, '\n');
          let index = buffer.indexOf('\n\n');
          while (index >= 0) {
            const block = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of block.split('\n')) {
              if (line.startsWith(':')) continue;
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
            }
            if (dataLines.length > 0) {
              send('lunes:sse:event', { event: eventName, data: dataLines.join('\n') });
            }
            index = buffer.indexOf('\n\n');
          }
        }
        if (!controller.signal.aborted) send('lunes:sse:status', { state: 'closed' });
      } catch (error) {
        clearTimeout(connectTimer);
        if (!controller.signal.aborted) {
          send('lunes:sse:status', {
            state: 'error',
            message: error instanceof Error ? error.message : String(error),
          });
        } else {
          send('lunes:sse:status', { state: 'closed' });
        }
      } finally {
        if (sseController === controller) sseController = null;
      }
    })();

    return { started: true };
  });

  ipcMain.handle('lunes:sse:stop', () => {
    sseController?.abort();
    sseController = null;
  });
}
