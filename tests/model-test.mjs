// FlashForge live-model check: can the browser load Transformers.js from the
// jsdelivr CDN and the real distilbart model from HuggingFace Hub, and produce
// an abstractive (non-extractive) summary? Records load time and outcome.
// Exits 0 only if the transformer path genuinely works; otherwise exits 2
// and writes the failure evidence to tests/model-test-output.json.
import { chromium } from '/home/hatch/workspace/makefun-bounty/shots-tool/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';

const BASE = 'http://localhost:8083';
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';

const browser = await chromium.launch({
  executablePath: SHELL,
  args: ['--no-sandbox', ...(process.env.USE_PROXY ? ['--proxy-server=http://hatch-egress-proxy:3128'] : [])],
});
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
const page = await ctx.newPage();
const consoleErrors = [], pageErrors = [], failedRequests = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('requestfailed', (r) => failedRequests.push(`${r.url()} :: ${r.failure()?.errorText || ''}`));

const t0 = Date.now();
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 10000 });
await page.click('#load-sample');
await page.check('#use-transformer');
await page.click('#generate');

let outcome = 'timeout';
let summary = '';
let pill = '';
try {
  await page.waitForFunction(() => {
    const p = document.getElementById('mode-pill').textContent;
    return p.includes('transformer') || p.includes('fallback');
  }, null, { timeout: 300000 });
  const st = await page.evaluate(() => window.__app.state());
  summary = st.summary;
  pill = await page.locator('#mode-pill').innerText();
  outcome = st.mode; // 'transformer' or 'fallback'
} catch (e) {
  outcome = 'timeout';
}
const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

// Is the summary abstractive? It must NOT be a verbatim copy of lesson sentences.
const lesson = await page.evaluate(() => document.getElementById('lesson').value);
const lessonSentences = lesson.split(/(?<=[.!?])\s+/).map((s) => s.trim());
const summarySentences = summary.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
const verbatim = summarySentences.filter((s) => lessonSentences.includes(s)).length;
const abstractive = outcome === 'transformer' && verbatim < summarySentences.length;

const result = {
  outcome, elapsedSec, pill,
  summary,
  summarySentences: summarySentences.length,
  verbatimSentences: verbatim,
  abstractive,
  consoleErrors, pageErrors, failedRequests,
  cards: (await page.evaluate(() => window.__app.state())).cards.length,
};
writeFileSync('/home/hatch/workspace/slay-hacks-build/flashforge/tests/model-test-output.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await browser.close();
process.exit(outcome === 'transformer' && abstractive ? 0 : 2);
