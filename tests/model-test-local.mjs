// FlashForge local-model check: proves MY app's transformer code path end to
// end in the browser, using the R&D test fixtures (vendored transformers.js
// bundle + distilbart model + onnxruntime wasm) served from localhost.
// This is NOT the CDN path — the browser in this VM cannot reach the internet
// (ERR_TUNNEL_CONNECTION_FAILED, see tests/model-test.mjs). What it proves:
// the app's dynamic import, pipeline setup, chunking and abstractive
// summarization all work with the exact library version (2.17.2) and model
// (Xenova/distilbart-cnn-12-6) the CDN URL points at. Fixtures are read-only
// references and never enter the submission repo.
import { chromium } from '/home/hatch/workspace/makefun-bounty/shots-tool/node_modules/playwright-core/index.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { writeFileSync } from 'node:fs';

const APP_ROOT = '/home/hatch/workspace/slay-hacks-build/flashforge';
const FIXTURES = '/home/hatch/workspace/slay-hacks-dev/flashforge';
const PORT = 8084;
const BASE = `http://localhost:${PORT}`;
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.txt': 'text/plain' };

const server = createServer(async (req, res) => {
  try {
    const path = req.url === '/' ? '/index.html' : decodeURIComponent(req.url.split('?')[0]);
    let file;
    if (path.startsWith('/vendor/') || path.startsWith('/vendor-models/') || path.startsWith('/npm/')) {
      file = join(FIXTURES, path);
    } else {
      file = join(APP_ROOT, path);
    }
    const data = await readFile(file);
    // jsDelivr ESM bundles import extensionless "+esm" paths — those are JS.
    const ct = path.endsWith('/+esm') ? 'text/javascript' : (TYPES[extname(file)] || 'application/octet-stream');
    console.log('SERVE', path, '->', ct);
    res.writeHead(200, {
      'content-type': ct,
      'access-control-allow-origin': '*',
    });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('not found');
  }
});
await new Promise((r) => server.listen(PORT, r));

const browser = await chromium.launch({ executablePath: SHELL, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
const page = await ctx.newPage();
const consoleErrors = [], pageErrors = [], failedRequests = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('requestfailed', (r) => failedRequests.push(r.url()));

const t0 = Date.now();
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 10000 });
await page.evaluate((base) => {
  window.__app.setTransformersUrl(base + '/vendor/transformers.mjs');
  window.__app.setModelBase(base + '/vendor-models');
  window.__app.setWasmPaths(base + '/npm/onnxruntime-web@1.14.0/');
}, BASE);
await page.click('#load-sample');
await page.check('#use-transformer');
await page.click('#generate');

let outcome = 'timeout', summary = '', pill = '';
try {
  await page.waitForFunction(() => {
    const p = document.getElementById('mode-pill').textContent;
    return p.includes('transformer') || p.includes('fallback');
  }, null, { timeout: 300000 });
  const st = await page.evaluate(() => window.__app.state());
  summary = st.summary;
  pill = await page.locator('#mode-pill').innerText();
  outcome = st.mode;
} catch (e) { outcome = 'timeout'; }
const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

const lesson = await page.evaluate(() => document.getElementById('lesson').value);
const lessonSentences = lesson.split(/(?<=[.!?])\s+/).map((s) => s.trim());
const summarySentences = summary.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
const verbatim = summarySentences.filter((s) => lessonSentences.includes(s)).length;
const abstractive = outcome === 'transformer' && verbatim < summarySentences.length;

const result = {
  outcome, elapsedSec, pill, summary,
  summarySentences: summarySentences.length, verbatimSentences: verbatim, abstractive,
  consoleErrors, pageErrors, failedRequests,
  cards: (await page.evaluate(() => window.__app.state())).cards.length,
};
writeFileSync('/home/hatch/workspace/slay-hacks-build/flashforge/tests/model-test-local-output.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await browser.close();
server.close();
process.exit(outcome === 'transformer' && abstractive ? 0 : 2);
