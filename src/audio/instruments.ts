// ============================================================================
//  乐器与拟音声部：全部由 Web Audio 基础节点实时合成
//  —— 配乐（music.ts）、音效（sfx.ts）与环境声共享这些“音色积木”。
//  每个函数都会创建一个带生命周期的 Voice，声源结束后自动断开。
// ============================================================================

import {
  clamp,
  createVoice,
  EPS,
  midiToFreq,
  percEnv,
  rand,
  sustainEnv,
  swellEnv,
  type SynthHost,
  type Voice,
} from './synth';

/** 取得声部输出端（可选声像），各声部内部链路直接连到它 */
function outTarget(v: Voice, pan = 0): AudioNode {
  if (Math.abs(pan) > 0.015) {
    const p = v.g.panner(pan);
    p.connect(v.out);
    return p;
  }
  return v.out;
}

// ===========================================================================
//  鼓组 / 打击乐
// ===========================================================================

export interface KickOpts {
  rev?: number;
  pitch?: number;
  decay?: number;
  pan?: number;
}

/** 电子底鼓：正弦下潜 + 软削波 + 鼓槌噪声瞬态 */
export function kick(host: SynthHost, dest: AudioNode, t: number, gain = 0.45, opts: KickOpts = {}): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const pitch = opts.pitch ?? 52;

  const amp = g.gain(EPS);
  const end = percEnv(amp.gain, t, Math.max(gain, EPS), 0.003, opts.decay ?? 0.34);
  const o = g.osc('sine', pitch * 2.7, t, end);
  o.frequency.exponentialRampToValueAtTime(pitch, t + 0.055);
  o.frequency.exponentialRampToValueAtTime(pitch * 0.7, t + 0.28);
  const sh = g.shaper(1.7);
  o.connect(sh);
  sh.connect(amp);
  amp.connect(out);

  // 鼓槌敲击瞬态
  const cg = g.gain(EPS);
  const cEnd = percEnv(cg.gain, t, Math.max(gain * 0.22, EPS), 0.001, 0.013);
  const cn = g.noise('white', t, cEnd);
  const cf = g.filter('highpass', 1650, 0.8);
  cn.connect(cf);
  cf.connect(cg);
  cg.connect(out);
}

export interface TaikoOpts {
  rev?: number;
  pitch?: number;
  decay?: number;
  skin?: number;
  pan?: number;
}

/** 太鼓 / 手鼓：低频膜振动 + 鼓皮下潜 + 拍击噪声，带一点饱和 */
export function taiko(host: SynthHost, dest: AudioNode, t: number, gain = 0.45, opts: TaikoOpts = {}): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const pitch = opts.pitch ?? 76;
  const decay = opts.decay ?? 0.5;
  const skin = opts.skin ?? 1;

  // 主膜
  const amp = g.gain(EPS);
  const end = percEnv(amp.gain, t, Math.max(gain * 0.82, EPS), 0.003, decay);
  const o = g.osc('sine', pitch * 1.9, t, end);
  o.frequency.exponentialRampToValueAtTime(pitch * 0.85, t + 0.07);
  o.frequency.exponentialRampToValueAtTime(pitch * 0.64, t + Math.min(0.5, 0.32 + decay * 0.5));
  const sh = g.shaper(1.5);
  o.connect(sh);
  sh.connect(amp);
  amp.connect(out);

  // 次低频（胸腔厚度）
  const sub = g.gain(EPS);
  const subEnd = percEnv(sub.gain, t, Math.max(gain * 0.24, EPS), 0.006, decay * 1.15);
  const so = g.osc('sine', pitch * 0.56, t, subEnd);
  so.frequency.exponentialRampToValueAtTime(pitch * 0.5, t + decay * 0.9);
  so.connect(sub);
  sub.connect(out);

  // 鼓皮拍击
  const skinG = g.gain(EPS);
  const skinEnd = percEnv(skinG.gain, t, Math.max(gain * 0.3 * skin, EPS), 0.002, 0.055);
  const sn = g.noise('pink', t, skinEnd);
  const sf = g.filter('bandpass', clamp(pitch * 5.6, 240, 1100), 0.9);
  sn.connect(sf);
  sf.connect(skinG);
  skinG.connect(out);
}

/** 通鼓（中高音太鼓） */
export function tom(host: SynthHost, dest: AudioNode, t: number, gain = 0.25, pitch = 135, opts: TaikoOpts = {}): void {
  taiko(host, dest, t, gain, { decay: 0.34, pitch, skin: 1.15, ...opts });
}

export interface SnareOpts {
  rev?: number;
  decay?: number;
  body?: number;
  pan?: number;
  crisp?: number;
}

