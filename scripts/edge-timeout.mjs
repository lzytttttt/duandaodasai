import { chromium } from 'playwright-core';
import fs from 'node:fs';
const outDir = '.shots/edge';
fs.mkdirSync(outDir, { recursive: true });
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required', '--window-size=1440,900'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push('[error] ' + m.text().slice(0, 300)); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const shot = async (n) => { await page.waitForTimeout(450); await page.screenshot({ path: `${outDir}/${n}.png` }); console.log('shot', n); };
try {
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3200);
  // 第一下点击解锁音频
  await page.locator('.titleActions__start').click();
  await page.waitForTimeout(1500);
  const audioState = await page.evaluate(() => window.__forgeAudio?.getState?.());
  console.log('audio state after first click:', JSON.stringify(audioState));
  await page.waitForSelector('.castGrid');
  await page.getByRole('button', { name: /进入第一回合/ }).first().click();
  await page.waitForSelector('.steelGrid');
  await page.waitForTimeout(500);
  // 直接确认钢材，进入锻打准备，然后让时间耗尽（测试超时自动收尾）
  await page.getByRole('button', { name: /确认钢材/ }).first().click();
  await page.waitForSelector('.workbench .techGrid');
  await page.evaluate(() => window.__forgeStore.setState({ timeLeftMs: 900 }));
  await page.waitForTimeout(1700);
  const state = await page.evaluate(() => {
    const s = window.__forgeStore.getState();
    return { screen: s.screen, round: s.round, judgingRound: s.judgingRound, timeLeftMs: s.timeLeftMs, hasBlade: Boolean(s.blade), bladeMetrics: s.blade?.metrics, flaws: s.blade?.flaws?.map(f => f.id), evalKeys: s.evaluation ? Object.keys(s.evaluation.judgeAvg) : null, eliminatedId: s.evaluation?.eliminatedId, ranking: s.evaluation?.ranking, playerAlive: s.episode?.smiths.find(x => x.isPlayer)?.alive, feedLast: s.feed.slice(-3).map(f => f.text) };
  });
  console.log('after timeout state:', JSON.stringify(state, null, 1));
  await shot('01-timeout-judging-intro');
  await page.getByRole('button', { name: /请评委亮分/ }).click();
  await page.waitForTimeout(2500);
  await shot('02-timeout-judging-scores');
  await page.getByRole('button', { name: /宣布淘汰结果/ }).click();
  await page.waitForTimeout(2100);
  await shot('03-timeout-verdict');
  console.log('verdict text:', (await page.locator('.roundVerdict').innerText()).replace(/\s+/g, ' ').slice(0, 260));
  const cont = await page.locator('.verdict__foot .btn').innerText();
  console.log('continue:', cont.trim());
  await page.locator('.verdict__foot .btn').click();
  await page.waitForTimeout(1600);
  const endState = await page.evaluate(() => { const s = window.__forgeStore.getState(); return { screen: s.screen, outcome: s.finaleOutcome, eliminatedRound: s.eliminatedRound, career: s.career, episodeFinalized: s.episodeFinalized }; });
  console.log('end state:', JSON.stringify(endState, null, 1));
  await shot('04-eliminated-finale');
  console.log('finale text:', (await page.locator('.finaleScreen').innerText()).replace(/\s+/g, ' ').slice(0, 380));
  // 下一集
  await page.locator('.finaleActions .btn--xl').click();
  await page.waitForSelector('.castGrid', { timeout: 8000 });
  await page.waitForTimeout(900);
  await shot('05-episode2-cast');
  const next = await page.evaluate(() => { const s = window.__forgeStore.getState(); return { ep: s.episode?.number, themeId: s.episode?.themeId, weaponId: s.episode?.weaponId, playerName: s.playerName, screen: s.screen }; });
  console.log('next episode:', JSON.stringify(next));
  console.log('logs:', logs.join('\n') || '(none)');
} catch (e) {
  console.error('FAILED', e.message);
  await page.screenshot({ path: `${outDir}/timeout-error.png` }).catch(() => {});
  console.log((await page.locator('body').innerText().catch(() => '')).slice(0, 900));
  console.log('logs:', logs.join('\n') || '(none)');
  process.exitCode = 1;
} finally { await browser.close(); }
