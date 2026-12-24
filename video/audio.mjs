// audio.mjs: render window.buildAudio(ctx) to a raw PCM file (48 kHz stereo s16le).
//   node audio.mjs page.html out.pcm
import { chromium } from 'playwright-core';
import { writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const [, , html, out] = process.argv;
if (!html || !out) { console.log('usage: node audio.mjs page.html out.pcm'); process.exit(1); }
const url = new URL('file:///' + resolve(html).replace(/\\/g, '/') + '?render').href;
const edgeCandidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
];
const exe = edgeCandidates.find(p => existsSync(p));
const browser = await chromium.launch({ executablePath: exe || undefined, args: ['--allow-file-access-from-files', '--no-sandbox'] });
const page = await browser.newPage();
await page.goto(url);
await page.waitForFunction(() => typeof window.buildAudio === 'function' && window.VIDEO);
const V = await page.evaluate(() => window.VIDEO);
const b64 = await page.evaluate(async (dur) => {
  const sr = 48000, ctx = new OfflineAudioContext(2, Math.ceil(sr * dur), sr);
  await window.buildAudio(ctx);
  const b = await ctx.startRendering(), L = b.getChannelData(0), R = b.getChannelData(b.numberOfChannels > 1 ? 1 : 0);
  const i16 = new Int16Array(L.length * 2);
  for (let i = 0; i < L.length; i++) { i16[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; i16[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
  const u8 = new Uint8Array(i16.buffer); let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}, V.duration);
writeFileSync(out, Buffer.from(b64, 'base64'));
console.log('pcm ->', out, `(${(V.duration).toFixed(1)}s)`);
await browser.close();
