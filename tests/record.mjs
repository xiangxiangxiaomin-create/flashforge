// FlashForge demo video recorder, take 5 (Playwright screen recording).
// Same warm profile as take 4. Extended demo flow so the edited video lands
// in the 2-4 minute range: summary linger, two cards flipped, deck browsed,
// one card mastered (progress bar moves), two quiz answers (one right, one
// wrong — shows green and red), JSON export, "nothing uploaded" footer.
// The model-load wait is sped up in the ffmpeg edit, not cut.
import { chromium } from '/home/hatch/workspace/makefun-bounty/shots-tool/node_modules/playwright-core/index.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { writeFileSync } from 'node:fs';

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
  acceptDownloads: true,
  recordVideo: { dir: '/home/hatch/workspace/slay-hacks-build/flashforge/demo-video/raw', size: { width: 1280, height: 800 } },
});
const page = ctx.pages()[0] || await ctx.newPage();
const t0 = Date.now();
const steps = [];
const mark = (label) => { steps.push({ t: +((Date.now() - t0) / 1000).toFixed(1), label }); console.log(`[${steps.at(-1).t}s] ${label}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 10000 });
await page.evaluate((base) => {
  window.__app.setTransformersUrl(base + '/vendor/transformers.mjs');
  window.__app.setModelBase(base + '/vendor-models');
  window.__app.setWasmPaths(base + '/npm/onnxruntime-web@1.14.0/');
  const bar = document.createElement('div');
  bar.id = 'demo-caption';
  bar.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9999;max-width:88%;background:rgba(0,0,0,0.82);color:#fff;font:600 20px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;padding:10px 18px;border-radius:10px;pointer-events:none;text-align:center;box-shadow:0 2px 12px rgba(0,0,0,0.5)';
  document.body.append(bar);
  window.__setCaption = (t) => { document.getElementById('demo-caption').textContent = t; };
}, BASE);
const caption = (t) => page.evaluate((x) => window.__setCaption(x), t);
const jclick = (sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
const clickOption = (text) => page.evaluate((ans) => {
  [...document.querySelectorAll('#quiz-options button')].find((b) => b.textContent === ans).click();
}, text);

mark('recording start');
await caption('FlashForge — paste any lesson, get a study kit in seconds.');
await sleep(3000);

await page.click('#load-sample');
await caption('A 250-word lesson on photosynthesis. No account, no upload.');
await sleep(3000);

mark('generate clicked');
await caption('The transformer runs entirely in your browser — nothing is uploaded.');
await jclick('#generate');
await sleep(2000);
await caption('Model already downloaded and cached — first run takes about a minute.');
await page.waitForFunction(() => {
  const p = document.getElementById('mode-pill').textContent;
  return p.includes('transformer') || p.includes('fallback');
}, null, { timeout: 600000 });
mark('summary ready');
console.log('pill:', await page.locator('#mode-pill').innerText());

// --- summary ---
await page.locator('#summary-card').scrollIntoViewIfNeeded();
await caption('An abstractive summary — written by the model, not copied from the text.');
await sleep(8000);

// --- flashcards: flip, know, browse the deck, master the first card ---
await page.locator('#flashcards-card').scrollIntoViewIfNeeded();
await sleep(800);
await jclick('#flashcard');
await caption('Flashcards from the lesson’s key terms — click to flip.');
await sleep(3000);
await jclick('#know-btn');
await caption('Mark cards you know — progress is tracked.');
await sleep(2000);
await caption('Ten cards in this deck — browse through them.');
for (let i = 0; i < 9; i++) { await jclick('#next-card-btn'); await sleep(350); }
await jclick('#know-btn'); // second Know on card 0 -> mastered
await caption('Known twice — mastered. The progress bar fills up.');
await sleep(2500);

// --- quiz: one right, one wrong ---
await page.locator('#quiz-card').scrollIntoViewIfNeeded();
await sleep(800);
let st = await page.evaluate(() => window.__app.state());
await caption('Cloze quiz — fill in the missing term.');
await sleep(1200);
await clickOption(st.quiz[st.quizIndex].answer);
await sleep(3500);
await jclick('#next-q-btn');
await sleep(800);
st = await page.evaluate(() => window.__app.state());
const q2 = st.quiz[st.quizIndex];
await clickOption(q2.options.find((o) => o !== q2.answer));
await caption('Wrong? It turns red — and shows you the right answer.');
await sleep(3500);

// --- export + footer ---
await page.locator('#summary-card').scrollIntoViewIfNeeded();
await jclick('#download-deck');
await caption('Export your deck as JSON — free, offline, no account.');
await sleep(3000);
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await caption('Nothing is uploaded — everything runs in your browser.');
await sleep(4000);

await caption('FlashForge — built for SLAY HACKS 2026.');
await sleep(3000);
mark('recording end');

const videoPath = await page.video().path();
await ctx.close();
server.close();
writeFileSync('/home/hatch/workspace/slay-hacks-build/flashforge/demo-video/timings.json',
  JSON.stringify({ video: videoPath, steps }, null, 2));
console.log('raw video:', videoPath);
console.log(JSON.stringify(steps, null, 2));
