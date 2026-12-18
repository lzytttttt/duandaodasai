import { chromium } from 'playwright-core';
import fs from 'node:fs';
fs.mkdirSync('.shots/prod', { recursive: true });
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required', '--window-size=1500,1000'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text(); if (!t.includes('GL Driver')) logs.push(`[${m.type()}] ${t.slice(0, 240)}`); } });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const shot = async (n) => { await page.waitForTimeout(450); await page.screenshot({ path: `.shots/prod/${n}.png` }); console.log('shot', n); };
try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3800);
  const hasDevHook = await page.evaluate(() => '__forgeStore' in window);
  console.log('dev hook in prod:', hasDevHook, '(expected false)');
  await page.evaluate(() => document.fonts?.ready);
  await shot('01-prod-title');
  await page.locator('.titleActions__start').click();
  await page.waitForSelector('.castGrid', { timeout: 9000 });
  await shot('02-prod-cast');
  await page.getByRole('button', { name: /进入第一回合/ }).first().click();
  await page.waitForSelector('.steelGrid', { timeout: 9000 });
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /1080 高碳钢/ }).first().click().catch(() => {});
  await page.getByRole('button', { name: /确认钢材/ }).first().click();
  await page.waitForSelector('.workbench .techGrid', { timeout: 8000 });
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /折叠锻打/ }).first().click();
  await page.getByRole('button', { name: /开炉锻打/ }).first().click();
  await page.waitForSelector('.workbench .mg.is-idle', { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot('03-prod-minigame');
  await page.locator('.workbench .mg__hitBtn').click();
  // 简单按空格若干次，验证音效/锤击不报错
  for (let i = 0; i < 4; i++) { await page.waitForTimeout(600); await page.keyboard.press('Space'); }
  await page.waitForTimeout(900);
  await shot('04-prod-minigame-after');
  console.log('title:', await page.title());
  console.log('logs:', logs.join('\n') || '(none)');
} catch (e) {
  console.error('FAILED', e.message);
  await page.screenshot({ path: '.shots/prod/error.png' }).catch(() => {});
  console.log('logs:', logs.join('\n') || '(none)');
  process.exitCode = 1;
} finally { await browser.close(); }