/** 军鼓：带通噪声 + 高频脆响 + 小鼓腔体 */
export function snare(host: SynthHost, dest: AudioNode, t: number, gain = 0.22, opts: SnareOpts = {}): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const decay = opts.decay ?? 0.15;
  const body = opts.body ?? 185;
  const crisp = opts.crisp ?? 1;

  // 主噪声
  const nG = g.gain(EPS);
  const nEnd = percEnv(nG.gain, t, Math.max(gain * 0.9, EPS), 0.0015, decay);
  const ns = g.noise('white', t, nEnd);
  const nf = g.filter('bandpass', 1750, 0.62);
  ns.connect(nf);
  nf.connect(nG);
  nG.connect(out);

  // 高频脆响
  const hG = g.gain(EPS);
  const hEnd = percEnv(hG.gain, t, Math.max(gain * 0.34 * crisp, EPS), 0.001, decay * 0.48);
  const hs = g.noise('white', t, hEnd);
  const hf = g.filter('highpass', 5200, 0.8);
  hs.connect(hf);
  hf.connect(hG);
  hG.connect(out);

  // 腔体
  const bG = g.gain(EPS);
  const bEnd = percEnv(bG.gain, t, Math.max(gain * 0.44, EPS), 0.002, 0.075);
  const bo = g.osc('triangle', body * 1.18, t, bEnd);
  bo.frequency.exponentialRampToValueAtTime(body * 0.86, t + 0.055);
  const bsh = g.shaper(1.2);
  bo.connect(bsh);
  bsh.connect(bG);
  bG.connect(out);
}

/** 拍手：多重错位噪声脉冲 */
export function clap(host: SynthHost, dest: AudioNode, t: number, gain = 0.2, opts: { rev?: number; pan?: number } = {}): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const offsets = [0, 0.011, 0.021, 0.033];
  const peaks = [0.5, 0.68, 0.84, 1];
  const decays = [0.024, 0.022, 0.024, 0.1];
  for (let i = 0; i < offsets.length; i++) {
    const at = t + offsets[i];
    const cg = g.gain(EPS);
    const end = percEnv(cg.gain, at, Math.max(gain * peaks[i], EPS), 0.0012, decays[i]);
    const ns = g.noise('pink', at, end);
    const nf = g.filter('bandpass', 1250 + i * 120, 1.15);
    ns.connect(nf);
    nf.connect(cg);
    cg.connect(out);
  }
}

export interface HatOpts {
  rev?: number;
  open?: boolean;
  decay?: number;
  pan?: number;
}

/** 踩镲：高通白噪声 + 金属泛音；open 为开镲 */
export function hat(host: SynthHost, dest: AudioNode, t: number, gain = 0.08, opts: HatOpts = {}): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const decay = opts.decay ?? (opts.open ? 0.24 : 0.038);

  const aG = g.gain(EPS);
  const aEnd = percEnv(aG.gain, t, Math.max(gain, EPS), 0.001, decay);
  const an = g.noise('white', t, aEnd);
  const af = g.filter('highpass', 7200, 0.7);
  an.connect(af);
  af.connect(aG);
  aG.connect(out);

  const bG = g.gain(EPS);
  const bEnd = percEnv(bG.gain, t, Math.max(gain * 0.42, EPS), 0.001, decay * 0.7);
  const bn = g.noise('white', t, bEnd);
  const bf = g.filter('bandpass', 9800, 1.3);
  bn.connect(bf);
  bf.connect(bG);
  bG.connect(out);
}

/** 沙锤：粉噪声带通 + 柔和起音 */
export function shaker(host: SynthHost, dest: AudioNode, t: number, gain = 0.05, opts: { rev?: number; pan?: number; decay?: number } = {}): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const sG = g.gain(EPS);
  const end = percEnv(sG.gain, t, Math.max(gain, EPS), 0.011, opts.decay ?? 0.058);
  const ns = g.noise('pink', t, end);
  const nf = g.filter('bandpass', 5200, 1.25);
  ns.connect(nf);
  nf.connect(sG);
  sG.connect(out);
}

export interface RimOpts {
  rev?: number;
  pitch?: number;
  pan?: number;
  decay?: number;
}

/** 木鱼 / 边击：短促清脆的木质音头 */
export function rim(host: SynthHost, dest: AudioNode, t: number, gain = 0.14, opts: RimOpts = {}): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const pitch = opts.pitch ?? 1050;
  const decay = opts.decay ?? 0.026;

  const aG = g.gain(EPS);
  const aEnd = percEnv(aG.gain, t, Math.max(gain, EPS), 0.0008, decay);
  const a = g.osc('sine', pitch, t, aEnd);
  a.connect(aG);
  aG.connect(out);

  const bG = g.gain(EPS);
  const bEnd = percEnv(bG.gain, t, Math.max(gain * 0.32, EPS), 0.0008, decay * 0.55);
  const b = g.osc('sine', pitch * 1.53, t, bEnd);
  b.connect(bG);
  bG.connect(out);

  const cG = g.gain(EPS);
  const cEnd = percEnv(cG.gain, t, Math.max(gain * 0.32, EPS), 0.001, 0.009);
  const cn = g.noise('white', t, cEnd);
  const cf = g.filter('bandpass', 3100, 1.1);
  cn.connect(cf);
  cf.connect(cG);
  cG.connect(out);
}

