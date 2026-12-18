import { chromium } from 'playwright-core';
import fs from 'node:fs';
const outDir = '.shots/modals';
fs.mkdirSync(outDir, { recursive: true });
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = 'http://127.0.0.1:5173/';
const W = Number(process.env.W || 1440), H = Number(process.env.H || 900);
const P = process.env.PREFIX || 'd';
const browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--window-size=1500,1000'] });
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, isMobile: W < 700, hasTouch: W < 700 });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text(); if (!t.includes('GL Driver') && !t.includes('PCFSoft')) logs.push(`[${m.type()}] ${t}`); } });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const shot = async (name) => { await page.waitForTimeout(420); await page.screenshot({ path: `${outDir}/${P}-${name}.png` }); console.log('shot', name); };

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.clear(); } catch {} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3400);

  // ---------------- 图鉴 ----------------
  await page.locator('.topbar button[title="锻造图鉴"]').click();
  await page.waitForSelector('.modalContent--codex');
  await page.waitForTimeout(450);
  await shot('01-codex-steel');
  for (const [tab, name] of [['材料', '02-codex-material'], ['锻造技巧', '03-codex-tech'], ['终极武器', '04-codex-weapon'], ['赛制与评委', '05-codex-rules']]) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(350);
    await shot(name);
  }
  await page.locator('.modalClose').click();
  await page.waitForTimeout(450);

  // ---------------- 玩法说明 ----------------
  await page.locator('.topbar button[title="玩法说明"]').click();
  await page.waitForSelector('.modalContent--help');
  await shot('06-help');
  // scroll body to bottom
  await page.locator('.modalContent--help .modalContent__body').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await shot('06b-help-bottom');
  await page.locator('.modalContent--help .modalContent__foot .btn').click();
  await page.waitForTimeout(450);

  // ---------------- 设置 ----------------
  await page.locator('.topbar button[title="设置"]').click();
  await page.waitForSelector('.modalContent--settings');
  await shot('07-settings');
  const sliders = page.locator('.modalContent--settings [role="slider"]');
  console.log('sliders:', await sliders.count());
  await sliders.nth(0).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await sliders.nth(1).focus();
  await page.keyboard.press('ArrowLeft');
  await page.locator('.toggleBtn').click();
  await page.locator('.nameInput').fill('铁手阿烬');
  await page.locator('.nameInput').blur();
  await page.locator('.difficultyCard', { hasText: '大师殿堂' }).click();
  await page.waitForTimeout(300);
  await shot('08-settings-changed');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('forge-legend-save-v1') || '{}'));
  console.log('saved:', JSON.stringify({ name: saved.name, difficulty: saved.difficulty, audio: saved.audio }));
  await page.locator('.modalContent--settings .modalContent__foot .btn').click();
  await page.waitForTimeout(500);
  console.log('difficulty button:', (await page.locator('.difficultyBtn').innerText()).replace(/\s+/g, ' '));
  console.log('name input:', await page.locator('.nameField input').inputValue());
  await shot('09-title-after-settings');

  // ---------------- 进入游戏并测试暂停 ----------------
  await page.locator('.titleActions__start').click();
  await page.waitForSelector('.castGrid', { timeout: 9000 });
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /进入第一回合/ }).first().click();
  await page.waitForSelector('.steelGrid', { timeout: 9000 });
  await page.waitForTimeout(500);
  await shot('10-forge-mobile-or-desktop');
  // 暂停
  await page.locator('.topbar button[title^="暂停"]').click();
  await page.waitForSelector('.modalContent--pause');
  const t1 = await page.locator('.topbar .timer__digits').innerText();
  await page.waitForTimeout(2300);
  const t2 = await page.locator('.topbar .timer__digits').innerText();
  console.log('timer while paused:', t1, '->', t2, t1 === t2 ? 'PAUSED OK' : 'NOT PAUSED');
  await shot('11-pause');
  await page.locator('.modalContent--pause .modalContent__foot .btn').click();
  await page.waitForTimeout(2300);
  const t3 = await page.locator('.topbar .timer__digits').innerText();
  console.log('timer after resume:', t3, t3 !== t2 ? 'RESUMED OK' : 'NOT RESUMED');
  // 游戏内打开图鉴并确认计时暂停
  await page.locator('.topbar button[title="锻造图鉴"]').click();
  await page.waitForSelector('.modalContent--codex');
  const t4 = await page.locator('.topbar .timer__digits').innerText();
  await page.waitForTimeout(1500);
  const t5 = await page.locator('.topbar .timer__digits').innerText();
  console.log('timer while codex open:', t4, '->', t5, t4 === t5 ? 'PAUSED OK' : 'NOT PAUSED');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  console.log('logs:', logs.join('\n') || '(none)');
  console.log('overflow:', await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })));
} catch (e) {
  console.error('FAILED:', e.message);
  await page.screenshot({ path: `${outDir}/${P}-error.png` }).catch(() => {});
  console.log((await page.locator('body').innerText().catch(() => '')).slice(0, 900));
  console.log('logs:', logs.join('\n') || '(none)');
  process.exitCode = 1;
} finally { await browser.close(); }
