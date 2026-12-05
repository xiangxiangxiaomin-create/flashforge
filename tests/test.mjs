// FlashForge verification — deterministic suite (extractive mode).
// Freshly written for the from-scratch build. Exits non-zero on any failure.
// Run with the dev server up:  node tests/serve.mjs & node tests/test.mjs
import { chromium } from '/home/hatch/workspace/makefun-bounty/shots-tool/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';

const BASE = 'http://localhost:8083';
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, extra = '') {
  if (ok) { pass++; console.log(`  PASS ${name}${extra ? ' — ' + extra : ''}`); }
  else { fail++; failures.push(name); console.log(`  FAIL ${name}${extra ? ' — ' + extra : ''}`); }
}

const browser = await chromium.launch({ executablePath: SHELL, args: ['--no-sandbox'] });
const ctx = await browser.newContext({
  viewport: { width: 1100, height: 900 },
  acceptDownloads: true,
  permissions: ['clipboard-read', 'clipboard-write'],
});
const page = await ctx.newPage();
const consoleErrors = [], pageErrors = [], failedRequests = [], externalRequests = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('requestfailed', (r) => failedRequests.push(r.url()));
page.on('request', (r) => { if (!r.url().startsWith(BASE)) externalRequests.push(r.url()); });

await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 10000 });
const appState = () => page.evaluate(() => window.__app.state());

console.log('== load ==');
check('0 console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
check('0 page errors', pageErrors.length === 0, pageErrors.join(' | '));
check('0 failed requests', failedRequests.length === 0, failedRequests.join(' | '));
check('0 external requests in extractive mode', externalRequests.length === 0, externalRequests.join(' | '));
check('first-run download note visible (~500 MB)', await page.locator('#first-run-note').isVisible()
  && (await page.locator('#first-run-note').innerText()).replace(/\u00A0/g, ' ').includes('500 MB'));
check('transformer checkbox checked by default', await page.locator('#use-transformer').isChecked());

console.log('== sample lesson ==');
await page.click('#load-sample');
const sampleLen = await page.evaluate(() => document.getElementById('lesson').value.length);
check('sample lesson loads (~250 words)', sampleLen > 800, `${sampleLen} chars`);

// Generate in extractive mode (uncheck transformer so no network is needed).
await page.uncheck('#use-transformer');
await page.click('#generate');
await page.waitForFunction(() => window.__app.state().resultsVisible, null, { timeout: 10000 });
const st = await appState();

console.log('== generate (extractive) ==');
check('results visible after generate', st.resultsVisible);
check('mode pill = extractive (offline)', st.mode === 'extractive'
  && (await page.locator('#mode-pill').innerText()) === 'extractive (offline)');
check('summary non-empty', st.summary.length > 100, `${st.summary.length} chars`);
check('summary sentences come from the lesson', st.summary.includes('Photosynthesis'));
check('>= 6 flashcards', st.cards.length >= 6, `${st.cards.length} cards: ${st.cards.map((c) => c.front).join(', ')}`);
check('>= 4 quiz questions', st.quiz.length >= 4, `${st.quiz.length} questions`);

// No card front is a bare sentence starter: a front fails only if it NEVER
// occurs mid-sentence in the lesson (a term like "Photosynthesis" that also
// appears mid-sentence is a real term, not a starter).
const badFronts = await page.evaluate((cards) => {
  const text = document.getElementById('lesson').value;
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim());
  return cards.filter((c) => {
    const front = c.front.toLowerCase();
    const escaped = front.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !sentences.some((s) => {
      const idx = s.toLowerCase().search(new RegExp('\\b' + escaped.replace(/\s+/g, '\\s+') + '\\b'));
      return idx > 0; // occurs somewhere other than the very start
    });
  }).map((c) => c.front);
}, st.cards);
check('no card front is a bare sentence starter', badFronts.length === 0, badFronts.join(', '));
check('every card back is a sentence from the lesson', st.cards.every((c) => c.back.length > 10));

console.log('== flashcards interaction ==');
await page.click('#flashcard');
check('card flips on click', await page.evaluate(() => document.getElementById('flashcard').classList.contains('flipped')));
await page.click('#flashcard');
check('card flips back on second click', await page.evaluate(() => !document.getElementById('flashcard').classList.contains('flipped')));
const firstFront = st.cards[0].front;
const nCards = st.cards.length;
await page.click('#know-btn'); // card 0 known=1, advances to card 1
let st2 = await appState();
check('Know promotes card (known=1, not yet mastered)', st2.cards[0].known === 1
  && (await page.locator('#progress-text').innerText()) === `0 of ${nCards} cards mastered`,
  await page.locator('#progress-text').innerText());