export interface TickOpts {
  rev?: number;
  pitch?: number;
  pan?: number;
  decay?: number;
}

/** 钟表嘀嗒 / 计时提示的合成原料（音量由调用方给得很轻） */
export function tick(host: SynthHost, dest: AudioNode, t: number, gain = 0.05, opts: TickOpts = {}): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const pitch = opts.pitch ?? 2100;
  const decay = opts.decay ?? 0.022;

  const aG = g.gain(EPS);
  const aEnd = percEnv(aG.gain, t, Math.max(gain * 0.85, EPS), 0.0008, decay);
  const a = g.osc('sine', pitch, t, aEnd);
  a.connect(aG);
  aG.connect(out);

  const bG = g.gain(EPS);
  const bEnd = percEnv(bG.gain, t, Math.max(gain * 0.24, EPS), 0.0008, decay * 0.5);
  const b = g.osc('sine', pitch * 2.03, t, bEnd);
  b.connect(bG);
  bG.connect(out);

  const cG = g.gain(EPS);
  const cEnd = percEnv(cG.gain, t, Math.max(gain * 0.34, EPS), 0.001, 0.006);
  const cn = g.noise('white', t, cEnd);
  const cf = g.filter('bandpass', 4600, 1.2);
  cn.connect(cf);
  cf.connect(cG);
  cG.connect(out);
}

/** 心跳：一长一短两下低频重击（lub-dub） */
export function heartbeat(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  gain = 0.32,
  opts: { rev?: number; pitch?: number; pan?: number; gap?: number } = {},
): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const pitch = opts.pitch ?? 58;
  const gap = opts.gap ?? 0.16;

  const beats: Array<{ at: number; peak: number; decay: number; f: number }> = [
    { at: t, peak: gain, decay: 0.17, f: pitch },
    { at: t + gap, peak: gain * 0.66, decay: 0.22, f: pitch * 0.92 },
  ];
  for (const b of beats) {
    const amp = g.gain(EPS);
    const end = percEnv(amp.gain, b.at, Math.max(b.peak, EPS), 0.012, b.decay);
    const o = g.osc('sine', b.f * 1.55, b.at, end);
    o.frequency.exponentialRampToValueAtTime(b.f, b.at + 0.06);
    o.frequency.exponentialRampToValueAtTime(b.f * 0.7, b.at + 0.2);
    const sh = g.shaper(1.4);
    o.connect(sh);
    sh.connect(amp);
    amp.connect(out);

    // 低频“肉感”噪声
    const nG = g.gain(EPS);
    const nEnd = percEnv(nG.gain, b.at, Math.max(b.peak * 0.22, EPS), 0.01, b.decay * 0.7);
    const ns = g.noise('pink', b.at, nEnd);
    const nf = g.filter('lowpass', 110, 0.8);
    ns.connect(nf);
    nf.connect(nG);
    nG.connect(out);
  }
}

// ===========================================================================
//  贝斯 / 铺底
// ===========================================================================

export type BassTone = 'sub' | 'pulse' | 'pluck' | 'drone';

export interface BassOpts {
  tone?: BassTone;
  rev?: number;
  cutoff?: number;
  q?: number;
  attack?: number;
  release?: number;
  pan?: number;
  drive?: number;
}

/**
 * 贝斯：sub（绵长低频）、pulse（带滤波包络的脉冲）、
 * pluck（拨奏）、drone（电影感低音长音）。
 */
