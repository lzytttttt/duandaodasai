import { chromium } from 'playwright-core';
import fs from 'node:fs';
const outDir = '.shots/targets';
fs.mkdirSync(outDir, { recursive: true });
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--window-size=1500,1000'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text(); if (!t.includes('GL Driver') && !t.includes('PCFSoft')) logs.push(`[${m.type()}] ${t.slice(0, 200)}`); } });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const cases = [
  { ep: 2, pkg: 'viking_ash', shots: ['testKill', 'testStrength', 'testSharpness'], tag: 'vikingAxe' },
  { ep: 6, pkg: 'scimitar_bone', shots: ['testKill', 'testStrength', 'testSharpness'], tag: 'scimitar' },
  { ep: 7, pkg: 'zweihander_leather', shots: ['testKill', 'testStrength', 'testSharpness'], tag: 'zweihander' },
];
try {
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  for (const c of cases) {
    const info = await page.evaluate(({ ep, pkg }) => {
      let s = window.__forgeStore.getState();
      s.startEpisode(ep);
      s.beginRound1();
      s.commitSteel('5160'); s.startForge(['coldforge', 'sanmai']); s.finishForge(93);
      s.startHeat('polymer', ['clayhamon', 'doubletemper']); s.finishHeat('perfect');
      s.startGrind(20, ['convex', 'mirror']); s.finishGrind(93); s.submitRound1('hone');
      let st = window.__forgeStore.getState();
      if (!st.episode.smiths.find(x => x.isPlayer).alive) return { err: 'eliminated R1', evalr: st.evaluation?.ranking };
      st.continueAfterJudging();
      s = window.__forgeStore.getState();
      s.commitHandle('brass_guard', 'antler'); s.startAssembly('pinned'); s.finishAssembly(93);
      s.startContour('inlay'); s.finishContour(93); s.submitRound2('hand_polish');
      st = window.__forgeStore.getState();
      if (!st.episode.smiths.find(x => x.isPlayer).alive) return { err: 'eliminated R2', evalr: st.evaluation?.ranking };
      st.continueAfterJudging();
      s = window.__forgeStore.getState();
      s.enterFinalForge();
      s.commitFinalSteel('5160'); s.startFinalForge(['folding', 'coldforge']); s.finishFinalForge(93);
      s.startFinalHeat('polymer', ['clayhamon', 'doubletemper']); s.finishFinalHeat('perfect');
      s.startFinalGrind(25, ['convex', 'mirror']); s.finishFinalGrind(93);
      s.commitFinalHandle(pkg); s.submitFinal('final_hone');
      const st2 = window.__forgeStore.getState();
      return { screen: st2.screen, weaponId: st2.episode.weaponId, targets: st2.episode.weaponId, ok: st2.screen === 'finalTests' };
    }, c);
    console.log(c.tag, 'setup:', JSON.stringify(info));
    if (!info.ok) continue;
    for (const shot of c.shots) {
      await page.evaluate((sh) => window.__forgeStore.setState({ shot: sh }), shot);
      await page.waitForTimeout(1400);
      await page.screenshot({ path: `${outDir}/${c.tag}-${shot}.png` });
      console.log('shot', c.tag, shot);
    }
  }
  console.log('logs:', logs.join('\n') || '(none)');
} catch (e) { console.error('FAILED', e.message); console.log(logs.join('\n')); process.exitCode = 1; } finally { await browser.close(); }
