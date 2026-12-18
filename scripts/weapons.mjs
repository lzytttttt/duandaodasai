import { chromium } from 'playwright-core';
import fs from 'node:fs';
const outDir = '.shots/weapons';
fs.mkdirSync(outDir, { recursive: true });
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--window-size=1500,1000'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text(); if (!t.includes('GL Driver') && !t.includes('PCFSoft')) logs.push(`[${m.type()}] ${t.slice(0, 200)}`); } });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
try {
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3200);
  const info = [];
  for (let n = 1; n <= 8; n++) {
    const data = await page.evaluate((epNum) => {
      const store = window.__forgeStore;
      store.getState().startEpisode(epNum);
      store.setState({ screen: 'weaponReveal', shot: 'weaponReveal', round: 3, judgingRound: null, evaluation: null, modal: null });
      const s = store.getState();
      return { ep: epNum, themeId: s.episode.themeId, weaponId: s.episode.weaponId, name: document.querySelector('.revealPanel__name')?.textContent };
    }, n);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${outDir}/ep${n}-${data.weaponId}.png` });
    info.push(data);
    console.log('shot', JSON.stringify(data));
  }
  // 顺便检查 3D 画面非黑 / 帧率
  const perf = await page.evaluate(() => new Promise((resolve) => {
    let frames = 0; const t0 = performance.now();
    const loop = (t) => { frames++; if (t - t0 < 2000) requestAnimationFrame(loop); else resolve({ frames, ms: Math.round(t - t0), fps: Math.round((frames * 1000) / (t - t0)) }); };
    requestAnimationFrame(loop);
  }));
  console.log('perf:', JSON.stringify(perf));
  console.log('logs:', logs.join('\n') || '(none)');
} catch (e) { console.error('FAILED', e.message); console.log(logs.join('\n')); process.exitCode = 1; } finally { await browser.close(); }