export function bass(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  midi: number,
  dur: number,
  gain = 0.25,
  opts: BassOpts = {},
): void {
  const tone = opts.tone ?? 'pulse';
  const f = midiToFreq(midi);
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);

  const attack =
    opts.attack ?? (tone === 'pulse' ? 0.006 : tone === 'pluck' ? 0.004 : tone === 'drone' ? 0.5 : 0.09);
  const release =
    opts.release ?? (tone === 'pulse' ? 0.09 : tone === 'pluck' ? 0.26 : tone === 'drone' ? 1.15 : 0.4);
  const durSafe = Math.max(dur, attack + 0.02);
  const hold = Math.max(0.02, durSafe - attack);

  // 主振荡器组（经过滤波，带共振峰/亮度的包络）
  const mainAmp = g.gain(EPS);
  const mainEnd = sustainEnv(mainAmp.gain, t, Math.max(gain * 0.72, EPS), attack, hold, release);
  const subAmp = g.gain(EPS);
  const subEnd = sustainEnv(subAmp.gain, t, Math.max(gain * 0.44, EPS), attack, hold, release);
  const stopAt = Math.max(mainEnd, subEnd);
  const totalEnd = t + attack + hold + release;

  let mainType: OscillatorType = 'sawtooth';
  let baseCut = 300;
  let q = 1.2;
  let secondOsc = false;

  if (tone === 'pulse') {
    mainType = 'sawtooth';
    baseCut = opts.cutoff ?? clamp(f * 5.2, 240, 1100);
    q = opts.q ?? 2.6;
    secondOsc = true;
  } else if (tone === 'pluck') {
    mainType = 'sawtooth';
    baseCut = opts.cutoff ?? clamp(f * 6.5, 320, 1700);
    q = opts.q ?? 1.5;
  } else if (tone === 'drone') {
    mainType = 'sawtooth';
    baseCut = opts.cutoff ?? clamp(f * 3.4, 130, 420);
    q = opts.q ?? 0.8;
    secondOsc = true;
  } else {
    mainType = 'triangle';
    baseCut = opts.cutoff ?? clamp(f * 4.5, 200, 620);
    q = opts.q ?? 0.7;
  }

  const flt = g.filter('lowpass', baseCut, q);
  flt.frequency.setValueAtTime(baseCut, t);
  if (tone === 'pulse') {
    flt.frequency.exponentialRampToValueAtTime(Math.max(baseCut * 1.2, baseCut * 3.3), t + 0.013);
    flt.frequency.exponentialRampToValueAtTime(Math.max(baseCut * 1.05, baseCut * 1.1), t + Math.min(0.22, hold + 0.02));
    flt.frequency.exponentialRampToValueAtTime(baseCut * 0.82, totalEnd);
  } else if (tone === 'pluck') {
    flt.frequency.exponentialRampToValueAtTime(baseCut * 3.8, t + 0.008);
    flt.frequency.exponentialRampToValueAtTime(baseCut * 0.85, t + Math.min(0.18, Math.max(0.05, durSafe)));
  } else if (tone === 'drone') {
    flt.frequency.exponentialRampToValueAtTime(baseCut * 1.22, t + attack);
    flt.frequency.exponentialRampToValueAtTime(baseCut * 0.8, totalEnd);
  }
  flt.connect(mainAmp);
  mainAmp.connect(out);

  // 主音
  const o1 = g.osc(mainType, f, t, stopAt);
  o1.connect(flt);
  if (secondOsc) {
    const o2 = g.osc(mainType === 'sawtooth' ? 'sawtooth' : 'square', f, t, stopAt, 7);
    const lg = g.gain(tone === 'drone' ? 0.5 : 0.42);
    o2.connect(lg);
    lg.connect(flt);
  }
  if (tone === 'pluck') {
    const tri = g.osc('triangle', f, t, stopAt, -4);
    const tg = g.gain(0.55);
    tri.connect(tg);
    tg.connect(flt);
  }

  // 正弦低音补强
  const sub = g.osc('sine', f, t, stopAt);
  sub.connect(subAmp);
  subAmp.connect(out);
}

export type PadTone = 'dark' | 'warm' | 'strings' | 'choir' | 'bright';

interface PadConfig {
  wave: OscillatorType;
  cutoff: number;
  q: number;
  attack: number;
  release: number;
  detune: number;
}

const PAD_CONFIG: Record<PadTone, PadConfig> = {
  dark: { wave: 'sawtooth', cutoff: 560, q: 0.7, attack: 0.9, release: 1.7, detune: 6 },
  warm: { wave: 'sawtooth', cutoff: 900, q: 0.65, attack: 0.5, release: 1.1, detune: 7 },
  strings: { wave: 'sawtooth', cutoff: 1500, q: 0.55, attack: 0.38, release: 0.95, detune: 9 },
  choir: { wave: 'triangle', cutoff: 1300, q: 0.6, attack: 0.6, release: 1.25, detune: 6 },
  bright: { wave: 'sawtooth', cutoff: 2500, q: 0.5, attack: 0.32, release: 0.85, detune: 8 },
};

export interface PadOpts {
  tone?: PadTone;
  rev?: number;
  attack?: number;
  release?: number;
  cutoff?: number;
  detune?: number;
  spread?: number;
  pan?: number;
  /** 顶部加一层轻三角波（高八度空气感） */
  air?: number;
}

/**
 * 铺底和弦垫：每个音 2 个微失谐锯齿波，立体声展开，经共享低通滤波与慢包络。
 * @param dur 起音后到开始释放前的持续时间（秒，含 attack）
 */
