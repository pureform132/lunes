import { app, BrowserWindow, Menu, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { spawn, type ChildProcess } from 'node:child_process';
import { abortSse, registerDialogIpc, registerHttpIpc, registerSseIpc, registerWindowIpc } from './ipc';

const devServerUrl = process.env.VITE_DEV_SERVER_URL;
let mainWindow: BrowserWindow | null = null;
let backendProcess: ChildProcess | null = null;

const serverURL = (): string => process.env.LUNES_SERVER_URL ?? 'http://127.0.0.1:4096';

async function serverUp(): Promise<boolean> {
  try {
    const res = await fetch(`${serverURL()}/api/health`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

function serverPort(): string {
  try {
    return new URL(serverURL()).port || '4096';
  } catch {
    return '4096';
  }
}

function resolveServerCommand(): { command: string; args: string[] } | undefined {
  if (process.env.LUNES_SERVER_COMMAND) {
    return { command: process.env.LUNES_SERVER_COMMAND, args: ['serve', '--port', serverPort()] };
  }
  const candidates = [
    // Empaquetado: electron-builder copia lunes.exe a resources/.
    path.join(process.resourcesPath, 'lunes.exe'),
    // Desarrollo: apps/desktop/dist-electron → raíz del repo → dist/lunes.exe.
    path.join(__dirname, '..', '..', '..', 'dist', 'lunes.exe'),
  ];
  const exe = candidates.find((candidate) => fs.existsSync(candidate));
  return exe ? { command: exe, args: ['serve', '--port', serverPort()] } : undefined;
}

/**
 * Arranca el backend L.U.N.E.S. si no está escuchando. Así la app nunca cae en
 * modo demo por tener el servidor apagado.
 */
async function ensureBackend(): Promise<void> {
  if (await serverUp()) return;
  const resolved = resolveServerCommand();
  if (!resolved) {
    console.warn('[lunes] backend no disponible; la interfaz arrancará en modo demo');
    return;
  }
  // Workdir elegido (persistido en ~/.lunes/config.json): el backend arranca
  // ahí, como lanzar el harness desde esa carpeta.
  const savedWorkdir = (): string | undefined => {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(homedir(), '.lunes', 'config.json'), 'utf8')) as { workdir?: unknown };
      return typeof raw.workdir === 'string' && fs.existsSync(raw.workdir) && fs.statSync(raw.workdir).isDirectory()
        ? raw.workdir
        : undefined;
    } catch {
      return undefined;
    }
  };
  const workdir = savedWorkdir();
  backendProcess = spawn(resolved.command, resolved.args, {
    env: { ...process.env, ...(workdir ? { LUNES_WORKDIR: workdir } : {}) },
    cwd: workdir,
    windowsHide: true,
    stdio: 'ignore',
  });
  backendProcess.on('exit', () => {
    backendProcess = null;
  });
  for (let attempt = 0; attempt < 120; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (await serverUp()) return;
    if (!backendProcess) break;
  }
  console.warn('[lunes] el backend no respondió a tiempo');
}

function resolveWindowIcon(): string | undefined {
  const candidates = [
    // Empaquetado / build: Vite copia public/ a dist/.
    path.join(__dirname, '..', 'dist', 'bonsai.png'),
    // Desarrollo sin build previo.
    path.join(__dirname, '..', 'public', 'bonsai.png'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    show: false,
    title: 'L.U.N.E.S.',
    icon: resolveWindowIcon(),
    backgroundColor: '#120d14',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('maximize', () => mainWindow?.webContents.send('lunes:window:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('lunes:window:maximized', false));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = devServerUrl ? url.startsWith(devServerUrl) : url.startsWith('file:');
    if (!allowed) event.preventDefault();
  });

  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  registerWindowIpc(() => mainWindow);
  registerDialogIpc(() => mainWindow);
  registerHttpIpc();
  registerSseIpc();
  await ensureBackend();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  abortSse();
  backendProcess?.kill();
  backendProcess = null;
});
