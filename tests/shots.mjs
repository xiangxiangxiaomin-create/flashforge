// FlashForge screenshots: 4 desktop shots (input+sample, summary, flashcards, quiz).
import { chromium } from '/home/hatch/workspace/makefun-bounty/shots-tool/node_modules/playwright-core/index.mjs';

const BASE = 'http://localhost:8083';
const SHELL = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const OUT = '/home/hatch/workspace/slay-hacks-build/flashforge/screenshots';

const browser = await chromium.launch({ executablePath: SHELL, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 10000 });

// 1. Input + sample lesson
await page.click('#load-sample');
await page.screenshot({ path: `${OUT}/01-input-sample.png` });

// 2. Generate (extractive) -> summary
await page.uncheck('#use-transformer');
await page.click('#generate');
await page.waitForFunction(() => window.__app.state().resultsVisible, null, { timeout: 10000 });
await page.locator('#summary-card').scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/02-summary.png` });

// 3. Flashcards — flip the first card to show its back (the sentence)
await page.locator('#flashcards-card').scrollIntoViewIfNeeded();
await page.click('#flashcard');
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/03-flashcards.png` });

// 4. Quiz — answer the first question correctly, show green + score
await page.locator('#quiz-card').scrollIntoViewIfNeeded();
const q = (await page.evaluate(() => window.__app.state())).quiz[0];
await page.locator('#quiz-options button', { hasText: q.answer }).first().click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/04-quiz.png` });

await browser.close();
console.log('screenshots done');