export function pad(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  notes: number[],
  dur: number,
  gain = 0.16,
  opts: PadOpts = {},
): void {
  if (notes.length === 0) return;
  const cfg = PAD_CONFIG[opts.tone ?? 'warm'];
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);

  const durSafe = Math.max(0.05, dur);
  const attack = Math.max(0.01, Math.min(opts.attack ?? cfg.attack, durSafe - 0.005));
  const hold = Math.max(0.012, durSafe - attack);
  const release = Math.max(0.04, opts.release ?? cfg.release);

  const amp = g.gain(EPS);
  const end = sustainEnv(amp.gain, t, Math.max(gain, EPS), attack, hold, release);
  const cutoff = opts.cutoff ?? cfg.cutoff;
  const flt = g.filter('lowpass', cutoff, cfg.q);
  flt.frequency.setValueAtTime(Math.max(40, cutoff * 0.7), t);
  flt.frequency.exponentialRampToValueAtTime(Math.max(45, cutoff), t + attack);
  flt.frequency.exponentialRampToValueAtTime(Math.max(40, cutoff * 0.8), end);
  flt.connect(amp);
  amp.connect(out);

  const spread = opts.spread ?? 0.38;
  const detuneBase = opts.detune ?? cfg.detune;
  const n = notes.length;
  const levelEach = 1 / (n * 2);
  for (let i = 0; i < n; i++) {
    const f = midiToFreq(notes[i]);
    const panCenter = ((i / Math.max(1, n - 1)) - 0.5) * 0.35;
    for (let k = 0; k < 2; k++) {
      const det = (k === 0 ? -1 : 1) * detuneBase + rand(-1.2, 1.2);
      const o = g.osc(cfg.wave, f, t, end, det);
      const lv = g.gain(levelEach);
      const pn = g.panner(clamp(panCenter + (k === 0 ? -spread : spread) * 0.6, -0.85, 0.85));
      o.connect(lv);
      lv.connect(pn);
      pn.connect(flt);
    }
    if (opts.air && opts.air > 0.001 && i >= n - 2) {
      const o = g.osc('triangle', f * 2, t, end, rand(-3, 3));
      const lv = g.gain((opts.air * 0.6) / Math.max(1, n * 2));
      const pn = g.panner(clamp(-panCenter * 0.7, -0.7, 0.7));
      o.connect(lv);
      lv.connect(pn);
      pn.connect(flt);
    }
  }
}

export interface BrassOpts {
  rev?: number;
  pan?: number;
  bright?: number;
  attack?: number;
  release?: number;
  vibrato?: boolean;
}

/** 铜管/号角：双锯齿波 + 低通包络（“blat”感）+ 延迟进入的颤音 */
export function brass(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  midi: number,
  dur: number,
  gain = 0.2,
  opts: BrassOpts = {},
): void {
  const f = midiToFreq(midi);
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);

  const attack = Math.max(0.012, opts.attack ?? 0.055);
  const durSafe = Math.max(attack + 0.04, dur);
  const hold = Math.max(0.012, durSafe - attack);
  const release = Math.max(0.04, opts.release ?? 0.24);

  const amp = g.gain(EPS);
  const end = sustainEnv(amp.gain, t, Math.max(gain, EPS), attack, hold, release);

  const bright = opts.bright ?? 1;
  const baseCut = clamp(f * 1.05, 140, 620);
  const peakCut = clamp(f * 4.4 * bright, 420, 3600);
  const flt = g.filter('lowpass', baseCut, 1.05);
  flt.frequency.setValueAtTime(baseCut, t);
  flt.frequency.exponentialRampToValueAtTime(peakCut, t + Math.min(0.09, Math.max(0.03, attack * 1.4)));
  flt.frequency.exponentialRampToValueAtTime(Math.max(baseCut * 1.3, peakCut * 0.5), t + Math.min(0.3, attack + hold * 0.5 + 0.04));
  flt.frequency.exponentialRampToValueAtTime(baseCut, Math.max(end, t + attack + hold + release));
  flt.connect(amp);
  amp.connect(out);

  const o1 = g.osc('sawtooth', f, t, end, -4);
  const o2 = g.osc('sawtooth', f, t, end, 5);
  const g1 = g.gain(0.5);
  const g2 = g.gain(0.44);
  o1.connect(g1);
  g1.connect(flt);
  o2.connect(g2);
  g2.connect(flt);

  if (opts.vibrato !== false) {
    const lfo = g.osc('sine', 5.1, t, end);
    const depth = g.gain(0);
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(4.5, t + Math.min(0.4, Math.max(0.15, durSafe * 0.5)));
    lfo.connect(depth);
    depth.connect(o1.detune);
    depth.connect(o2.detune);
  }
}

// ===========================================================================
//  弹拨 / 键盘 / 金属
// ===========================================================================

