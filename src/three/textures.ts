import * as THREE from 'three';
import type { PatternTexture } from '../game/types';
import { clamp, clamp01, keyCurve, lerp, mulberry32, TAU } from './util';

// ---------------------------------------------------------------------------
//  Canvas helpers
// ---------------------------------------------------------------------------
type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; ctx: Ctx } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return { c, ctx };
}

function hex(h: number, s: number, l: number, a = 1): string {
  return `hsla(${h}, ${s}%, ${l}%, ${a})`;
}

interface TexOpts {
  srgb?: boolean;
  repeatX?: number;
  repeatY?: number;
  wrapS?: boolean;
  wrapT?: boolean;
  aniso?: number;
}

function toTexture(canvas: HTMLCanvasElement, o: TexOpts = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = o.wrapS === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.wrapT = o.wrapT === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.repeat.set(o.repeatX ?? 1, o.repeatY ?? 1);
  t.anisotropy = o.aniso ?? 1;
  t.needsUpdate = true;
  return t;
}

function speckle(ctx: Ctx, w: number, h: number, rng: () => number, count: number, sizeMin: number, sizeMax: number, light = 0.5): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const s = sizeMin + rng() * (sizeMax - sizeMin);
    ctx.fillStyle = rng() < light ? `rgba(255,255,255,${0.02 + rng() * 0.06})` : `rgba(0,0,0,${0.05 + rng() * 0.14})`;
    ctx.fillRect(x, y, s, s);
  }
}

function grainNoise(ctx: Ctx, w: number, h: number, rng: () => number, amount: number, tint = 0): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() * 2 - 1) * amount;
    d[i] = clamp(d[i] + n + tint, 0, 255);
    d[i + 1] = clamp(d[i + 1] + n, 0, 255);
    d[i + 2] = clamp(d[i + 2] + n, 0, 255);
  }
  ctx.putImageData(img, 0, 0);
}

function radial(ctx: Ctx, x: number, y: number, r: number, stops: Array<[number, string]>): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [p, c] of stops) g.addColorStop(clamp01(p), c);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export const FONT_CN_BRUSH = '"Ma Shan Zheng", "STXingkai", "STKaiti", "KaiTi", "Noto Serif SC", "Microsoft YaHei", "SimSun", serif';
export const FONT_CN_SERIF = '"Noto Serif SC", "Songti SC", "STSong", "SimSun", "Microsoft YaHei", serif';
export const FONT_CN_SANS = '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", "SimHei", sans-serif';
export const FONT_LATIN = '"Oswald", "Bahnschrift SemiBold Condensed", "Impact", "Arial Narrow", sans-serif';

