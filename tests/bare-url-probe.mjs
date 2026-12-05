// Probe: does the BARE jsdelivr URL build (the app's default transformersUrl)
// work as a dynamic import in the browser? Serves the exact bytes downloaded
// from https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2 locally and
// runs the app's transformer path against it with the vendored model files.
import { chromium } from '/home/hatch/workspace/makefun-bounty/shots-tool/node_modules/playwright-core/index.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { writeFileSync } from 'node:fs';

const APP_ROOT = '/home/hatch/workspace/slay-hacks-build/flashforge';
const FIXTURES = '/home/hatch/workspace/slay-hacks-dev/flashforge';
const PORT = 8086;
const BASE = `http://localhost:${PORT}`;
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream' };

const server = createServer(async (req, res) => {
  try {
    const path = req.url === '/' ? '/index.html' : decodeURIComponent(req.url.split('?')[0]);
    let file;
    if (path === '/cdn-umd.mjs') file = '/tmp/cdn-transformers-esm.mjs';
    else if (path.startsWith('/vendor/') || path.startsWith('/vendor-models/') || path.startsWith('/npm/')) file = join(FIXTURES, path);
    else file = join(APP_ROOT, path);
    const data = await readFile(file);
    const ct = path.endsWith('/+esm') ? 'text/javascript' : (TYPES[extname(file)] || 'application/octet-stream');
    res.writeHead(200, { 'content-type': ct, 'access-control-allow-origin': '*' });
    res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(PORT, r));

const browser = await chromium.launch({ executablePath: SHELL, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
const page = await ctx.newPage();
const consoleErrors = [], pageErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(String(e)));

// 1. Bare import: does the namespace expose pipeline/env?
const ns = await page.evaluate(async () => {
  const mod = await import('http://localhost:8086/cdn-umd.mjs');
  return { hasPipeline: typeof mod.pipeline === 'function', hasEnv: typeof mod.env === 'object', keys: Object.keys(mod).slice(0, 8) };
});
console.log('import namespace:', JSON.stringify(ns));

// 2. Full path through the app.
const t0 = Date.now();
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 10000 });
await page.evaluate((base) => {
  window.__app.setTransformersUrl(base + '/cdn-umd.mjs');
  window.__app.setModelBase(base + '/vendor-models');
  window.__app.setWasmPaths(base + '/npm/onnxruntime-web@1.14.0/');
}, BASE);
await page.click('#load-sample');
await page.click('#generate');
let outcome = 'timeout', summary = '';
try {
  await page.waitForFunction(() => {
    const p = document.getElementById('mode-pill').textContent;
    return p.includes('transformer') || p.includes('fallback');
  }, null, { timeout: 300000 });
  const st = await page.evaluate(() => window.__app.state());
  outcome = st.mode; summary = st.summary;
} catch (e) { outcome = 'timeout'; }
const result = { outcome, elapsedSec: +((Date.now() - t0) / 1000).toFixed(1), summary, consoleErrors, pageErrors };
writeFileSync('/home/hatch/workspace/slay-hacks-build/flashforge/tests/bare-url-probe-output.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await browser.close();
server.close();
process.exit(outcome === 'transformer' ? 0 : 2);