export interface MalletOpts {
  rev?: number;
  pan?: number;
  decay?: number;
  bright?: number;
}

/** 马林巴 / 卡林巴式软槌音色：正弦基频 + 非谐波泛音 + 槌击噪声 */
export function mallet(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  midi: number,
  gain = 0.1,
  opts: MalletOpts = {},
): void {
  const f = midiToFreq(midi);
  const decay = opts.decay ?? 0.65;
  const bright = opts.bright ?? 1;
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);

  const partials: Array<{ ratio: number; level: number; decay: number }> = [
    { ratio: 1, level: 0.86, decay },
    { ratio: 3.94, level: 0.16 * bright, decay: decay * 0.28 },
    { ratio: 9.2, level: 0.055 * bright, decay: decay * 0.12 },
  ];
  for (const p of partials) {
    const amp = g.gain(EPS);
    const end = percEnv(amp.gain, t, Math.max(gain * p.level, EPS), 0.002, p.decay);
    const o = g.osc('sine', f * p.ratio * rand(0.998, 1.002), t, end);
    o.connect(amp);
    amp.connect(out);
  }
  // 槌头敲击
  const cG = g.gain(EPS);
  const cEnd = percEnv(cG.gain, t, Math.max(gain * 0.1 * bright, EPS), 0.001, 0.008);
  const cn = g.noise('pink', t, cEnd);
  const cf = g.filter('bandpass', clamp(f * 4, 800, 5200), 0.9);
  cn.connect(cf);
  cf.connect(cG);
  cG.connect(out);
}

export interface PluckOpts {
  rev?: number;
  pan?: number;
  decay?: number;
  bright?: number;
  type?: 'harp' | 'synth';
}

/** 拨弦/竖琴/合成拨奏：锯齿+三角（或方波）经滤波包络，短促有颗粒感 */
export function pluck(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  midi: number,
  gain = 0.09,
  opts: PluckOpts = {},
): void {
  const f = midiToFreq(midi);
  const type = opts.type ?? 'harp';
  const decay = opts.decay ?? (type === 'harp' ? 0.55 : 0.28);
  const bright = opts.bright ?? 1;
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);

  const amp = g.gain(EPS);
  const end = percEnv(amp.gain, t, Math.max(gain, EPS), 0.002, decay);
  const baseCut = clamp(f * (type === 'harp' ? 3.2 : 2.4) * bright, 500, 5400);
  const flt = g.filter('lowpass', baseCut, type === 'harp' ? 0.75 : 1.5);
  flt.frequency.setValueAtTime(baseCut, t);
  flt.frequency.exponentialRampToValueAtTime(Math.max(baseCut * 1.1, baseCut * 2.6), t + 0.009);
  flt.frequency.exponentialRampToValueAtTime(baseCut * 0.72, t + Math.max(0.06, decay * 0.6));
  flt.connect(amp);
  amp.connect(out);

  if (type === 'harp') {
    const o1 = g.osc('triangle', f, t, end, -2);
    const l1 = g.gain(0.62);
    o1.connect(l1);
    l1.connect(flt);
    const o2 = g.osc('sawtooth', f, t, end, 4);
    const l2 = g.gain(0.24);
    o2.connect(l2);
    l2.connect(flt);
    const o3 = g.osc('sine', f * 2, t, end);
    const l3 = g.gain(0.14);
    o3.connect(l3);
    l3.connect(flt);
  } else {
    const o1 = g.osc('sawtooth', f, t, end, -3);
    const l1 = g.gain(0.55);
    o1.connect(l1);
    l1.connect(flt);
    const o2 = g.osc('square', f, t, end, 6);
    const l2 = g.gain(0.3);
    o2.connect(l2);
    l2.connect(flt);
  }
}

export interface BellOpts {
  rev?: number;
  pan?: number;
  decay?: number;
}

/** 钟琴 / 铃：非谐波正弦泛音簇，各自指数衰减 */
export function bell(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  midi: number,
  gain = 0.1,
  opts: BellOpts = {},
): void {
  const f = midiToFreq(midi);
  const decay = opts.decay ?? 1.8;
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);

  const partials: Array<{ ratio: number; level: number; factor: number }> = [
    { ratio: 1, level: 0.55, factor: 1 },
    { ratio: 2, level: 0.25, factor: 0.68 },
    { ratio: 2.76, level: 0.15, factor: 0.5 },
    { ratio: 5.4, level: 0.07, factor: 0.3 },
    { ratio: 8.93, level: 0.04, factor: 0.2 },
  ];
  for (const p of partials) {
    const ratio = p.ratio === 1 ? 1 : p.ratio * rand(0.997, 1.003);
    const amp = g.gain(EPS);
    const end = percEnv(amp.gain, t, Math.max(gain * p.level, EPS), 0.002, decay * p.factor);
    const o = g.osc('sine', f * ratio, t, end);
    o.connect(amp);
    amp.connect(out);
  }
}