// ---------------------------------------------------------------------------
//  Brick wall (colour + bump)
// ---------------------------------------------------------------------------
function makeBrick(aniso: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const W = 1024;
  const H = 1024;
  const rows = 24;
  const cols = 8;
  const bh = H / rows;
  const bw = W / cols;
  const rng = mulberry32(1337);
  const { c, ctx } = makeCanvas(W, H);
  const b = makeCanvas(W, H);
  const bctx = b.ctx;

  ctx.fillStyle = '#1a1512';
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#1d1d1d';
  bctx.fillRect(0, 0, W, H);

  for (let r = 0; r < rows; r++) {
    const off = r % 2 === 0 ? 0 : bw * 0.5;
    for (let cidx = -1; cidx <= cols; cidx++) {
      const x = cidx * bw + off + 3;
      const y = r * bh + 3;
      const w = bw - 6;
      const h = bh - 6;
      const hue = 8 + rng() * 16;
      const sat = 16 + rng() * 22;
      const li = 17 + rng() * 13;
      const g = ctx.createLinearGradient(x, y, x + w * 0.3, y + h);
      g.addColorStop(0, hex(hue, sat, li + 5));
      g.addColorStop(0.45, hex(hue, sat, li));
      g.addColorStop(1, hex(hue, sat + 4, li - 5));
      ctx.fillStyle = g;
      roundRect(ctx, x, y, w, h, 4);
      ctx.fill();
      // mortar edge shadow
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // top-edge highlight & interior blotches
      ctx.fillStyle = 'rgba(255,225,200,0.06)';
      ctx.fillRect(x + 3, y + 2, w - 6, 2);
      for (let k = 0; k < 5; k++) {
        const bx = x + rng() * w;
        const by = y + rng() * h;
        const br = 8 + rng() * 28;
        const dark = rng() < 0.6;
        const rg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        rg.addColorStop(0, dark ? 'rgba(10,6,5,0.22)' : 'rgba(210,140,95,0.10)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(bx - br, by - br, br * 2, br * 2);
      }
      // occasional chipped corner
      if (rng() < 0.13) {
        const cx0 = rng() < 0.5 ? x : x + w;
        const cy0 = rng() < 0.5 ? y : y + h;
        ctx.fillStyle = 'rgba(14,10,9,0.85)';
        ctx.beginPath();
        ctx.ellipse(cx0, cy0, 8 + rng() * 10, 6 + rng() * 6, rng() * 3, 0, TAU);
        ctx.fill();
      }
      // bump
      const bl = 128 + rng() * 70;
      bctx.fillStyle = `rgb(${bl},${bl},${bl})`;
      roundRect(bctx, x, y, w, h, 5);
      bctx.fill();
      bctx.strokeStyle = 'rgba(0,0,0,0.5)';
      bctx.lineWidth = 2;
      bctx.stroke();
      bctx.fillStyle = 'rgba(255,255,255,0.18)';
      bctx.fillRect(x + 3, y + 2, w - 6, 2);
    }
  }
  // soot & damp streaks
  for (let i = 0; i < 22; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const r = 90 + rng() * 240;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rng() < 0.7 ? 'rgba(5,4,4,0.34)' : 'rgba(120,80,55,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 26; i++) {
    const x = rng() * W;
    const y = rng() * H * 0.4;
    const len = 60 + rng() * 260;
    const g = ctx.createLinearGradient(x, y, x, y + len);
    g.addColorStop(0, 'rgba(4,3,3,0.30)');
    g.addColorStop(1, 'rgba(4,3,3,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 4 + rng() * 22, len);
  }
  speckle(ctx, W, H, rng, 2200, 1, 3, 0.35);
  grainNoise(ctx, W, H, rng, 11);
  grainNoise(b.ctx, W, H, rng, 16);

  return {
    map: toTexture(c, { repeatX: 1, repeatY: 1, aniso }),
    bump: toTexture(b.c, { srgb: false, aniso }),
  };
}

// ---------------------------------------------------------------------------
//  Stone flagstone floor
// ---------------------------------------------------------------------------
function makeFloor(aniso: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const W = 1024;
  const rng = mulberry32(9001);
  const { c, ctx } = makeCanvas(W, W);
  const b = makeCanvas(W, W);
  const bctx = b.ctx;
  ctx.fillStyle = '#14110f';
  ctx.fillRect(0, 0, W, W);
  bctx.fillStyle = '#1b1b1b';
  bctx.fillRect(0, 0, W, W);

  const rowHeights = [0.2, 0.27, 0.19, 0.16, 0.18];
  let y = 0;
  for (let r = 0; r < rowHeights.length; r++) {
    const rh = rowHeights[r] * W;
    let x = -rng() * 140;
    while (x < W) {
      const sw = 170 + rng() * 230;
      const pad = 5;
      const hue = 22 + rng() * 16;
      const sat = 6 + rng() * 9;
      const li = 22 + rng() * 11;
      const g = ctx.createLinearGradient(x, y, x + sw, y + rh);
      g.addColorStop(0, hex(hue, sat, li + 4));
      g.addColorStop(0.5, hex(hue, sat, li));
      g.addColorStop(1, hex(hue - 4, sat + 2, li - 4));
      ctx.fillStyle = g;
      roundRect(ctx, x + pad, y + pad, sw - pad * 2, rh - pad * 2, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,240,225,0.045)';
      ctx.fillRect(x + pad + 8, y + pad + 2, sw - pad * 2 - 16, 2);

      // bluish slate streaks and grime
      for (let k = 0; k < 7; k++) {
        const bx = x + pad + rng() * (sw - pad * 2);
        const by = y + pad + rng() * (rh - pad * 2);
        const br = 12 + rng() * 42;
        const rg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        rg.addColorStop(0, rng() < 0.5 ? 'rgba(8,8,10,0.28)' : 'rgba(90,105,125,0.10)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(bx - br, by - br, br * 2, br * 2);
      }
      // crack
      if (rng() < 0.4) {
        ctx.strokeStyle = 'rgba(5,5,5,0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let cx = x + pad + rng() * (sw - pad * 2);
        let cy = y + pad;
        ctx.moveTo(cx, cy);
        for (let k = 0; k < 6; k++) {
          cx += (rng() - 0.5) * 34;
          cy += (rh - pad * 2) / 6;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }
      // bump
      const bl = 150 + rng() * 55;
      bctx.fillStyle = `rgb(${bl},${bl},${bl})`;
      roundRect(bctx, x + pad, y + pad, sw - pad * 2, rh - pad * 2, 8);
      bctx.fill();
      bctx.strokeStyle = 'rgba(0,0,0,0.6)';
      bctx.lineWidth = 3;
      bctx.stroke();
      x += sw;
    }
    y += rh;
  }
  // big wear & oil stains
  for (let i = 0; i < 14; i++) {
    const px = rng() * W;
    const py = rng() * W;
    const pr = 100 + rng() * 250;
    const g = ctx.createRadialGradient(px, py, 0, px, py, pr);
    g.addColorStop(0, 'rgba(0,0,0,0.30)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }
  speckle(ctx, W, W, rng, 2600, 1, 3, 0.3);
  grainNoise(ctx, W, W, rng, 10);
  grainNoise(b.ctx, W, W, rng, 14);
  return { map: toTexture(c, { aniso }), bump: toTexture(b.c, { srgb: false, aniso }) };
}

// ---------------------------------------------------------------------------
//  Wood
// ---------------------------------------------------------------------------
function makeWoodPlanks(aniso: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const W = 1024;
  const H = 512;
  const rng = mulberry32(4242);
  const { c, ctx } = makeCanvas(W, H);
  const b = makeCanvas(W, H);
  const bctx = b.ctx;
  ctx.fillStyle = '#0c0806';
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#161616';
  bctx.fillRect(0, 0, W, H);
  const planks = 5;
  const ph = H / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph;
    const hue = 22 + rng() * 10;
    const sat = 30 + rng() * 14;
    const li = 21 + rng() * 9;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + ph);
    g.addColorStop(0, hex(hue, sat, li + 4));
    g.addColorStop(0.5, hex(hue, sat, li));
    g.addColorStop(1, hex(hue, sat + 3, li - 4));
    ctx.fillStyle = g;
    ctx.fillRect(0, y0 + 2, W, ph - 4);
    bctx.fillStyle = `rgb(${150 + rng() * 40},${150 + rng() * 40},${150 + rng() * 40})`;
    bctx.fillRect(0, y0 + 2, W, ph - 4);
    // grain lines
    for (let i = 0; i < 46; i++) {
      const gy = y0 + 6 + rng() * (ph - 12);
      const amp = 1 + rng() * 4;
      const freq = 0.006 + rng() * 0.012;
      const phase = rng() * TAU;
      const dark = rng() < 0.62;
      ctx.strokeStyle = dark ? `rgba(18,9,5,${0.12 + rng() * 0.26})` : `rgba(235,180,120,${0.04 + rng() * 0.09})`;
      ctx.lineWidth = 0.6 + rng() * 1.8;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const yy = gy + Math.sin(x * freq * TAU + phase) * amp + Math.sin(x * freq * TAU * 2.7 + phase * 2) * amp * 0.4;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
      bctx.strokeStyle = dark ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.14)';
      bctx.lineWidth = 1;
      bctx.beginPath();
      for (let x = 0; x <= W; x += 24) {
        const yy = gy + Math.sin(x * freq * TAU + phase) * amp;
        if (x === 0) bctx.moveTo(x, yy);
        else bctx.lineTo(x, yy);
      }
      bctx.stroke();
    }
    // knots
    for (let k = 0; k < 2; k++) {
      if (rng() < 0.55) continue;
      const kx = rng() * W;
      const ky = y0 + ph * (0.25 + rng() * 0.5);
      for (let rr = 18; rr > 2; rr -= 4) {
        ctx.strokeStyle = `rgba(20,10,5,${0.12 + (18 - rr) * 0.02})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(kx, ky, rr * 1.5, rr * 0.7, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(16,8,4,0.7)';
      ctx.beginPath();
      ctx.ellipse(kx, ky, 6, 3.5, 0, 0, TAU);
      ctx.fill();
    }
    // nail heads
    for (let k = 0; k < 3; k++) {
      const nx = 60 + rng() * (W - 120);
      for (const ny of [y0 + ph * 0.28, y0 + ph * 0.72]) {
        ctx.fillStyle = 'rgba(8,8,9,0.85)';
        ctx.beginPath();
        ctx.arc(nx, ny, 3.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(190,190,200,0.25)';
        ctx.beginPath();
        ctx.arc(nx - 1, ny - 1, 1.2, 0, TAU);
        ctx.fill();
      }
    }
    // gap shadow
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fillRect(0, y0, W, 3);
    ctx.fillStyle = 'rgba(255,200,150,0.05)';
    ctx.fillRect(0, y0 + 3, W, 2);
  }
  grainNoise(ctx, W, H, rng, 8);
  grainNoise(b.ctx, W, H, rng, 10);
  return { map: toTexture(c, { aniso }), bump: toTexture(b.c, { srgb: false, aniso }) };
}

/** Grayscale fine wood grain used for handles / tabletops (multiplied by material colour). */
function makeHandleGrain(aniso: number): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const rng = mulberry32(777);
  const { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = '#d9d2c8';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 110; i++) {
    const gx = rng() * W;
    const dark = rng() < 0.7;
    ctx.strokeStyle = dark ? `rgba(40,28,18,${0.05 + rng() * 0.16})` : `rgba(255,245,230,${0.05 + rng() * 0.12})`;
    ctx.lineWidth = 0.6 + rng() * 2.4;
    ctx.beginPath();
    const wob = 4 + rng() * 10;
    const ph = rng() * TAU;
    for (let y = 0; y <= H; y += 8) {
      const x = gx + Math.sin((y / H) * TAU + ph) * wob;
      if (y === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  speckle(ctx, W, H, rng, 300, 1, 2, 0.4);
  grainNoise(ctx, W, H, rng, 7);
  return toTexture(c, { aniso });
}

/** Coloured crafted wood (tabletop, beams, pedestal) without plank gaps. */
function makeCraftWood(aniso: number): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const rng = mulberry32(2025);
  const { c, ctx } = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#775435');
  g.addColorStop(0.5, '#5f422a');
  g.addColorStop(1, '#6f4e31');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) {
    const gy = rng() * H;
    const dark = rng() < 0.6;
    ctx.strokeStyle = dark ? `rgba(18,10,5,${0.08 + rng() * 0.22})` : `rgba(240,190,130,${0.04 + rng() * 0.10})`;
    ctx.lineWidth = 0.7 + rng() * 2.6;
    const amp = 2 + rng() * 7;
    const freq = 1 + Math.floor(rng() * 3);
    const ph = rng() * TAU;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const yy = gy + Math.sin((x / W) * TAU * freq + ph) * amp;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const kx = rng() * W;
    const ky = rng() * H;
    for (let rr = 16; rr > 2; rr -= 4) {
      ctx.strokeStyle = 'rgba(20,10,5,0.18)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(kx, ky, rr * 1.6, rr * 0.75, 0.3, 0, TAU);
      ctx.stroke();
    }
  }
  speckle(ctx, W, H, rng, 500, 1, 2, 0.4);
  grainNoise(ctx, W, H, rng, 9);
  return toTexture(c, { aniso });
}

function makeBark(aniso: number): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const rng = mulberry32(313);
  const { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = '#453222';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 240; i++) {
    const x = rng() * W;
    const dark = rng() < 0.55;
    ctx.strokeStyle = dark ? `rgba(8,5,3,${0.2 + rng() * 0.4})` : `rgba(175,136,98,${0.08 + rng() * 0.18})`;
    ctx.lineWidth = 1 + rng() * 5;
    ctx.beginPath();
    let xx = x;
    ctx.moveTo(xx, 0);
    for (let y = 0; y <= H; y += 16) {
      xx += (rng() - 0.5) * 16;
      ctx.lineTo(xx, y);
    }
    ctx.stroke();
  }
  speckle(ctx, W, H, rng, 500, 1, 4, 0.3);
  grainNoise(ctx, W, H, rng, 12);
  return toTexture(c, { aniso });
}

// ---------------------------------------------------------------------------
//  Fabric / leather / rope
// ---------------------------------------------------------------------------
function makeLeather(aniso: number): THREE.CanvasTexture {
  const W = 512;
  const rng = mulberry32(808);
  const { c, ctx } = makeCanvas(W, W);
  ctx.fillStyle = '#7a5132';
  ctx.fillRect(0, 0, W, W);
  for (let i = 0; i < 70; i++) {
    const x = rng() * W;
    const y = rng() * W;
    const r = 20 + rng() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rng() < 0.5 ? 'rgba(20,10,5,0.35)' : 'rgba(165,112,68,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(15,8,4,${0.15 + rng() * 0.25})`;
    ctx.beginPath();
    ctx.arc(rng() * W, rng() * W, 0.6 + rng() * 1.8, 0, TAU);
    ctx.fill();
  }
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = 'rgba(20,10,6,0.3)';
    ctx.lineWidth = 1 + rng() * 1.6;
    ctx.beginPath();
    let x = rng() * W;
    let y = rng() * W;
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (rng() - 0.5) * 70;
      y += (rng() - 0.5) * 70;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  grainNoise(ctx, W, W, rng, 9);
  return toTexture(c, { aniso });
}

function makeBurlap(aniso: number): THREE.CanvasTexture {
  const W = 512;
  const rng = mulberry32(1201);
  const { c, ctx } = makeCanvas(W, W);
  ctx.fillStyle = '#9a835d';
  ctx.fillRect(0, 0, W, W);
  for (let i = 0; i < 128; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(60,45,28,0.16)' : 'rgba(225,205,165,0.10)';
    ctx.fillRect(i * 4, 0, 2, W);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(60,45,28,0.12)' : 'rgba(225,205,165,0.08)';
    ctx.fillRect(0, i * 4, W, 2);
  }
  for (let i = 0; i < 50; i++) {
    const x = rng() * W;
    const y = rng() * W;
    const r = 20 + rng() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rng() < 0.6 ? 'rgba(40,28,16,0.25)' : 'rgba(220,200,160,0.14)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  speckle(ctx, W, W, rng, 800, 1, 2, 0.4);
  grainNoise(ctx, W, W, rng, 10);
  return toTexture(c, { aniso });
}

function makeTatami(aniso: number): THREE.CanvasTexture {
  const W = 512;
  const rng = mulberry32(551);
  const { c, ctx } = makeCanvas(W, W);
  ctx.fillStyle = '#8b7f4b';
  ctx.fillRect(0, 0, W, W);
  const rowH = 8;
  for (let y = 0; y < W; y += rowH) {
    ctx.fillStyle = y % (rowH * 2) === 0 ? 'rgba(215,196,120,0.22)' : 'rgba(50,42,18,0.22)';
    ctx.fillRect(0, y, W, rowH * 0.5);
    ctx.fillStyle = 'rgba(30,25,10,0.35)';
    ctx.fillRect(0, y + rowH - 1.4, W, 1.4);
    for (let x = 0; x < W; x += 12) {
      ctx.fillStyle = `rgba(40,34,14,${0.08 + rng() * 0.12})`;
      ctx.fillRect(x + (y % 16 === 0 ? 6 : 0), y, 1.4, rowH - 1.4);
    }
  }
  for (let i = 0; i < 12; i++) {
    const x = rng() * W;
    const y = rng() * W;
    const r = 30 + rng() * 100;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(30,25,10,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  grainNoise(ctx, W, W, rng, 8);
  return toTexture(c, { aniso });
}

function makeRope(aniso: number): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const rng = mulberry32(66);
  const { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = '#a08052';
  ctx.fillRect(0, 0, W, H);
  for (let i = -8; i < 24; i++) {
    // twisted strands: diagonal bands wrapping around the cylinder
    ctx.strokeStyle = 'rgba(45,30,14,0.5)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(i * 32, H);
    ctx.lineTo(i * 32 + 128, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(235,205,150,0.28)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(i * 32 + 12, H);
    ctx.lineTo(i * 32 + 140, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(30,20,8,0.35)';
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.moveTo(i * 32 + 4 + k * 3, H);
      ctx.lineTo(i * 32 + 132 + k * 3, 0);
      ctx.stroke();
    }
  }
  speckle(ctx, W, H, rng, 500, 1, 2, 0.4);
  grainNoise(ctx, W, H, rng, 10);
  return toTexture(c, { aniso });
}

/** Grayscale wrap detail maps for handles (tinted by handle colour). */
function makeWrapTextures(aniso: number): { cord: THREE.CanvasTexture; leather: THREE.CanvasTexture; char: THREE.CanvasTexture } {
  // --- cord (diamond tsuka-ito style wrap) ---
  const rng = mulberry32(31);
  const c1 = makeCanvas(128, 128);
  const x1 = c1.ctx;
  x1.fillStyle = '#dadada';
  x1.fillRect(0, 0, 128, 128);
  for (let i = -4; i < 8; i++) {
    for (const dir of [1, -1]) {
      x1.strokeStyle = 'rgba(30,30,30,0.55)';
      x1.lineWidth = 9;
      x1.beginPath();
      if (dir === 1) {
        x1.moveTo(i * 32, -4);
        x1.lineTo(i * 32 + 128, 124);
      } else {
        x1.moveTo(i * 32 + 128, -4);
        x1.lineTo(i * 32, 124);
      }
      x1.stroke();
      x1.strokeStyle = 'rgba(255,255,255,0.35)';
      x1.lineWidth = 2.5;
      x1.beginPath();
      if (dir === 1) {
        x1.moveTo(i * 32 + 5, -4);
        x1.lineTo(i * 32 + 133, 124);
      } else {
        x1.moveTo(i * 32 + 123, -4);
        x1.lineTo(i * 32 - 5, 124);
      }
      x1.stroke();
    }
  }
  for (let i = 0; i < 25; i++) {
    x1.fillStyle = 'rgba(0,0,0,0.3)';
    x1.beginPath();
    x1.arc((i * 37) % 128, (i * 53) % 128, 2.6, 0, TAU);
    x1.fill();
  }
  grainNoise(x1, 128, 128, rng, 10);

  // --- leather band wrap ---
  const c2 = makeCanvas(128, 128);
  const x2 = c2.ctx;
  x2.fillStyle = '#c9c9c9';
  x2.fillRect(0, 0, 128, 128);
  for (let i = -1; i < 5; i++) {
    const y = i * 32;
    const g = x2.createLinearGradient(0, y, 0, y + 32);
    g.addColorStop(0, 'rgba(255,255,255,0.28)');
    g.addColorStop(0.55, 'rgba(160,160,160,0.15)');
    g.addColorStop(1, 'rgba(20,20,20,0.5)');
    x2.fillStyle = g;
    x2.beginPath();
    x2.moveTo(0, y + 26);
    x2.lineTo(128, y + 8);
    x2.lineTo(128, y + 38);
    x2.lineTo(0, y + 56);
    x2.closePath();
    x2.fill();
    x2.strokeStyle = 'rgba(10,10,10,0.55)';
    x2.lineWidth = 2;
    x2.beginPath();
    x2.moveTo(0, y + 26);
    x2.lineTo(128, y + 8);
    x2.stroke();
  }
  speckle(x2, 128, 128, rng, 140, 1, 2, 0.5);
  grainNoise(x2, 128, 128, rng, 12);

  // --- charred wood ---
  const c3 = makeCanvas(128, 128);
  const x3 = c3.ctx;
  x3.fillStyle = '#8c8c8c';
  x3.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 90; i++) {
    const y = rng() * 128;
    x3.strokeStyle = rng() < 0.6 ? `rgba(10,10,10,${0.2 + rng() * 0.4})` : `rgba(230,230,230,${0.08 + rng() * 0.16})`;
    x3.lineWidth = 0.6 + rng() * 2.4;
    x3.beginPath();
    x3.moveTo(0, y);
    for (let x = 0; x <= 128; x += 16) x3.lineTo(x, y + Math.sin(x * 0.1 + i) * 3);
    x3.stroke();
  }
  for (let i = 0; i < 40; i++) {
    x3.fillStyle = 'rgba(5,5,5,0.5)';
    x3.beginPath();
    x3.arc(rng() * 128, rng() * 128, 1 + rng() * 3, 0, TAU);
    x3.fill();
  }
  grainNoise(x3, 128, 128, rng, 16);

  return {
    cord: toTexture(c1.c, { aniso }),
    leather: toTexture(c2.c, { aniso }),
    char: toTexture(c3.c, { aniso }),
  };
}

// ---------------------------------------------------------------------------
//  Metal, hazard, conveyor belt, coal, liquid normal map
// ---------------------------------------------------------------------------
function makeStreak(aniso: number): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const rng = mulberry32(99);
  const { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = '#8a8a8a';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    const y = rng() * H;
    const len = 40 + rng() * 380;
    const x = rng() * W;
    ctx.strokeStyle = rng() < 0.5 ? `rgba(20,20,20,${0.04 + rng() * 0.14})` : `rgba(255,255,255,${0.04 + rng() * 0.14})`;
    ctx.lineWidth = 0.5 + rng() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + (rng() - 0.5) * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 40; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const r = 8 + rng() * 36;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rng() < 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  grainNoise(ctx, W, H, rng, 10);
  return toTexture(c, { srgb: false, aniso });
}

function makeHazard(aniso: number): THREE.CanvasTexture {
  const W = 512;
  const H = 128;
  const rng = mulberry32(2);
  const { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = '#d8a021';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#141210';
  for (let i = -4; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 64, H);
    ctx.lineTo(i * 64 + 64, H);
    ctx.lineTo(i * 64 + 128, 0);
    ctx.lineTo(i * 64 + 64, 0);
    ctx.closePath();
    ctx.fill();
  }
  for (let i = 0; i < 40; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const r = 6 + rng() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(10,8,6,0.4)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  speckle(ctx, W, H, rng, 250, 1, 3, 0.4);
  grainNoise(ctx, W, H, rng, 12);
  return toTexture(c, { aniso });
}

function makeBelt(aniso: number): THREE.CanvasTexture {
  const W = 128;
  const H = 512;
  const rng = mulberry32(500);
  const { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = '#2a1e1c';
  ctx.fillRect(0, 0, W, H);
  // grit stripes across the belt (horizontal bands, belt moves vertically so offset.y works)
  for (let i = 0; i < 64; i++) {
    const y = i * 8;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(120,70,48,0.35)' : 'rgba(15,10,9,0.4)';
    ctx.fillRect(0, y, W, 3);
  }
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rng() < 0.6 ? `rgba(200,140,90,${0.1 + rng() * 0.35})` : `rgba(0,0,0,${0.2 + rng() * 0.3})`;
    ctx.fillRect(rng() * W, rng() * H, 1 + rng() * 2, 1 + rng() * 2);
  }
  // splice seam & worn centre band
  ctx.fillStyle = 'rgba(10,8,8,0.8)';
  ctx.fillRect(0, 0, W, 7);
  ctx.fillStyle = 'rgba(220,120,60,0.16)';
  ctx.fillRect(W * 0.28, 0, W * 0.44, H);
  return toTexture(c, { aniso });
}

function makeCoal(aniso: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const W = 512;
  const H = 256;
  const rng = mulberry32(1850);
  const { c, ctx } = makeCanvas(W, H);
  const b = makeCanvas(W, H);
  const bctx = b.ctx;
  ctx.fillStyle = '#050403';
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#181818';
  bctx.fillRect(0, 0, W, H);

  // lumpy coals in the bump map
  for (let i = 0; i < 150; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const r = 8 + rng() * 26;
    const g = bctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(230,230,230,0.75)');
    g.addColorStop(0.75, 'rgba(120,120,120,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    bctx.fillStyle = g;
    bctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // glowing embers: hot pockets
  for (let i = 0; i < 60; i++) {
    const x = rng() * W;
    const y = 30 + rng() * (H - 50);
    const r = 14 + rng() * 56;
    const core = rng();
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, core > 0.72 ? 'rgba(255,220,120,0.95)' : core > 0.35 ? 'rgba(255,120,30,0.85)' : 'rgba(170,35,8,0.75)');
    g.addColorStop(0.45, 'rgba(210,60,10,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // hot crack network
  for (let i = 0; i < 48; i++) {
    let x = rng() * W;
    let y = rng() * H;
    ctx.strokeStyle = `rgba(255,${120 + Math.floor(rng() * 90)},40,${0.35 + rng() * 0.4})`;
    ctx.lineWidth = 1 + rng() * 2.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (rng() - 0.5) * 70;
      y += (rng() - 0.5) * 40;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // dark lumps over the glow
  for (let i = 0; i < 110; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const r = 10 + rng() * 26;
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    g.addColorStop(0, 'rgba(38,28,24,0.9)');
    g.addColorStop(0.7, 'rgba(16,11,9,0.85)');
    g.addColorStop(1, 'rgba(8,6,5,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.25, r * 0.8, rng() * 3, 0, TAU);
    ctx.fill();
  }
  grainNoise(ctx, W, H, rng, 8);
  grainNoise(bctx, W, H, rng, 18);
  return { map: toTexture(c, { aniso }), bump: toTexture(b.c, { srgb: false, aniso }) };
}

/** Tileable ripple normal map generated from a periodic height field. */
function makeLiquidNormal(aniso: number): THREE.CanvasTexture {
  const N = 256;
  const rng = mulberry32(47);
  const waves: Array<{ kx: number; ky: number; a: number; p: number }> = [];
  for (let i = 0; i < 16; i++) {
    const kx = Math.floor(rng() * 7) - 3;
    const ky = Math.floor(rng() * 7) - 3;
    if (kx === 0 && ky === 0) continue;
    waves.push({ kx, ky, a: 0.25 + rng() * 0.8, p: rng() * TAU });
  }
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let h = 0;
      for (const w of waves) {
        h += w.a * Math.sin((x / N) * TAU * w.kx + (y / N) * TAU * w.ky + w.p);
      }
      height[y * N + x] = h;
    }
  }
  const { c, ctx } = makeCanvas(N, N);
  const img = ctx.createImageData(N, N);
  const strength = 34;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const hl = height[y * N + ((x - 1 + N) % N)];
      const hr = height[y * N + ((x + 1) % N)];
      const hu = height[((y - 1 + N) % N) * N + x];
      const hd = height[((y + 1) % N) * N + x];
      let nx = (hl - hr) * strength;
      let ny = (hu - hd) * strength;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      const i = (y * N + x) * 4;
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((nz / len * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: false, aniso });
}

// ---------------------------------------------------------------------------
//  Night window
// ---------------------------------------------------------------------------
function makeWindow(aniso: number): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const W = 512;
  const H = 384;
  const rng = mulberry32(1601);
  const { c, ctx } = makeCanvas(W, H);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#08142c');
  sky.addColorStop(0.45, '#173461');
  sky.addColorStop(0.8, '#224a7d');
  sky.addColorStop(1, '#0d1c34');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  // stars
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(210,230,255,${0.25 + rng() * 0.6})`;
    ctx.beginPath();
    ctx.arc(rng() * W, rng() * H * 0.6, 0.5 + rng() * 1.1, 0, TAU);
    ctx.fill();
  }
  // moon with halo
  radial(ctx, 360, 108, 150, [
    [0, 'rgba(170,205,255,0.65)'],
    [0.3, 'rgba(110,165,255,0.25)'],
    [1, 'rgba(40,80,170,0)'],
  ]);
  radial(ctx, 360, 108, 46, [
    [0, 'rgba(255,255,255,1)'],
    [0.55, 'rgba(225,240,255,0.98)'],
    [0.8, 'rgba(180,215,255,0.55)'],
    [1, 'rgba(140,190,255,0)'],
  ]);
  // clouds
  for (let i = 0; i < 16; i++) {
    const x = rng() * W;
    const y = 40 + rng() * 190;
    const rx = 50 + rng() * 150;
    const ry = 10 + rng() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
    g.addColorStop(0, rng() < 0.5 ? 'rgba(8,18,40,0.5)' : 'rgba(120,160,220,0.2)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
    ctx.restore();
  }
  // distant town silhouettes & chimneys
  ctx.fillStyle = '#050b17';
  let bx = 0;
  while (bx < W) {
    const bw = 22 + rng() * 46;
    const bh = 26 + rng() * 62;
    ctx.fillRect(bx, H - bh, bw, bh);
    if (rng() < 0.5) ctx.fillRect(bx + bw * 0.3, H - bh - 14 - rng() * 20, 8, 32);
    // pitched roof
    ctx.beginPath();
    ctx.moveTo(bx - 4, H - bh);
    ctx.lineTo(bx + bw * 0.5, H - bh - 16 - rng() * 12);
    ctx.lineTo(bx + bw + 4, H - bh);
    ctx.closePath();
    ctx.fill();
    // lit windows
    for (let k = 0; k < 3; k++) {
      if (rng() < 0.4) {
        ctx.fillStyle = `rgba(255,180,90,${0.35 + rng() * 0.5})`;
        ctx.fillRect(bx + 5 + rng() * (bw - 12), H - bh + 8 + rng() * (bh - 22), 4, 5);
        ctx.fillStyle = '#050b17';
      }
    }
    bx += bw - 2;
  }
  // treeline
  for (let i = 0; i < 30; i++) {
    const x = rng() * W;
    const h = 40 + rng() * 70;
    ctx.fillStyle = '#040913';
    ctx.beginPath();
    ctx.moveTo(x - 22, H);
    ctx.lineTo(x, H - h);
    ctx.lineTo(x + 22, H);
    ctx.closePath();
    ctx.fill();
  }
  // glass sheen
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, 'rgba(200,225,255,0.10)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.62, 'rgba(190,220,255,0.07)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  // grime at edges
  const edge = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.78);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);
  const map = toTexture(c, { wrapS: false, wrapT: false, aniso });

  // soft additive halo
  const g2 = makeCanvas(256, 256);
  radial(g2.ctx, 128, 128, 128, [
    [0, 'rgba(140,185,255,0.85)'],
    [0.35, 'rgba(90,140,240,0.35)'],
    [1, 'rgba(40,80,200,0)'],
  ]);
  const glow = toTexture(g2.c, { wrapS: false, wrapT: false, aniso: 1 });
  return { map, glow };
}

// ---------------------------------------------------------------------------
//  Signs (transparent, glow drawn into colour so bloom picks it up)
// ---------------------------------------------------------------------------
interface TextOpts {
  font: string;
  fill: string | CanvasGradient;
  glow?: string;
  glowPasses?: Array<[blur: number, alpha: number]>;
  spacing?: number;
  stroke?: string;
  strokeWidth?: number;
  baseline?: CanvasTextBaseline;
}

function drawSpacedText(ctx: Ctx, text: string, cx: number, y: number, o: TextOpts): number {
  ctx.save();
  ctx.font = o.font;
  ctx.textBaseline = o.baseline ?? 'middle';
  ctx.textAlign = 'left';
  const spacing = o.spacing ?? 0;
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);

  const paint = (mode: 'glow' | 'core'): void => {
    let x = cx - total / 2;
    ctx.textAlign = 'left';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch !== ' ' && ch !== '　') {
        if (mode === 'glow' && o.glow) {
          const passes = o.glowPasses ?? [[28, 0.9]];
          for (const [blur, alpha] of passes) {
            ctx.shadowColor = o.glow;
            ctx.shadowBlur = blur;
            ctx.globalAlpha = alpha;
            ctx.fillStyle = o.glow;
            ctx.fillText(ch, x, y);
          }
          ctx.globalAlpha = 1;
        } else {
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
          ctx.fillStyle = o.fill;
          if (o.stroke) {
            ctx.strokeStyle = o.stroke;
            ctx.lineWidth = o.strokeWidth ?? 2;
            ctx.lineJoin = 'round';
            ctx.strokeText(ch, x, y);
          }
          ctx.fillText(ch, x, y);
        }
      }
      x += widths[i] + spacing;
    }
  };
  if (o.glow) paint('glow');
  paint('core');
  ctx.restore();
  return total;
}

function makeSignMain(aniso: number): { tex: THREE.CanvasTexture; redraw: () => void } {
  const W = 1024;
  const H = 384;
  const { c, ctx } = makeCanvas(W, H);
  const glowOrange = '#ff5a12';
  const glowRed = '#ff2d14';
  const draw = (): void => {
    ctx.clearRect(0, 0, W, H);
    // top ornament line
    const line = (y: number, x0: number, x1: number, col: string, w: number): void => {
      const g = ctx.createLinearGradient(x0, y, x1, y);
      g.addColorStop(0, 'rgba(255,120,40,0)');
      g.addColorStop(0.5, col);
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
    };
    line(34, 120, 904, 'rgba(255,170,90,0.75)', 2);
    line(352, 200, 824, 'rgba(255,120,60,0.55)', 2);
    // diamond ornaments
    for (const dx of [512, 96, 928]) {
      ctx.save();
      ctx.translate(dx, 34);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = dx === 512 ? 'rgba(255,200,130,0.95)' : 'rgba(255,130,60,0.8)';
      ctx.shadowColor = glowOrange;
      ctx.shadowBlur = 14;
      ctx.fillRect(-6, -6, 12, 12);
      ctx.restore();
    }
    // main Chinese title
    const titleFont = `900 172px ${FONT_CN_BRUSH}`;
    drawSpacedText(ctx, '炽刃工坊', 512, 176, {
      font: titleFont,
      spacing: 18,
      glow: glowOrange,
      glowPasses: [
        [46, 0.55],
        [26, 0.85],
        [10, 0.9],
      ],
      fill: '#ffe9c4',
      stroke: 'rgba(255,180,90,0.9)',
      strokeWidth: 2.5,
    });
    // FORGE sub line
    drawSpacedText(ctx, 'FORGE', 512, 304, {
      font: `800 62px ${FONT_LATIN}`,
      spacing: 22,
      glow: glowRed,
      glowPasses: [
        [28, 0.7],
        [12, 0.9],
      ],
      fill: '#ffd7ae',
      stroke: 'rgba(255,120,70,0.85)',
      strokeWidth: 1.6,
    });
    // side accents
    drawSpacedText(ctx, 'EST · 2026', 176, 306, {
      font: `700 22px ${FONT_LATIN}`,
      spacing: 4,
      fill: 'rgba(255,196,140,0.82)',
    });
    drawSpacedText(ctx, '炽 刃 工 坊', 852, 306, {
      font: `700 22px ${FONT_CN_SERIF}`,
      spacing: 2,
      fill: 'rgba(255,196,140,0.82)',
    });
    for (const x of [96, 928]) {
      for (const y of [128, 232]) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = 'rgba(255,150,70,0.85)';
        ctx.shadowColor = glowOrange;
        ctx.shadowBlur = 12;
        ctx.fillRect(-4, -4, 8, 8);
        ctx.restore();
      }
    }
  };
  draw();
  const tex = toTexture(c, { wrapS: false, wrapT: false, aniso });
  // Redraw once web fonts (if any) become available.
  const redraw = (): void => {
    draw();
    tex.needsUpdate = true;
  };
  try {
    const fonts = document.fonts;
    if (fonts && typeof fonts.load === 'function') {
      void fonts.load('900 172px "Ma Shan Zheng"', '炽刃工坊').then(() => {
        redraw();
      }).catch(() => undefined);
    }
  } catch {
    /* font loading is best-effort */
  }
  return { tex, redraw };
}

function makeSignTest(aniso: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const { c, ctx } = makeCanvas(W, H);
  const draw = (): void => {
    ctx.clearRect(0, 0, W, H);
    const glow = '#35b4ff';
    drawSpacedText(ctx, '试炼场', 512, 104, {
      font: `900 128px ${FONT_CN_SANS}`,
      spacing: 34,
      glow,
      glowPasses: [
        [34, 0.5],
        [16, 0.75],
        [6, 0.85],
      ],
      fill: '#eaf6ff',
      stroke: 'rgba(150,215,255,0.9)',
      strokeWidth: 2,
    });
    drawSpacedText(ctx, 'T H E   T E S T', 512, 206, {
      font: `700 34px ${FONT_LATIN}`,
      spacing: 8,
      glow,
      glowPasses: [
        [18, 0.6],
        [6, 0.8],
      ],
      fill: '#d6efff',
    });
    // chevrons
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const x = 512 + side * (360 + k * 30);
        ctx.strokeStyle = `rgba(120,205,255,${0.75 - k * 0.2})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x - side * 12, 60);
        ctx.lineTo(x + side * 8, 104);
        ctx.lineTo(x - side * 12, 148);
        ctx.stroke();
      }
    }
  };
  draw();
  return toTexture(c, { wrapS: false, wrapT: false, aniso });
}

function makeStationSign(aniso: number, cn: string, en: string, glow: string, accent: string): THREE.CanvasTexture {
  const W = 512;
  const H = 128;
  const { c, ctx } = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  // underline
  const g = ctx.createLinearGradient(40, 0, 472, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.5, accent);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.strokeStyle = g;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(40, 108);
  ctx.lineTo(472, 108);
  ctx.stroke();
  drawSpacedText(ctx, cn, 176, 60, {
    font: `800 62px ${FONT_CN_SANS}`,
    spacing: 10,
    glow,
    glowPasses: [
      [22, 0.6],
      [8, 0.85],
    ],
    fill: '#fff3e2',
    stroke: accent,
    strokeWidth: 1.5,
  });
  drawSpacedText(ctx, en, 384, 64, {
    font: `700 32px ${FONT_LATIN}`,
    spacing: 4,
    glow,
    glowPasses: [
      [16, 0.55],
      [5, 0.8],
    ],
    fill: '#ffe9cf',
  });
  return toTexture(c, { wrapS: false, wrapT: false, aniso });
}

// ---------------------------------------------------------------------------
//  Particle sprites
// ---------------------------------------------------------------------------
function makeGlowSprite(size = 128): THREE.CanvasTexture {
  const { c, ctx } = makeCanvas(size, size);
  const r = size / 2;
  radial(ctx, r, r, r, [
    [0, 'rgba(255,255,255,1)'],
    [0.12, 'rgba(255,255,255,0.95)'],
    [0.3, 'rgba(255,255,255,0.42)'],
    [0.6, 'rgba(255,255,255,0.10)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  return toTexture(c, { srgb: false, wrapS: false, wrapT: false });
}

function makeStarSprite(size = 128): THREE.CanvasTexture {
  const { c, ctx } = makeCanvas(size, size);
  const r = size / 2;
  radial(ctx, r, r, r * 0.55, [
    [0, 'rgba(255,255,255,1)'],
    [0.3, 'rgba(255,255,255,0.55)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  ctx.save();
  ctx.translate(r, r);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0;
    const len = long ? r * 0.98 : r * 0.42;
    const wid = long ? 3.2 : 2;
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -wid);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, wid);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  return toTexture(c, { srgb: false, wrapS: false, wrapT: false });
}

function makePuffSprite(size = 128, seed = 12): THREE.CanvasTexture {
  const rng = mulberry32(seed);
  const { c, ctx } = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 14; i++) {
    const a = rng() * TAU;
    const d = rng() * size * 0.2;
    const x = size / 2 + Math.cos(a) * d;
    const y = size / 2 + Math.sin(a) * d;
    const rad = size * (0.16 + rng() * 0.17);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(255,255,255,${0.26 + rng() * 0.18})`);
    g.addColorStop(0.55, `rgba(255,255,255,${0.10 + rng() * 0.08})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // circular mask
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size * 0.5);
  mask.addColorStop(0, 'rgba(255,255,255,1)');
  mask.addColorStop(0.65, 'rgba(255,255,255,0.8)');
  mask.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';
  return toTexture(c, { srgb: false, wrapS: false, wrapT: false });
}

/** Soft elliptical light shaft / beam texture (alpha mask, additive). */
function makeBeamTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 256;
  const { c, ctx } = makeCanvas(W, H);
  const img = ctx.createImageData(W, H);
  const rng = mulberry32(5);
  const streak = new Float32Array(32).map(() => 0.75 + rng() * 0.5);
  for (let y = 0; y < H; y++) {
    const fy = y / (H - 1); // 0 top -> 1 bottom
    const topFade = clamp01(fy / 0.08);
    const bottomFade = Math.pow(clamp01(1 - fy), 1.25);
    for (let x = 0; x < W; x++) {
      const fx = x / (W - 1) * 2 - 1;
      const edge = Math.pow(clamp01(1 - Math.abs(fx)), 1.6);
      const band = streak[Math.floor((Math.abs(fx) * 31 + 0)) % 32];
      const a = edge * topFade * bottomFade * band;
      const i = (y * W + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(clamp01(a) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: false, wrapS: false, wrapT: false });
}

// ---------------------------------------------------------------------------
//  Blade patterns
// ---------------------------------------------------------------------------
const BLADE_W = 512;
const BLADE_H = 256;

function bladeBase(ctx: Ctx, rng: () => number, light = 0.82): void {
  const g = ctx.createLinearGradient(0, 0, 0, BLADE_H);
  g.addColorStop(0, `rgb(${Math.round(214 * light)},${Math.round(217 * light)},${Math.round(221 * light)})`);
  g.addColorStop(0.55, `rgb(${Math.round(204 * light)},${Math.round(208 * light)},${Math.round(212 * light)})`);
  g.addColorStop(1, `rgb(${Math.round(178 * light)},${Math.round(182 * light)},${Math.round(187 * light)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BLADE_W, BLADE_H);
  // brushed streaks (tileable in x)
  for (let i = 0; i < 520; i++) {
    const y = rng() * BLADE_H;
    const len = 30 + rng() * 220;
    const x = rng() * BLADE_W;
    ctx.strokeStyle = rng() < 0.5 ? `rgba(30,34,40,${0.03 + rng() * 0.09})` : `rgba(255,255,255,${0.03 + rng() * 0.10})`;
    ctx.lineWidth = 0.5 + rng() * 1.4;
    for (const dx of [-BLADE_W, 0, BLADE_W]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.lineTo(x + dx + len, y + (rng() - 0.5) * 1.5);
      ctx.stroke();
    }
  }
}

function wrapX(ctx: Ctx, draw: (dx: number) => void): void {
  for (const dx of [-BLADE_W, 0, BLADE_W]) draw(dx);
}

function drawPattern(ctx: Ctx, pattern: PatternTexture, rng: () => number): void {
  const W = BLADE_W;
  const H = BLADE_H;
  bladeBase(ctx, rng, pattern === 'plain' || pattern === 'hamon' ? 0.95 : 0.88);
  if (pattern === 'plain' || pattern === 'hamon') {
    for (let i = 0; i < 8; i++) {
      const x = rng() * W;
      const y = rng() * H;
      const r = 20 + rng() * 60;
      wrapX(ctx, (dx) => {
        const g = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, r);
        g.addColorStop(0, 'rgba(60,65,72,0.10)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x + dx - r, y - r, r * 2, r * 2);
      });
    }
  } else if (pattern === 'fold') {
    for (let b = 0; b < 16; b++) {
      const baseY = (b / 15) * (H + 30) - 10;
      const dark = b % 2 === 0;
      ctx.strokeStyle = dark ? `rgba(31,35,41,${0.34 + rng() * 0.22})` : `rgba(248,250,252,${0.26 + rng() * 0.2})`;
      ctx.lineWidth = 3 + rng() * 5;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const y = baseY + Math.sin((x / W) * TAU + b * 0.55) * (9 + b * 0.5) + Math.sin((x / W) * TAU * 2 + b * 1.1) * 5 + Math.sin((x / W) * TAU * 3 + b) * 2;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      if (dark) ctx.stroke();
    }
    // softer light interlayers
    for (let b = 0; b < 22; b++) {
      const baseY = rng() * H;
      ctx.strokeStyle = `rgba(245,248,250,${0.08 + rng() * 0.16})`;
      ctx.lineWidth = 1 + rng() * 3;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const y = baseY + Math.sin((x / W) * TAU + b) * 10;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (pattern === 'twist') {
    const period = 64;
    for (let b = -2; b < 14; b++) {
      const cx = b * period;
      const dark = b % 2 === 0;
      ctx.strokeStyle = dark ? `rgba(28,32,38,${0.42 + rng() * 0.2})` : `rgba(248,250,252,${0.34 + rng() * 0.2})`;
      ctx.lineWidth = 7 + rng() * 3;
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      ctx.moveTo(cx - period, H + 10);
      ctx.lineTo(cx, H / 2);
      ctx.lineTo(cx + period, -10);
      ctx.stroke();
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.22)' : 'rgba(20,24,30,0.3)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - period + 7, H + 10);
      ctx.lineTo(cx + 7, H / 2);
      ctx.lineTo(cx + period + 7, -10);
      ctx.stroke();
    }
    // counter chevrons (faint)
    for (let b = 0; b < 14; b++) {
      const cx = b * period + period / 2;
      ctx.strokeStyle = `rgba(40,44,50,${0.16 + rng() * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - period, -10);
      ctx.lineTo(cx, H / 2);
      ctx.lineTo(cx + period, H + 10);
      ctx.stroke();
    }
  } else if (pattern === 'canister') {
    // mosaic blobs wrapped horizontally
    for (let i = 0; i < 120; i++) {
      const x = rng() * W;
      const y = rng() * H;
      const rx = 6 + rng() * 20;
      const ry = 4 + rng() * 14;
      const rot = rng() * 3;
      const light = rng() < 0.5;
      wrapX(ctx, (dx) => {
        ctx.save();
        ctx.translate(x + dx, y);
        ctx.rotate(rot);
        const c0 = light ? `rgba(246,248,250,${0.35 + rng() * 0.3})` : `rgba(22,25,30,${0.4 + rng() * 0.3})`;
        ctx.fillStyle = c0;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(12,14,17,0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      });
    }
    // tiny bright squarish inclusions
    for (let i = 0; i < 160; i++) {
      const x = rng() * W;
      const y = rng() * H;
      ctx.fillStyle = rng() < 0.5 ? 'rgba(250,250,250,0.5)' : 'rgba(15,18,22,0.55)';
      ctx.fillRect(x, y, 1 + rng() * 3, 1 + rng() * 3);
    }
  } else if (pattern === 'damascus') {
    // flowing watery bands
    for (let b = 0; b < 26; b++) {
      const baseY = (b / 25) * (H + 24) - 12;
      const dark = b % 2 === 0;
      ctx.strokeStyle = dark ? `rgba(24,28,34,${0.34 + rng() * 0.26})` : `rgba(247,249,251,${0.26 + rng() * 0.22})`;
      ctx.lineWidth = 1.6 + rng() * 4.2;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 6) {
        const u = x / W;
        const y =
          baseY +
          Math.sin(u * TAU + b * 0.42) * (13 + b * 0.3) +
          Math.sin(u * TAU * 2 + b * 0.9 + 1.2) * 7 +
          Math.sin(u * TAU * 3 + b * 1.7) * 3.5 +
          Math.sin(u * TAU * 5 + b * 2.2) * 1.6;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // teardrop pools
    for (let i = 0; i < 18; i++) {
      const x = rng() * W;
      const y = rng() * H;
      const r = 8 + rng() * 16;
      wrapX(ctx, (dx) => {
        const g = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, r);
        g.addColorStop(0, 'rgba(250,251,253,0.45)');
        g.addColorStop(0.6, 'rgba(60,66,74,0.22)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x + dx - r, y - r * 0.7, r * 2, r * 1.4);
      });
    }
  }
}

function drawHamon(ctx: Ctx, rng: () => number): void {
  const W = BLADE_W;
  const H = BLADE_H;
  // edge is at the top of the canvas (uv.y = 1)
  const boundary = (x: number): number =>
    62 + Math.sin((x / W) * TAU * 3 + 0.4) * 15 + Math.sin((x / W) * TAU * 5 + 2.0) * 8 + Math.sin((x / W) * TAU * 9 + 1.1) * 4 + Math.sin((x / W) * TAU * 17 + 0.2) * 1.8;
  // misty hardened zone toward the edge
  const g = ctx.createLinearGradient(0, 0, 0, 96);
  g.addColorStop(0, 'rgba(250,252,255,0.72)');
  g.addColorStop(0.55, 'rgba(244,248,252,0.48)');
  g.addColorStop(1, 'rgba(240,246,250,0.0)');
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let x = 0; x <= W; x += 4) ctx.lineTo(x, boundary(x));
  ctx.lineTo(W, 0);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 110);
  // bright nioi line along the hamon boundary
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2.6;
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 3) {
    const y = boundary(x);
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.restore();
  // ashi (bright streaks rising from the boundary toward the edge)
  for (let i = 0; i < 46; i++) {
    const x = rng() * W;
    const y0 = boundary(x);
    const len = 6 + rng() * 30;
    ctx.strokeStyle = `rgba(255,255,255,${0.18 + rng() * 0.3})`;
    ctx.lineWidth = 1 + rng() * 2.4;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x + (rng() - 0.5) * 6, Math.max(2, y0 - len));
    ctx.stroke();
  }
  // nioi mist specks just under the boundary
  for (let i = 0; i < 160; i++) {
    const x = rng() * W;
    const y = boundary(x) + 2 + rng() * 12;
    ctx.fillStyle = `rgba(250,252,255,${0.12 + rng() * 0.25})`;
    ctx.beginPath();
    ctx.arc(x, y, 0.8 + rng() * 2.2, 0, TAU);
    ctx.fill();
  }
}

function finishBladeTexture(ctx: Ctx, rng: () => number): void {
  // spine darkening (bottom of the canvas) for depth
  const g = ctx.createLinearGradient(0, BLADE_H * 0.82, 0, BLADE_H);
  g.addColorStop(0, 'rgba(10,12,14,0)');
  g.addColorStop(1, 'rgba(10,12,14,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, BLADE_H * 0.8, BLADE_W, BLADE_H * 0.2);
  // fine speckle & micro scratches
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = rng() < 0.5 ? `rgba(255,255,255,${0.03 + rng() * 0.08})` : `rgba(0,0,0,${0.03 + rng() * 0.10})`;
    ctx.fillRect(rng() * BLADE_W, rng() * BLADE_H, 1 + rng() * 1.5, 1 + rng() * 1.5);
  }
  // edge highlight at very top
  const eg = ctx.createLinearGradient(0, 0, 0, 12);
  eg.addColorStop(0, 'rgba(255,255,255,0.5)');
  eg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = eg;
  ctx.fillRect(0, 0, BLADE_W, 12);
}

/** Emissive heat gradient: bright near the edge, dim at the spine, mottled. */
function makeHeatMap(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const rng = mulberry32(333);
  const { c, ctx } = makeCanvas(W, H);
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const fy = y / (H - 1); // 0 top (edge) -> 1 bottom (spine)
    for (let x = 0; x < W; x++) {
      const fx = (x / W) * TAU;
      const mott = 0.82 + 0.18 * Math.sin(fx * 3 + fy * 9) * Math.sin(fx * 5 + 1.3 + fy * 14);
      let v = 1.0 - 0.68 * Math.pow(fy, 0.85);
      v *= 0.86 + 0.14 * Math.sin(fx * 11 + fy * 23);
      v = clamp01(v * mott);
      // keep R high, slightly reduce G/B toward the spine for warmth shifts
      const i = (y * W + x) * 4;
      img.data[i] = Math.round(255 * clamp01(v * 1.0));
      img.data[i + 1] = Math.round(255 * clamp01(v * (0.86 + 0.14 * v)));
      img.data[i + 2] = Math.round(255 * clamp01(v * (0.62 + 0.38 * v)));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // zwillingslinien-like darker central band for interest
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0.35, 'rgba(0,0,0,0)');
  g.addColorStop(0.42, 'rgba(0,0,0,0.20)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.05)');
  g.addColorStop(0.58, 'rgba(0,0,0,0.20)');
  g.addColorStop(0.65, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  void rng;
  return toTexture(c, { wrapS: true, wrapT: false, aniso: 1 });
}

// ---------------------------------------------------------------------------
//  Texture library
// ---------------------------------------------------------------------------
export class TextureLibrary {
  readonly brickMap: THREE.CanvasTexture;
  readonly brickBump: THREE.CanvasTexture;
  readonly floorMap: THREE.CanvasTexture;
  readonly floorBump: THREE.CanvasTexture;
  readonly woodMap: THREE.CanvasTexture;
  readonly woodBump: THREE.CanvasTexture;
  readonly craftWood: THREE.CanvasTexture;
  readonly handleGrain: THREE.CanvasTexture;
  readonly bark: THREE.CanvasTexture;
  readonly leather: THREE.CanvasTexture;
  readonly burlap: THREE.CanvasTexture;
  readonly tatami: THREE.CanvasTexture;
  readonly rope: THREE.CanvasTexture;
  readonly wrapCord: THREE.CanvasTexture;
  readonly wrapLeather: THREE.CanvasTexture;
  readonly wrapChar: THREE.CanvasTexture;
  readonly streak: THREE.CanvasTexture;
  readonly hazard: THREE.CanvasTexture;
  readonly belt: THREE.CanvasTexture;
  readonly coalMap: THREE.CanvasTexture;
  readonly coalBump: THREE.CanvasTexture;
  readonly liquidNormal: THREE.CanvasTexture;
  readonly windowMap: THREE.CanvasTexture;
  readonly windowGlow: THREE.CanvasTexture;
  readonly signMain: THREE.CanvasTexture;
  readonly signTest: THREE.CanvasTexture;
  readonly signKill: THREE.CanvasTexture;
  readonly signStrength: THREE.CanvasTexture;
  readonly signSharpness: THREE.CanvasTexture;
  readonly glow: THREE.CanvasTexture;
  readonly star: THREE.CanvasTexture;
  readonly puff: THREE.CanvasTexture;
  readonly puffAlt: THREE.CanvasTexture;
  readonly beam: THREE.CanvasTexture;
  readonly heatMap: THREE.CanvasTexture;
  private readonly bladeCache = new Map<string, THREE.CanvasTexture>();
  private readonly all: THREE.Texture[] = [];

  constructor(anisotropy: number) {
    const aniso = Math.max(1, Math.min(8, anisotropy || 1));
    const brick = makeBrick(aniso);
    this.brickMap = brick.map;
    this.brickBump = brick.bump;
    const floor = makeFloor(aniso);
    this.floorMap = floor.map;
    this.floorBump = floor.bump;
    const wood = makeWoodPlanks(aniso);
    this.woodMap = wood.map;
    this.woodBump = wood.bump;
    this.craftWood = makeCraftWood(aniso);
    this.handleGrain = makeHandleGrain(aniso);
    this.bark = makeBark(aniso);
    this.leather = makeLeather(aniso);
    this.burlap = makeBurlap(aniso);
    this.tatami = makeTatami(aniso);
    this.rope = makeRope(aniso);
    const wraps = makeWrapTextures(aniso);
    this.wrapCord = wraps.cord;
    this.wrapLeather = wraps.leather;
    this.wrapChar = wraps.char;
    this.streak = makeStreak(aniso);
    this.hazard = makeHazard(aniso);
    this.belt = makeBelt(aniso);
    const coal = makeCoal(aniso);
    this.coalMap = coal.map;
    this.coalBump = coal.bump;
    this.liquidNormal = makeLiquidNormal(aniso);
    const win = makeWindow(aniso);
    this.windowMap = win.map;
    this.windowGlow = win.glow;
    const sign = makeSignMain(aniso);
    this.signMain = sign.tex;
    this.signTest = makeSignTest(aniso);
    this.signKill = makeStationSign(aniso, '斩击', 'KILL', '#ff7a2a', 'rgba(255,140,70,0.9)');
    this.signStrength = makeStationSign(aniso, '强度', 'STRENGTH', '#ff4a3a', 'rgba(255,100,80,0.9)');
    this.signSharpness = makeStationSign(aniso, '锋刃', 'SHARPNESS', '#5ac8ff', 'rgba(120,205,255,0.9)');
    this.glow = makeGlowSprite();
    this.star = makeStarSprite();
    this.puff = makePuffSprite(128, 12);
    this.puffAlt = makePuffSprite(128, 77);
    this.beam = makeBeamTexture();
    this.heatMap = makeHeatMap();

    this.all.push(
      this.brickMap, this.brickBump, this.floorMap, this.floorBump, this.woodMap, this.woodBump, this.craftWood, this.handleGrain,
      this.bark, this.leather, this.burlap, this.tatami, this.rope, this.wrapCord, this.wrapLeather, this.wrapChar, this.streak,
      this.hazard, this.belt, this.coalMap, this.coalBump, this.liquidNormal, this.windowMap, this.windowGlow, this.signMain,
      this.signTest, this.signKill, this.signStrength, this.signSharpness, this.glow, this.star, this.puff, this.puffAlt, this.beam,
      this.heatMap,
    );
  }

  /** Blade pattern map. `hamon` overlays the misty hardening line on any base pattern. */
  getBladeTexture(pattern: PatternTexture, hamon: boolean): THREE.CanvasTexture {
    const withHamon = hamon || pattern === 'hamon';
    const key = `${pattern}|${withHamon ? 1 : 0}`;
    const hit = this.bladeCache.get(key);
    if (hit) return hit;
    const rng = mulberry32(4000 + key.length * 97 + pattern.charCodeAt(0) * 13);
    const { c, ctx } = makeCanvas(BLADE_W, BLADE_H);
    drawPattern(ctx, pattern, rng);
    if (withHamon) drawHamon(ctx, rng);
    finishBladeTexture(ctx, rng);
    const tex = toTexture(c, { wrapS: true, wrapT: false });
    tex.repeat.set(1, 1);
    this.bladeCache.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const t of this.all) t.dispose();
    for (const t of this.bladeCache.values()) t.dispose();
    this.all.length = 0;
    this.bladeCache.clear();
  }
}

/** Small helper used by weapon geometry (piecewise width curves). */
export function bladeWidth(keys: ReadonlyArray<readonly [number, number]>, v: number): number {
  return keyCurve(keys, v);
}

export { lerp };
