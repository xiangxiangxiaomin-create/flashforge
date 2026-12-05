// Warm the browser's model cache once, using a persistent profile.
// transformers.js caches model files in the Cache API, so a later run with
// the same profile loads the model from disk cache instead of downloading.
// No video recording here, so this runs at full speed (~2 min).
import { chromium } from '/home/hatch/workspace/makefun-bounty/shots-tool/node_modules/playwright-core/index.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const APP_ROOT = '/home/hatch/workspace/slay-hacks-build/flashforge';
const FIXTURES = '/home/hatch/workspace/slay-hacks-dev/flashforge';
const PROFILE = '/home/hatch/workspace/slay-hacks-build/flashforge/demo-video/profile';
const PORT = 8085;
const BASE = `http://localhost:${PORT}`;
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.txt': 'text/plain' };

const server = createServer(async (req, res) => {
  try {
    const path = req.url === '/' ? '/index.html' : decodeURIComponent(req.url.split('?')[0]);
    let file;
    if (path.startsWith('/vendor/') || path.startsWith('/vendor-models/') || path.startsWith('/npm/')) file = join(FIXTURES, path);
    else file = join(APP_ROOT, path);
    const data = await readFile(file);
    const ct = path.endsWith('/+esm') ? 'text/javascript' : (TYPES[extname(file)] || 'application/octet-stream');
    res.writeHead(200, { 'content-type': ct, 'access-control-allow-origin': '*' });
    res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(PORT, r));

const ctx = await chromium.launchPersistentContext(PROFILE, {
  executablePath: SHELL,
  headless: true,
  args: ['--no-sandbox'],
  viewport: { width: 1280, height: 800 },
});
const page = ctx.pages()[0] || await ctx.newPage();
const t0 = Date.now();
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 10000 });
await page.evaluate((base) => {
  window.__app.setTransformersUrl(base + '/vendor/transformers.mjs');
  window.__app.setModelBase(base + '/vendor-models');
  window.__app.setWasmPaths(base + '/npm/onnxruntime-web@1.14.0/');
}, BASE);
await page.click('#load-sample');
await page.click('#generate');
await page.waitForFunction(() => {
  const p = document.getElementById('mode-pill').textContent;
  return p.includes('transformer') || p.includes('fallback');
}, null, { timeout: 600000 });
console.log('pill:', await page.locator('#mode-pill').innerText());
console.log('cache warm in', ((Date.now() - t0) / 1000).toFixed(1), 's');
await ctx.close();
server.close();