export interface AnvilOpts {
  rev?: number;
  pan?: number;
  decay?: number;
  bright?: number;
}

/** 铁砧 / 钢片钟：明亮非谐波泛音簇 + 敲击瞬态 + 一点低频体感 */
export function anvil(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  midi: number,
  gain = 0.12,
  opts: AnvilOpts = {},
): void {
  const f = midiToFreq(midi);
  const decay = opts.decay ?? 1.5;
  const bright = opts.bright ?? 1;
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);

  const partials: Array<{ ratio: number; level: number; factor: number }> = [
    { ratio: 1, level: 0.5, factor: 1 },
    { ratio: 2.01, level: 0.4, factor: 0.92 },
    { ratio: 2.98, level: 0.32, factor: 0.8 },
    { ratio: 4.07, level: 0.24 * bright, factor: 0.68 },
    { ratio: 5.43, level: 0.17 * bright, factor: 0.55 },
    { ratio: 6.79, level: 0.12 * bright, factor: 0.44 },
    { ratio: 8.6, level: 0.075 * bright, factor: 0.34 },
    { ratio: 10.2, level: 0.045 * bright, factor: 0.26 },
  ];
  for (const p of partials) {
    const ratio = p.ratio === 1 ? 1 : p.ratio * rand(0.996, 1.005);
    const amp = g.gain(EPS);
    const end = percEnv(amp.gain, t, Math.max(gain * p.level * 0.62, EPS), 0.0015, decay * p.factor);
    const o = g.osc('sine', f * ratio, t, end);
    o.connect(amp);
    amp.connect(out);
  }

  // 敲击噪声
  const cG = g.gain(EPS);
  const cEnd = percEnv(cG.gain, t, Math.max(gain * 0.4, EPS), 0.001, 0.012);
  const cn = g.noise('white', t, cEnd);
  const cf = g.filter('bandpass', clamp(f * 4.2, 1200, 5200), 0.9);
  cn.connect(cf);
  cf.connect(cG);
  cG.connect(out);

  // 低频体感
  const bG = g.gain(EPS);
  const bEnd = percEnv(bG.gain, t, Math.max(gain * 0.22, EPS), 0.004, 0.09);
  const bo = g.osc('sine', f * 0.5, t, bEnd);
  bo.frequency.exponentialRampToValueAtTime(f * 0.42, t + 0.08);
  bo.connect(bG);
  bG.connect(out);
}

export interface TimpaniOpts {
  rev?: number;
  decay?: number;
  pan?: number;
}

/** 定音鼓：定音正弦的下潜与自然衰减 + 鼓皮噪声 */
export function timpani(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  midi: number,
  gain = 0.3,
  opts: TimpaniOpts = {},
): void {
  const f = midiToFreq(midi);
  const decay = opts.decay ?? 1.15;
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);

  const amp = g.gain(EPS);
  const end = percEnv(amp.gain, t, Math.max(gain, EPS), 0.004, decay);
  const o = g.osc('sine', f * 1.22, t, end);
  o.frequency.exponentialRampToValueAtTime(f * 1.01, t + 0.04);
  o.frequency.exponentialRampToValueAtTime(f * 0.975, t + 0.3);
  const sh = g.shaper(1.45);
  o.connect(sh);
  sh.connect(amp);
  amp.connect(out);

  // 第二泛音（定音鼓的“咚咚”木质）
  const a2 = g.gain(EPS);
  const end2 = percEnv(a2.gain, t, Math.max(gain * 0.2, EPS), 0.004, decay * 0.5);
  const o2 = g.osc('sine', f * 1.5, t, end2);
  o2.connect(a2);
  a2.connect(out);

  // 鼓皮噪声
  const nG = g.gain(EPS);
  const nEnd = percEnv(nG.gain, t, Math.max(gain * 0.32, EPS), 0.003, 0.075);
  const ns = g.noise('pink', t, nEnd);
  const nf = g.filter('lowpass', clamp(f * 3.4, 140, 340), 0.8);
  ns.connect(nf);
  nf.connect(nG);
  nG.connect(out);
}

export interface CymbalOpts {
  rev?: number;
  decay?: number;
  pan?: number;
  /** 渐强时长（秒）：声音在 t 前 swell 秒开始渐强，于 t 时刻达到峰值，用于镲片滚奏/渐强 */
  swell?: number;
}

