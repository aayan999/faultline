/**
 * End-to-end smoke + screenshot capture against a running Faultline server.
 * Usage: npm start (in another terminal), then: node scripts/screenshots.mjs
 * Uses playwright-core with a system Chromium/Chrome when available.
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:4317';
const candidates = [
  process.env.CHROME_PATH,
  '/opt/meta-chromium/chrome',
  '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));

mkdirSync(new URL('../screenshots', import.meta.url), { recursive: true });
const shot = (name) => new URL(`../screenshots/${name}`, import.meta.url).pathname;

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const errors = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('pageerror', (err) => errors.push(String(err)));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(3900); // let the hero cascade reach its later waves
await page.screenshot({ path: shot('01-landing-hero.png') });

await page.evaluate(() => document.querySelector('#how')?.scrollIntoView());
await page.waitForTimeout(1100);
await page.screenshot({ path: shot('02-landing-how.png') });

await page.evaluate(() => document.querySelector('#model')?.scrollIntoView());
await page.waitForTimeout(1100);
await page.screenshot({ path: shot('03-landing-model.png') });

await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
await page.screenshot({ path: shot('04-login.png') });
await page.getByRole('button', { name: /Enter the demo/ }).click();
await page.waitForURL('**/app');
await page.waitForSelector('.topo-svg');
await page.waitForTimeout(700);
await page.screenshot({ path: shot('05-workspace.png') });

await page.getByRole('button', { name: /Run the cascade/ }).click();
await page.waitForSelector('.score-dial', { timeout: 15000 });
await page.waitForTimeout(4200); // replay plays through the waves
await page.screenshot({ path: shot('06-cascade-results.png') });

const scoreText = await page.locator('.score-dial .value b').innerText();
console.log(`Resilience score shown in UI: ${scoreText}`);

await page.setViewportSize({ width: 390, height: 844 });
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1400);
await page.screenshot({ path: shot('07-landing-mobile.png') });
await page.goto(`${BASE}/app`, { waitUntil: 'networkidle' });
await page.waitForSelector('.topo-svg');
await page.waitForTimeout(600);
await page.screenshot({ path: shot('08-workspace-mobile.png') });

await browser.close();
if (errors.length) {
  console.error('Console errors captured:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('Screenshots written to screenshots/. No console errors.');
