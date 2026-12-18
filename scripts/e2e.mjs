import { chromium } from 'playwright-core';
import fs from 'node:fs';

const prefix = process.env.SHOT_PREFIX || '';
const outDir = prefix ? `.shots/${prefix}` : '.shots';
fs.mkdirSync(outDir, { recursive: true });
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173/';
const VIEW_W = Number(process.env.VIEW_W || 1440);
const VIEW_H = Number(process.env.VIEW_H || 900);
const mobile = VIEW_W < 700;

const browser = await chromium.launch({
  executablePath: edge,
  headless: true,
  args: [
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--use-angle=d3d11',
    '--autoplay-policy=no-user-gesture-required',
    `--window-size=${Math.max(1000, VIEW_W + 100)},${Math.max(900, VIEW_H + 100)}`,
  ],
});
const context = await browser.newContext({
  viewport: { width: VIEW_W, height: VIEW_H },
  deviceScaleFactor: 1,
  isMobile: mobile,
  hasTouch: mobile,
});
const page = await context.newPage();
const logs = [];
page.on('console', (msg) => {
  const t = msg.type();
  if (t === 'error' || t === 'warning') {
    const text = msg.text();
    if (!text.includes('GL Driver Message') && !text.includes('PCFSoftShadowMap') && !text.includes('404')) {
      logs.push(`[${t}] ${text}`);
    }
  }
});
page.on('pageerror', (err) => logs.push(`[pageerror] ${err.message}\n${(err.stack || '').split('\n').slice(0, 4).join('\n')}`));

