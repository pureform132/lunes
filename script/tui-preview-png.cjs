/* eslint-disable */
// Renders docs/evidence/frame-*.html to PNG with Electron (capturePage).
// Optional env LUNES_FRAMES="home-dark,chat-dark" limits which frames are rendered.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

app.disableHardwareAcceleration();
app.setPath('userData', path.join(os.tmpdir(), `lunes-preview-png-${process.pid}`));
const root = path.join(__dirname, '..');
const evidenceDir = path.join(root, 'docs', 'evidence');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadWithRetry(win, file) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await win.loadFile(path.join(evidenceDir, file));
      return true;
    } catch (error) {
      await delay(400);
    }
  }
  return false;
}

app.whenReady().then(async () => {
  try {
    const wanted = process.env.LUNES_FRAMES ? process.env.LUNES_FRAMES.split(',').map((s) => s.trim()) : null;
    const files = fs
      .readdirSync(evidenceDir)
      .filter((name) => /^frame-.*\.html$/.test(name))
      .filter((name) => !wanted || wanted.includes(name.replace(/^frame-/, '').replace(/\.html$/, '')))
      .sort();
    for (const file of files) {
      const name = file.replace(/^frame-/, '').replace(/\.html$/, '');
      const win = new BrowserWindow({
        width: 1000,
        height: 560,
        useContentSize: true,
        frame: false,
        show: false,
        webPreferences: { offscreen: false, zoomFactor: 0.75 },
      });
      const ok = await loadWithRetry(win, file);
      if (!ok) {
        console.log(`tui-frame-${name}.png: ERROR de carga`);
        win.destroy();
        continue;
      }
      await delay(500);
      const image = await win.webContents.capturePage();
      const pngPath = path.join(evidenceDir, `tui-frame-${name}.png`);
      fs.writeFileSync(pngPath, image.toPNG());
      const size = image.getSize();
      console.log(`tui-frame-${name}.png: ${size.width}x${size.height} (${fs.statSync(pngPath).size} bytes)`);
      win.destroy();
      await delay(400);
    }
    process.exitCode = 0;
  } catch (error) {
    console.error('[tui-preview-png] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
