import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11','--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(() => {
  window.__audioNodes = { osc: 0, buf: 0, gain: 0 };
  const proto = AudioContext.prototype;
  const wrap = (name, key) => { const orig = proto[name]; if (!orig) return; proto[name] = function (...a) { window.__audioNodes[key]++; return orig.apply(this, a); }; };
  wrap('createOscillator', 'osc'); wrap('createBufferSource', 'buf'); wrap('createGain', 'gain');
});
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type()==='error') errs.push(m.text().slice(0,200)); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
console.log('before gesture:', JSON.stringify(await page.evaluate(() => ({ state: window.__forgeAudio.getState(), nodes: window.__audioNodes }))));
await page.locator('.titleActions__start').click();
await page.waitForTimeout(1500);
const mid = await page.evaluate(() => ({ state: window.__forgeAudio.getState(), nodes: { ...window.__audioNodes } }));
await page.waitForTimeout(2500);
const after = await page.evaluate(() => ({ state: window.__forgeAudio.getState(), nodes: { ...window.__audioNodes } }));
console.log('after cast 1.5s:', JSON.stringify(mid));
console.log('after cast 4.0s:', JSON.stringify(after));
// 进入第一回合，切换 forge 场景
await page.getByRole('button', { name: /进入第一回合/ }).click();
await page.waitForTimeout(3000);
const forge = await page.evaluate(() => ({ state: window.__forgeAudio.getState(), nodes: { ...window.__audioNodes } }));
console.log('in forge 3s:', JSON.stringify(forge));
console.log('errs:', errs.slice(0,5).join(' | ') || '(none)');
await browser.close();
