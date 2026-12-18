import { chromium } from 'playwright-core';
import fs from 'node:fs';
const outDir = '.shots/mobile';
fs.mkdirSync(outDir, { recursive: true });
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173/';
const width = Number(process.env.W || 390);
const height = Number(process.env.H || 844);
const prefix = process.env.PREFIX || 'm';

const browser = await chromium.launch({
  executablePath: edge,
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--window-size=1200,1000'],
});
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: width < 700, hasTouch: width < 700 });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) logs.push(m.text().slice(0, 200)); });
page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
const shot = async (name) => { await page.waitForTimeout(420); await page.screenshot({ path: `${outDir}/${prefix}-${name}.png` }); console.log('shot', name); };
const clickBtn = async (text, wait = 350) => {
  const loc = page.getByRole('button', { name: new RegExp(text) }).first();
  await loc.waitFor({ state: 'visible', timeout: 9000 });
  await loc.click();
  await page.waitForTimeout(wait);
};
const clearAuto = () => page.evaluate(() => { if (window.__auto) clearInterval(window.__auto); window.__auto = null; });
const installNeedleAuto = (scope) => page.evaluate((sel) => {
  if (window.__auto) clearInterval(window.__auto);
  window.__cool = 0;
  window.__auto = setInterval(() => {
    const root = document.querySelector(sel);
    if (!root) return;
    const needle = root.querySelector('.mg-needle'); const sweet = root.querySelector('.mg-zone--sweet');
    if (!needle || !sweet) return;
    const pos = parseFloat(needle.style.left || '0'); const width = parseFloat(sweet.style.width || '0');
    const center = parseFloat(sweet.style.left || '0') + width / 2; const now = performance.now();
    if (Math.abs(pos - center) < Math.min(1.5, width * 0.18) && now > (window.__cool || 0)) {
      window.__cool = now + 250;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    }
  }, 2);
}, scope);

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.clear(); } catch {} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3800);
  await shot('01-title');
  // scroll title to bottom to see content
  await page.locator('.titleScreen').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await shot('01b-title-bottom');
  await page.locator('.titleScreen').evaluate((el) => { el.scrollTop = 0; });
  await clickBtn('开始比赛', 1100);
  await page.waitForSelector('.castGrid');
  await shot('02-cast');
  await page.locator('.castScreen').evaluate((el) => { el.scrollTop = 520; });
  await shot('02b-cast-scrolled');
  await page.locator('.castCta__actions .btn--xl').scrollIntoViewIfNeeded();
  await clickBtn('进入第一回合', 1100);
  await page.waitForSelector('.steelGrid');
  await shot('03-steel');
  await clickBtn('确认钢材', 700);
  await page.waitForSelector('.workbench .techGrid');
  await shot('04-forge');
  await page.getByRole('button', { name: /折叠锻打/ }).first().click();
  await clickBtn('开炉锻打', 700);
  await page.waitForSelector('.workbench .mg.is-idle');
  await shot('05-forge-game');
  await page.locator('.workbench .mg .mg__hitBtn').click();
  await installNeedleAuto('.workbench .mg');
  await page.waitForSelector('.mediumGrid', { timeout: 35000 });
  await clearAuto();
  await shot('06-heat');
  await page.locator('.workbench__body').evaluate((el) => { el.scrollTop = 520; });
  await shot('06b-heat-scrolled');
  // jump to refine by using moderate choices
  await page.getByRole('button', { name: /覆土烧刃/ }).first().click();
  await clickBtn('控温入淬', 600);
  await page.waitForSelector('.heat.is-idle');
  await shot('07-heat-game');
  await page.locator('.heat .mg__hitBtn').click();
  await page.evaluate(() => {
    if (window.__auto) clearInterval(window.__auto);
    window.__cool = 0;
    window.__auto = setInterval(() => {
      const g = document.querySelector('.heat__dial g[transform^="rotate("]');
      if (!g) return; const m = g.getAttribute('transform').match(/rotate\(([-0-9.]+)/); if (!m) return;
      const now = performance.now();
      if (Math.abs(parseFloat(m[1])) < 3.5 && now > (window.__cool || 0)) { window.__cool = now + 900; window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })); }
    }, 3);
  });
  await page.waitForSelector('.angleGrid', { timeout: 15000 });
  await clearAuto();
  await shot('08-grind');
  await clickBtn('开动砂带机', 600);
  await page.waitForSelector('.workbench .mg.is-idle');
  await page.locator('.workbench .mg .mg__hitBtn').click();
  await installNeedleAuto('.workbench .mg');
  await page.waitForSelector('.refineGrid', { timeout: 35000 });
  await clearAuto();
  await page.waitForTimeout(400);
  await shot('09-refine');
  await page.locator('.workbench__body').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await shot('09b-refine-bottom');
  await clickBtn('直接送交评审', 1100);
  await page.waitForSelector('.judgeIntro', { timeout: 12000 });
  await shot('10-judging-intro');
  await clickBtn('请评委亮分', 2600);
  await shot('11-judging-scores');
  await page.locator('.judgingScreen').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await shot('11b-judging-scores-bottom');
  await page.locator('.judgingScreen').evaluate((el) => { el.scrollTop = 0; });
  await clickBtn('宣布淘汰结果', 2100);
  await shot('12-verdict');
  await page.locator('.judgingScreen').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await shot('12b-verdict-bottom');
  console.log('--- overflow check ---');
  const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));
  console.log(JSON.stringify(overflow));
  console.log('logs:', logs.join('\n') || '(none)');
} catch (e) {
  console.error('FAILED', e.message);
  await page.screenshot({ path: `${outDir}/${prefix}-error.png` }).catch(() => {});
  console.log((await page.locator('body').innerText().catch(() => '')).slice(0, 1000));
  console.log('logs:', logs.join('\n') || '(none)');
  process.exitCode = 1;
} finally { await browser.close(); }