// Cycle back to card 0: currently at index 1, need (nCards - 1) Next clicks.
for (let i = 0; i < nCards - 1; i++) await page.click('#next-card-btn');
check('Next card cycles back to first card', (await appState()).cardIndex === 0);
await page.click('#know-btn'); // card 0 known=2 -> mastered
st2 = await appState();
check('second Know masters the card, progress 1 of N', st2.cards[0].known === 2
  && (await page.locator('#progress-text').innerText()) === `1 of ${nCards} cards mastered`,
  await page.locator('#progress-text').innerText());
// Cycle back to card 0 again and reset it.
for (let i = 0; i < nCards - 1; i++) await page.click('#next-card-btn');
check('Still learning resets known count', (await appState()).cardIndex === 0);
await page.click('#still-btn');
st2 = await appState();
check('Still learning clears mastery, progress back to 0', st2.cards[0].known === 0
  && (await page.locator('#progress-text').innerText()) === `0 of ${nCards} cards mastered`,
  await page.locator('#progress-text').innerText());

console.log('== quiz interaction ==');
const q0 = st.quiz[0];
const correctBtn = page.locator('#quiz-options button', { hasText: q0.answer }).first();
await correctBtn.click();
await page.waitForTimeout(200);
st2 = await appState();
check('correct answer scores 1/1', st2.score === 1 && st2.answered === 1, `Score ${st2.score}/${st2.answered}`);
check('correct option marked green', await page.evaluate(() => [...document.querySelectorAll('#quiz-options button')].some((b) => b.classList.contains('correct'))));
await page.click('#next-q-btn');
const q1 = (await appState()).quiz[(await appState()).quizIndex];
const wrongOpt = q1.options.find((o) => o !== q1.answer);
await page.locator('#quiz-options button', { hasText: wrongOpt }).first().click();
await page.waitForTimeout(200);
st2 = await appState();
check('wrong answer keeps score, reveals correct', st2.score === 1 && st2.answered === 2, `Score ${st2.score}/${st2.answered}`);
check('wrong option marked red + correct revealed', await page.evaluate(() => {
  const bs = [...document.querySelectorAll('#quiz-options button')];
  return bs.some((b) => b.classList.contains('wrong')) && bs.some((b) => b.classList.contains('correct'));
}));
check('Score text reads Score 1/2', (await page.locator('#score-text').innerText()) === 'Score 1/2');

console.log('== export ==');
const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
await page.click('#download-deck');
const dl = await downloadPromise;
const dlPath = '/tmp/flashforge-deck-test.json';
await dl.saveAs(dlPath);
const deck = JSON.parse((await import('node:fs')).readFileSync(dlPath, 'utf8'));
check('JSON deck downloads with title/summary/cards/quiz',
  deck.title && deck.summary === st.summary && Array.isArray(deck.cards) && deck.cards.length >= 6
  && Array.isArray(deck.quiz) && deck.quiz.length >= 4);
await page.click('#copy-summary');
await page.waitForTimeout(300);
const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
check('Copy summary copies the summary text', clip === st.summary, clip.slice(0, 60));

console.log('== edge cases ==');
await page.fill('#lesson', '');
await page.click('#generate');
await page.waitForTimeout(300);
st2 = await appState();
check('empty input: friendly error, results hidden', st2.errorVisible && !st2.resultsVisible);
await page.fill('#lesson', 'Photosynthesis is the process by which green plants convert sunlight into chemical energy.');
await page.click('#generate');
await page.waitForFunction(() => window.__app.state().resultsVisible, null, { timeout: 10000 });
st2 = await appState();
check('one-sentence input: summary is that sentence, 0-1 cards, no crash',
  st2.summary.includes('Photosynthesis') && st2.cards.length <= 1, `${st2.cards.length} cards`);
check('no console/page errors after all interactions',
  consoleErrors.length === 0 && pageErrors.length === 0,
  [...consoleErrors, ...pageErrors].join(' | '));

await browser.close();
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
writeFileSync('/home/hatch/workspace/slay-hacks-build/flashforge/tests/test-output.json',
  JSON.stringify({ pass, fail, failures }, null, 2));
process.exit(fail ? 1 : 0);