/** 吊镲 / 渐强镲：高通噪声 + 带通亮噪声 + 高频金属方波簇 */
export function cymbal(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  gain = 0.15,
  opts: CymbalOpts = {},
): void {
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const decay = opts.decay ?? 1.5;
  const swell = Math.max(0, opts.swell ?? 0);
  const start = Math.max(0.005, t - swell);

  const env = g.gain(EPS);
  const end = swellEnv(env.gain, start, t, Math.max(gain, EPS), decay);

  // 主噪声
  const n1 = g.noise('white', start, end);
  const f1 = g.filter('highpass', 4800, 0.7);
  n1.connect(f1);
  f1.connect(env);

  // 亮噪声
  const n2 = g.noise('white', start, end);
  const f2 = g.filter('bandpass', 8400, 1.1);
  const l2 = g.gain(0.5);
  n2.connect(f2);
  f2.connect(l2);
  l2.connect(env);

  // 金属泛音簇（方波）
  const metalFreqs = [4210, 5370, 6630, 7940, 9310, 10840];
  const metal = g.gain(0.11);
  const hp = g.filter('highpass', 5200, 0.7);
  for (const mf of metalFreqs) {
    const o = g.osc('square', mf * rand(0.985, 1.015), start, end);
    o.connect(hp);
  }
  hp.connect(metal);
  metal.connect(env);

  env.connect(out);
}

export interface RiserOpts {
  rev?: number;
  pan?: number;
  from?: number;
  to?: number;
}

/** 上升音效：带通噪声上扫 + 低频正弦上扫，渐强后骤停（用于转场/揭晓前） */
export function riser(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  dur: number,
  gain = 0.12,
  opts: RiserOpts = {},
): void {
  const d = Math.max(0.25, dur);
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const out = outTarget(v, opts.pan ?? 0);
  const peakT = t + d * 0.92;
  const end = t + d + 0.06;

  const env = g.gain(EPS);
  env.gain.setValueAtTime(EPS, t);
  env.gain.exponentialRampToValueAtTime(Math.max(gain, EPS), peakT);
  env.gain.exponentialRampToValueAtTime(EPS * 2, end);
  env.gain.setValueAtTime(0, end + 0.01);
  env.connect(out);

  const from = opts.from ?? 280;
  const to = opts.to ?? 3400;
  // 噪声扫频
  const nG = g.gain(0.82);
  const ns = g.noise('white', t, end);
  const nf = g.filter('bandpass', from, 1.5);
  nf.frequency.setValueAtTime(Math.max(30, from), t);
  nf.frequency.exponentialRampToValueAtTime(Math.max(60, to), peakT);
  ns.connect(nf);
  nf.connect(nG);
  nG.connect(env);

  // 低频上扫
  const o = g.osc('sawtooth', from * 0.28, t, end);
  o.frequency.exponentialRampToValueAtTime(to * 0.3, peakT);
  const lp = g.filter('lowpass', 380, 0.9);
  const oG = g.gain(0.16);
  o.connect(lp);
  lp.connect(oG);
  oG.connect(env);
}

export interface WhooshOpts {
  rev?: number;
  /** 起点声像；与 panTo 一起构成掠过感 */
  pan?: number;
  panTo?: number;
  from?: number;
  mid?: number;
  to?: number;
  kind?: 'white' | 'pink' | 'brown';
}

/** 过渡 whoosh：带通噪声先上扫再回落 + 声像掠过 + 渐强渐弱包络 */
export function whoosh(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  dur: number,
  gain = 0.25,
  opts: WhooshOpts = {},
): void {
  const d = Math.max(0.12, dur);
  const v = createVoice(host, dest, opts.rev ?? 0);
  const g = v.g;
  const env = g.gain(EPS);
  const peakT = t + d * 0.45;
  const end = swellEnv(env.gain, t, peakT, Math.max(gain, EPS), d * 0.55);

  const from = opts.from ?? 350;
  const mid = opts.mid ?? 2300;
  const to = opts.to ?? 520;
  const ns = g.noise(opts.kind ?? 'pink', t, end);
  const bp = g.filter('bandpass', from, 1.1);
  bp.frequency.setValueAtTime(from, t);
  bp.frequency.exponentialRampToValueAtTime(mid, t + d * 0.45);
  bp.frequency.exponentialRampToValueAtTime(Math.max(60, to), t + d * 0.98);
  ns.connect(bp);
  bp.connect(env);

  const panFrom = opts.pan ?? -0.4;
  const panTo = opts.panTo ?? 0.4;
  if (Math.abs(panFrom - panTo) > 0.02 || Math.abs(panFrom) > 0.02) {
    const p = g.panner(clamp(panFrom, -1, 1));
    p.pan.setValueAtTime(clamp(panFrom, -1, 1), t);
    p.pan.linearRampToValueAtTime(clamp(panTo, -1, 1), t + d);
    env.connect(p);
    p.connect(v.out);
  } else {
    env.connect(v.out);
  }
}