const shot = async (name) => {
  await page.waitForTimeout(420);
  await page.screenshot({ path: `${outDir}/${name}.png` });
  console.log('shot:', name);
};
const clickBtn = async (text, opts = {}) => {
  const loc = page.getByRole('button', { name: new RegExp(text) }).first();
  await loc.waitFor({ state: 'visible', timeout: opts.timeout || 8000 });
  await loc.click();
  await page.waitForTimeout(opts.wait ?? 320);
};
const waitSel = async (selector, timeout = 30000) => {
  await page.waitForSelector(selector, { state: 'visible', timeout });
  await page.waitForTimeout(300);
};
const clearAuto = async () => {
  await page.evaluate(() => {
    if (window.__auto) clearInterval(window.__auto);
    window.__auto = null;
  });
};
const installNeedleAuto = async (scopeSel) => {
  await page.evaluate((scope) => {
    if (window.__auto) clearInterval(window.__auto);
    window.__cool = 0;
    window.__auto = setInterval(() => {
      const root = document.querySelector(scope);
      if (!root) return;
      const needle = root.querySelector('.mg-needle');
      const sweet = root.querySelector('.mg-zone--sweet');
      if (!needle || !sweet) return;
      const pos = parseFloat(needle.style.left || '0');
      const width = parseFloat(sweet.style.width || '0');
      const center = parseFloat(sweet.style.left || '0') + width / 2;
      const now = performance.now();
      if (Math.abs(pos - center) < Math.min(1.5, width * 0.18) && now > (window.__cool || 0)) {
        window.__cool = now + 250;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      }
    }, 2);
  }, scopeSel);
};
const installHeatAuto = async () => {
  await page.evaluate(() => {
    if (window.__auto) clearInterval(window.__auto);
    window.__cool = 0;
    window.__auto = setInterval(() => {
      const g = document.querySelector('.heat__dial g[transform^="rotate("]');
      if (!g) return;
      const m = g.getAttribute('transform').match(/rotate\(([-0-9.]+)/);
      if (!m) return;
      const deg = parseFloat(m[1]);
      const now = performance.now();
      if (Math.abs(deg) < 3.5 && now > (window.__cool || 0)) {
        window.__cool = now + 900;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      }
    }, 3);
  });
};

const runRhythm = async (ctaText, scope = '.workbench .mg', shotPrefix = null) => {
  await clickBtn(ctaText, { wait: 600 });
  await waitSel(`${scope}.is-idle`);
  if (shotPrefix) await shot(`${shotPrefix}-idle`);
  await page.locator(`${scope} .mg__hitBtn`).click();
  await installNeedleAuto(scope);
};

const runHeat = async (ctaText, shotPrefix = null) => {
  await clickBtn(ctaText, { wait: 500 });
  await waitSel('.heat.is-idle');
  if (shotPrefix) await shot(`${shotPrefix}-idle`);
  await page.locator('.heat .mg__hitBtn').click();
  await installHeatAuto();
};

const text = async (selector) => (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim();

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.evaluate(() => { try { localStorage.clear(); } catch {} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3600);
  await page.evaluate(() => document.fonts?.ready);
  await shot('01-title');

  // ------------------------------------------------------------ 赛前亮相
  await clickBtn('开始比赛', { wait: 1000 });
  await waitSel('.castGrid');
  await shot('02-cast');

  // ------------------------------------------------------------ 第一回合
  await clickBtn('进入第一回合', { wait: 1000 });
  await waitSel('.steelGrid');
  await shot('03-r1-steel');

  await clickBtn('确认钢材', { wait: 650 });
  await waitSel('.workbench .techGrid');
  await shot('04-r1-forge');

  await page.getByRole('button', { name: /折叠锻打/ }).first().click();
  await page.getByRole('button', { name: /冷锻/ }).first().click();
  await page.waitForTimeout(250);
  await shot('05-r1-forge-selected');
  await runRhythm('开炉锻打', '.workbench .mg', '06-r1-forge');
  await waitSel('.mediumGrid', 35000);
  await clearAuto();
  await shot('07-r1-heat');

  await page.getByRole('button', { name: /聚合物淬火液/ }).first().click();
  await page.getByRole('button', { name: /覆土烧刃/ }).first().click();
  await page.getByRole('button', { name: /多次回火/ }).first().click();
  await page.waitForTimeout(250);
  await shot('08-r1-heat-selected');
  await runHeat('控温入淬', '09-r1-heat');
  await waitSel('.angleGrid', 20000);
  await clearAuto();
  await shot('10-r1-grind');

  await page.getByRole('button', { name: /蛤刃研磨/ }).first().click();
  await page.getByRole('button', { name: /镜面研磨/ }).first().click();
  await page.waitForTimeout(250);
  await shot('11-r1-grind-selected');
  await runRhythm('开动砂带机', '.workbench .mg', null);
  await waitSel('.refineGrid', 35000);
  await clearAuto();
  await shot('12-r1-refine');

  await page.getByRole('button', { name: /细磨刃口/ }).first().click();
  await page.waitForTimeout(300);
  await shot('13-r1-refine-selected');
  await clickBtn('精修并送检', { wait: 1000 });
  await waitSel('.judgeIntro');
  await shot('14-r1-judging-intro');

  await clickBtn('请评委亮分', { wait: 2600 });
  await shot('15-r1-judging-scores');
  // 点击一位对手查看点评
  await page.locator('.scoreRow').nth(1).click();
  await page.waitForTimeout(450);
  await shot('16-r1-judging-rival-detail');
  await clickBtn('宣布淘汰结果', { wait: 2000 });
  await shot('17-r1-judging-verdict');
  console.log('R1 verdict:', (await text('.roundVerdict')).slice(0, 420));
  const cont1 = await text('.verdict__foot .btn');
  console.log('R1 continue:', cont1);
  await clickBtn(cont1.replace(/\s+/g, ''), { wait: 1400 });
  await waitSel('.forge-layout--r2');
  await shot('18-r2-handle');

  // ------------------------------------------------------------ 第二回合
  await page.getByRole('button', { name: /鹿角/ }).first().click();
  await page.waitForTimeout(300);
  await shot('19-r2-handle-selected');
  await clickBtn('确认.*护手', { wait: 700 });
  await waitSel('.workbench .techGrid');
  await shot('20-r2-assembly');

  await page.getByRole('button', { name: /黄铜销钉铆接/ }).first().click();
  await page.waitForTimeout(250);
  await runRhythm('开始装配', '.workbench .mg', '21-r2-assembly');
  await waitSel('.finishGrid', 25000);
  await clearAuto();
  await shot('22-r2-contour');

  await page.getByRole('button', { name: /蜂蜡油润/ }).first().click();
  await page.waitForTimeout(250);
  await shot('23-r2-contour-selected');
  await runRhythm('开始塑形', '.workbench .mg', '24-r2-contour');
  await waitSel('.refineGrid', 25000);
  await clearAuto();
  await shot('25-r2-refine');

  await page.getByRole('button', { name: /精细抛光/ }).first().click();
  await page.waitForTimeout(300);
  await shot('26-r2-refine-selected');
  await clickBtn('精修并送检', { wait: 1000 });
  await waitSel('.judgeIntro');
  await shot('27-r2-judging-intro');
  await clickBtn('请评委亮分', { wait: 2400 });
  await shot('28-r2-judging-scores');
  await clickBtn('宣布淘汰结果', { wait: 2000 });
  await shot('29-r2-judging-verdict');
  console.log('R2 verdict:', (await text('.roundVerdict')).slice(0, 420));
  const cont2 = await text('.verdict__foot .btn');
  console.log('R2 continue:', cont2);
  await clickBtn(cont2.replace(/\s+/g, ''), { wait: 1500 });

  // ------------------------------------------------------------ 武器揭晓
  await waitSel('.revealPanel');
  await shot('30-weapon-reveal');
  console.log('Weapon:', await text('.revealPanel__name'));

  // ------------------------------------------------------------ 决赛
  await clickBtn('回到锻造坊', { wait: 1200 });
  await waitSel('.workbench--final');
  await shot('31-final-steel');
  await clickBtn('确认钢坯', { wait: 650 });
  await waitSel('.workbench .techGrid');
  await shot('32-final-forge');

  await page.getByRole('button', { name: /折叠锻打/ }).first().click();
  await page.getByRole('button', { name: /冷锻/ }).first().click();
  await page.waitForTimeout(250);
  await runRhythm('开炉锻造', '.workbench .mg', '33-final-forge');
  await waitSel('.mediumGrid', 40000);
  await clearAuto();
  await shot('34-final-heat');

  await page.getByRole('button', { name: /聚合物淬火液/ }).first().click();
  await page.getByRole('button', { name: /覆土烧刃/ }).first().click();
  await page.getByRole('button', { name: /多次回火/ }).first().click();
  await page.waitForTimeout(250);
  await runHeat('控温入淬', '35-final-heat');
  await waitSel('.angleGrid', 20000);
  await clearAuto();
  await shot('36-final-grind');

  await page.getByRole('button', { name: /蛤刃研磨/ }).first().click();
  await page.waitForTimeout(250);
  await runRhythm('开动砂带机', '.workbench .mg', null);
  await waitSel('.pkgGrid', 40000);
  await clearAuto();
  await shot('37-final-handle');

  await page.locator('.pkgCard').first().click();
  await page.waitForTimeout(350);
  await shot('38-final-handle-selected');
  await clickBtn('装配握柄', { wait: 700 });
  await waitSel('.refineGrid');
  await shot('39-final-refine');

  await page.getByRole('button', { name: /刃口精研/ }).first().click();
  await page.waitForTimeout(350);
  await shot('40-final-refine-selected');
  await clickBtn('完成终极锻造', { wait: 1100 });
  await waitSel('.testBrief');
  await shot('41-tests-brief-1');

  // ------------------------------------------------------------ 三项测试
  for (let i = 0; i < 3; i++) {
    const n = i + 1;
    if (i > 0) await shot(`41-tests-brief-${n}`);
    console.log(`Test ${n} brief:`, (await text('.testBrief')).slice(0, 160));
    await clickBtn('凝神，开始测试', { wait: 500 });
    await waitSel('.testmg.is-idle');
    await shot(`42-test-${n}-idle`);
    await page.locator('.testmg .mg__hitBtn').click();
    await installNeedleAuto('.testmg');
    await page.waitForTimeout(300);
    await shot(`43-test-${n}-swing`);
    await page.getByText('评委正在检查').first().waitFor({ state: 'visible', timeout: 15000 });
    await clearAuto();
    await shot(`44-test-${n}-pending`);
    await page.waitForSelector('.testResult__hero', { state: 'visible', timeout: 10000 });
    await page.waitForTimeout(1100);
    await shot(`45-test-${n}-result`);
    console.log(`Test ${n} result:`, (await text('.testResult')).slice(0, 220));
    const nextLabel = i < 2 ? `下一项：${['强度测试', '锋利测试'][i]}` : '三项测试完成';
    await clickBtn(nextLabel, { wait: 800 });
  }

  // ------------------------------------------------------------ 最终评审
  await waitSel('.judgeIntro');
  await shot('46-final-judging-intro');
  await clickBtn('亮出工艺评审分', { wait: 2000 });
  await shot('47-final-judging-craft');
  await clickBtn('亮出实战测试成绩', { wait: 2300 });
  await shot('48-final-judging-tests');
  await clickBtn('揭晓最终冠军', { wait: 2700 });
  await shot('49-final-judging-verdict');
  console.log('Final verdict:', (await text('.finalVerdict')).slice(0, 450));
  const cont3 = await text('.verdict__foot .btn');
  console.log('Final continue:', cont3);
  await clickBtn(cont3.replace(/\s+/g, ''), { wait: 1700 });
  await waitSel('.finaleHero');
  await shot('50-finale');
  console.log('Finale:', (await text('.finaleHero')).slice(0, 260));
  console.log('Finale card:', (await text('.finaleCard')).slice(0, 300));

  // 下一集
  const nextBtn = await text('.finaleActions .btn--xl');
  console.log('Next button:', nextBtn);
  await page.locator('.finaleActions .btn--xl').click();
  await page.waitForTimeout(1300);
  await waitSel('.castGrid');
  await shot('51-next-episode-cast');
  console.log('Next cast:', (await text('.castHead')).slice(0, 160));

  console.log('--- console logs ---');
  console.log(logs.join('\n') || '(none)');
} catch (err) {
  console.error('E2E FAILED:', err.message);
  await page.screenshot({ path: `${outDir}/error.png` }).catch(() => {});
  console.log('--- page text ---');
  console.log((await page.locator('body').innerText().catch(() => '')).slice(0, 1600));
  console.log('--- console logs ---');
  console.log(logs.join('\n') || '(none)');
  process.exitCode = 1;
} finally {
  await browser.close();
}
