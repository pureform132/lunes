import { spawn, execSync } from 'node:child_process';
import process from 'node:process';

console.log('[dev] compilando proceso principal…');
execSync('npm run build:electron', { stdio: 'inherit', shell: true });

const vite = spawn('npx vite', [], { stdio: 'inherit', shell: true });

async function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error('Vite no respondió a tiempo');
}

let electron = null;

try {
  await waitForServer('http://localhost:5173');
  electron = spawn('npx electron .', [], {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' },
  });
  electron.on('close', (code) => {
    vite.kill();
    process.exit(code ?? 0);
  });
} catch (error) {
  console.error('[dev]', error);
  vite.kill();
  process.exit(1);
}

process.on('SIGINT', () => {
  electron?.kill();
  vite.kill();
  process.exit(0);
});
