// ============================================================================
//  音效库：40 个 cue 全部由 Web Audio 节点实时合成
//  —— UI / 锻造 / 节目效果 / 测试 / 终局。每个 cue 接受绝对起始时间 t 与
//     音量系数 v（0..1），内部所有声部挂在 VoiceGraph 上自动回收。
// ============================================================================

import {
  clamp,
  createVoice,
  EPS,
  midiToFreq,
  percEnv,
  rand,
  randExp,
  randInt,
  sustainEnv,
  swellEnv,
  type NoiseKind,
  type SynthHost,
  type VoiceGraph,
} from './synth';
import {
  bell,
  brass,
  cymbal,
  heartbeat,
  kick,
  mallet,
  pad,
  pluck,
  riser,
  snare,
  taiko,
  tick,
  timpani,
  tom,
  whoosh,
} from './instruments';
import type { AudioCue, PlayOptions } from './types';

// ===========================================================================
//  内部小工具
// ===========================================================================

interface Voice2 {
  g: VoiceGraph;
  out: AudioNode;
}

function voiceOut(host: SynthHost, dest: AudioNode, rev = 0): Voice2 {
  const v = createVoice(host, dest, rev);
  return { g: v.g, out: v.out };
}

/** 单音正弦/三角/锯齿打击：带包络与可选滑音，接到 dest */
function addTone(
  g: VoiceGraph,
  dest: AudioNode,
  type: OscillatorType,
  freq: number,
  t: number,
  peak: number,
  attack: number,
  decay: number,
  toFreq?: number,
  glideTime = 0.08,
  hold = 0,
): GainNode {
  const amp = g.gain(EPS);
  const end = percEnv(amp.gain, t, Math.max(peak, EPS), attack, decay, hold);
  const o = g.osc(type, Math.max(1, freq), t, end);
  if (toFreq !== undefined && toFreq !== freq) {
    const gt = Math.max(0.005, Math.min(glideTime, attack + decay + hold));
    o.frequency.exponentialRampToValueAtTime(Math.max(1, toFreq), t + gt);
  }
  o.connect(amp);
  amp.connect(dest);
  return amp;
}

/** 一段经过静态滤波的噪声打击，接到 dest */
function addNoise(
  g: VoiceGraph,
  dest: AudioNode,
  kind: NoiseKind,
  t: number,
  peak: number,
  attack: number,
  decay: number,
  filterType: BiquadFilterType,
  freq: number,
  q: number,
  hold = 0,
): GainNode {
  const amp = g.gain(EPS);
  const end = percEnv(amp.gain, t, Math.max(peak, EPS), attack, decay, hold);
  const src = g.noise(kind, t, end);
  const flt = g.filter(filterType, freq, q);
  src.connect(flt);
  flt.connect(amp);
  amp.connect(dest);
  return amp;
}

/** 持续噪声层：自行设定包络，返回 { filter, src, end } 供调用方继续自动化 */
function sustainedNoise(
  g: VoiceGraph,
  dest: AudioNode,
  kind: NoiseKind,
  t: number,
  peak: number,
  attack: number,
  dur: number,
  filterType: BiquadFilterType,
  center: number,
  q: number,
  endCenter?: number,
): { amp: GainNode; filter: BiquadFilterNode; src: AudioBufferSourceNode; end: number } {
  const end = t + Math.max(0.05, dur);
  const amp = g.gain(EPS);
  amp.gain.setValueAtTime(EPS, t);
  amp.gain.linearRampToValueAtTime(Math.max(peak, EPS), t + Math.max(0.002, Math.min(attack, dur * 0.5)));
  amp.gain.exponentialRampToValueAtTime(EPS, end);
  amp.gain.setValueAtTime(0, end + 0.02);
  const src = g.noise(kind, t, end + 0.03);
  const filter = g.filter(filterType, center, q);
  if (endCenter !== undefined && endCenter !== center) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, endCenter), end);
  }
  src.connect(filter);
  filter.connect(amp);
  amp.connect(dest);
  return { amp, filter, src, end: end + 0.04 };
}

/** 冒泡音：短促正弦，音高快速上滑（淬火气泡/沸腾） */
function addBubble(
  g: VoiceGraph,
  dest: AudioNode,
  at: number,
  freq: number,
  peak: number,
  decay: number,
  rise = 1.7,
): void {
  const amp = g.gain(EPS);
  const end = percEnv(amp.gain, at, Math.max(peak, EPS), 0.0018, decay);
  const o = g.osc('sine', freq, at, end);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * rise), at + Math.min(decay, 0.04));
  o.connect(amp);
  amp.connect(dest);
}

/**
 * 木头的吱呀声：锯齿波经高 Q 带通，随机阶梯式音高抖动 + 幅度断续。
 * 用于力量测试的“吱呀”与断裂前的受压感。
 */
function addCreak(
  g: VoiceGraph,
  dest: AudioNode,
  t: number,
  dur: number,
  peak: number,
  pitch = 180,
): void {
  const d = Math.max(0.08, dur);
  const amp = g.gain(EPS);
  // 断续的幅度包络
  amp.gain.setValueAtTime(EPS, t);
  const steps = Math.max(4, Math.round(d / 0.045));
  for (let i = 0; i < steps; i++) {
    const u = i / steps;
    const env = Math.sin(Math.PI * Math.min(1, u * 1.08)) ** 0.6 * rand(0.35, 1);
    amp.gain.linearRampToValueAtTime(Math.max(peak * env, EPS), t + (u + 0.7 / steps) * d);
  }
  amp.gain.linearRampToValueAtTime(EPS, t + d + 0.02);
  amp.gain.setValueAtTime(0, t + d + 0.03);

  const o = g.osc('sawtooth', pitch, t, t + d + 0.05);
  // 阶梯式音高抖动（“吱—呀—吱”）
  for (let i = 1; i <= steps; i++) {
    o.frequency.linearRampToValueAtTime(pitch * rand(0.72, 1.38), t + (i / steps) * d);
  }
  const bp = g.filter('bandpass', clamp(pitch * 4.4, 380, 1500), 4.2);
  o.connect(bp);
  bp.connect(amp);
  amp.connect(dest);

  // 摩擦噪声（木质纤维）
  const nAmp = g.gain(EPS);
  const nEnd = sustainEnv(nAmp.gain, t, Math.max(peak * 0.35, EPS), 0.02, d * 0.7, d * 0.25);
  const n = g.noise('pink', t, nEnd);
  const nf = g.filter('bandpass', clamp(pitch * 3.2, 320, 1200), 2.2);
  n.connect(nf);
  nf.connect(nAmp);
  nAmp.connect(dest);
}

// ===========================================================================
//  UI 音效（轻、短、有质感）
// ===========================================================================

function cueClick(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.04);
  addNoise(g, out, 'white', t, 0.1 * v, 0.0008, 0.008, 'bandpass', 3600, 1.2);
  const amp = g.gain(EPS);
  const end = percEnv(amp.gain, t, Math.max(0.28 * v, EPS), 0.001, 0.038);
  const o = g.osc('sine', 1280, t, end);
  o.frequency.exponentialRampToValueAtTime(860, t + 0.038);
  o.connect(amp);
  amp.connect(out);
}

function cueHover(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.03);
  addNoise(g, out, 'white', t, 0.016 * v, 0.002, 0.013, 'bandpass', 5600, 1.6);
  addTone(g, out, 'sine', 2350, t, 0.048 * v, 0.004, 0.032, 3050, 0.03);
}

function cueConfirm(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.12);
  // 第一声 D5
  addTone(g, out, 'sine', 587.33, t, 0.19 * v, 0.003, 0.2);
  addTone(g, out, 'sine', 1174.66, t, 0.055 * v, 0.002, 0.09);
  addTone(g, out, 'triangle', 1174.66, t, 0.028 * v, 0.002, 0.07);
  // 第二声 A5
  const t2 = t + 0.07;
  addTone(g, out, 'sine', 880, t2, 0.2 * v, 0.003, 0.26);
  addTone(g, out, 'sine', 1760, t2, 0.06 * v, 0.002, 0.11);
  addTone(g, out, 'sine', 2637, t2, 0.024 * v, 0.003, 0.12);
  addNoise(g, out, 'white', t2, 0.02 * v, 0.004, 0.05, 'highpass', 5000, 0.8);
}

function cueBack(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.06);
  // F4 → D4，柔和下行
  addTone(g, out, 'triangle', 349.23, t, 0.15 * v, 0.004, 0.1);
  addTone(g, out, 'sine', 349.23, t, 0.09 * v, 0.003, 0.11);
  const t2 = t + 0.065;
  addTone(g, out, 'triangle', 293.66, t2, 0.16 * v, 0.004, 0.14);
  addTone(g, out, 'sine', 293.66, t2, 0.1 * v, 0.003, 0.15);
  addNoise(g, out, 'pink', t, 0.05 * v, 0.01, 0.05, 'bandpass', 900, 0.8);
}

function cueSelect(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.06);
  addTone(g, out, 'sine', 1480, t, 0.13 * v, 0.002, 0.045, 1960, 0.03);
  addTone(g, out, 'sine', 600, t, 0.08 * v, 0.002, 0.03, 520, 0.03);
  addNoise(g, out, 'white', t, 0.055 * v, 0.0008, 0.012, 'bandpass', 4200, 1.2);
}

function cueDeny(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.04);
  for (let k = 0; k < 2; k++) {
    const at = t + k * 0.095;
    const amp = g.gain(EPS);
    const end = percEnv(amp.gain, at, Math.max((0.19 - k * 0.015) * v, EPS), 0.006, 0.07, 0.026);
    const base = 152 - k * 5;
    const o = g.osc('sawtooth', base, at, end);
    o.frequency.exponentialRampToValueAtTime(Math.max(40, 122 - k * 4), at + 0.085);
    const lp = g.filter('lowpass', 760, 1.1);
    o.connect(lp);
    lp.connect(amp);
    // 低八度三角波增加厚度
    const sub = g.osc('triangle', base * 0.5, at, end);
    const sg = g.gain(0.55);
    sub.connect(sg);
    sg.connect(amp);
    amp.connect(out);
  }
  addNoise(g, out, 'pink', t, 0.08 * v, 0.004, 0.05, 'lowpass', 300, 0.8);
}

function cueTimerTick(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.04);
  addTone(g, out, 'sine', 1320, t, 0.25 * v, 0.0008, 0.03);
  addTone(g, out, 'sine', 2640, t, 0.055 * v, 0.0008, 0.014);
  addNoise(g, out, 'white', t, 0.06 * v, 0.0008, 0.006, 'bandpass', 4700, 1.2);
}

function cueTimerUrgent(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.05);
  for (let i = 0; i < 2; i++) {
    const at = t + i * 0.072;
    const f = i === 0 ? 1760 : 2093;
    addTone(g, out, 'sine', f, at, 0.26 * v, 0.0008, 0.032);
    addTone(g, out, 'sine', f * 1.5, at, 0.05 * v, 0.0008, 0.015);
    addNoise(g, out, 'white', at, 0.055 * v, 0.0008, 0.006, 'bandpass', 5200, 1.2);
  }
}

function cueTimeUp(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.16);
  // D5 → A5 → D6 三连提示，柔和但明确
  const notes = [74, 81, 86];
  notes.forEach((m, i) => {
    const at = t + i * 0.11;
    const f = midiToFreq(m);
    addTone(g, out, 'sine', f, at, (0.2 - i * 0.03) * v, 0.004, 0.42);
    addTone(g, out, 'sine', f * 2, at, (0.05 - i * 0.008) * v, 0.003, 0.2);
    addTone(g, out, 'triangle', f, at, 0.05 * v, 0.004, 0.3);
  });
  addTone(g, out, 'sine', 150, t, 0.14 * v, 0.004, 0.16, 70, 0.14);
  addNoise(g, out, 'pink', t, 0.04 * v, 0.01, 0.3, 'bandpass', 700, 0.8);
}

// ===========================================================================
//  锻造音效
// ===========================================================================

interface MetalPartial {
  r: number;
  l: number;
  d: number;
}

/**
 * 锤击：金属锤头击打刀身。
 *  - perfect：清亮的高频泛音簇 + 长余韵 + 轻微铁砧 ring（低八度非谐波簇）+ 混响
 *  - good：普通金属敲击 + 短尾音
 *  - miss：沉闷短促的钝响，没有余韵
 * 每次播放对基频、泛音比例、衰减时长做微随机。
 */
function cueHammer(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  v: number,
  quality: 'perfect' | 'good' | 'miss',
): void {
  const rev = quality === 'perfect' ? 0.26 : quality === 'good' ? 0.13 : 0.03;
  const { g, out } = voiceOut(host, dest, rev);
  const gain = (quality === 'perfect' ? 0.62 : quality === 'good' ? 0.5 : 0.46) * v;
  const jitter = rand(0.96, 1.04);

  // 低频冲击（锤头质量感）
  addTone(
    g,
    out,
    'sine',
    165 * jitter,
    t,
    gain * 0.3,
    0.002,
    quality === 'miss' ? 0.075 : 0.085,
    quality === 'miss' ? 70 : 88,
    0.07,
  );

  // 瞬态噪声
  if (quality === 'miss') {
    addNoise(g, out, 'pink', t, gain * 0.3, 0.001, 0.03, 'lowpass', 700, 0.8);
    addNoise(g, out, 'pink', t, gain * 0.22, 0.001, 0.035, 'bandpass', 620, 0.9);
    addTone(g, out, 'triangle', 210 * jitter, t, gain * 0.22, 0.002, 0.05, 120, 0.05);
  } else {
    addNoise(
      g,
      out,
      'white',
      t,
      gain * 0.36,
      0.0008,
      quality === 'perfect' ? 0.014 : 0.011,
      'bandpass',
      quality === 'perfect' ? 4200 * jitter : 3400 * jitter,
      0.9,
    );
  }

  // 金属泛音簇
  let base = 0;
  let partials: MetalPartial[] = [];
  if (quality === 'perfect') {
    base = rand(940, 1120) * jitter;
    partials = [
      { r: 1, l: 0.42, d: 0.9 },
      { r: 1.51, l: 0.26, d: 0.72 },
      { r: 2.03, l: 0.33, d: 0.62 },
      { r: 2.71, l: 0.22, d: 0.5 },
      { r: 3.46, l: 0.18, d: 0.42 },
      { r: 4.37, l: 0.13, d: 0.34 },
      { r: 5.4, l: 0.09, d: 0.27 },
    ];
  } else if (quality === 'good') {
    base = rand(720, 890) * jitter;
    partials = [
      { r: 1, l: 0.4, d: 0.36 },
      { r: 1.47, l: 0.24, d: 0.3 },
      { r: 2.07, l: 0.28, d: 0.24 },
      { r: 2.72, l: 0.17, d: 0.19 },
      { r: 3.6, l: 0.12, d: 0.14 },
      { r: 4.8, l: 0.07, d: 0.1 },
    ];
  } else {
    base = rand(300, 390) * jitter;
    partials = [
      { r: 1, l: 0.34, d: 0.07 },
      { r: 1.63, l: 0.18, d: 0.055 },
      { r: 2.41, l: 0.1, d: 0.04 },
    ];
  }

  for (const p of partials) {
    const f = base * p.r;
    if (f > 12000) continue;
    addTone(g, out, 'sine', f, t, gain * p.l * (quality === 'miss' ? 1 : 0.82), 0.0012, p.d * rand(0.92, 1.08));
    // 高泛音叠一点微失谐方波，增加金属“咬劲”
    if (quality !== 'miss' && p.r >= 2.0) {
      addTone(g, out, 'square', f * rand(0.997, 1.003), t, gain * p.l * 0.085, 0.0015, p.d * 0.45);
    }
  }

  if (quality === 'perfect') {
    // 铁砧长余韵：低八度附近的非谐波簇
    const ringBase = rand(360, 440);
    const ringSpec: MetalPartial[] = [
      { r: 1, l: 0.2, d: 1.35 },
      { r: 2.01, l: 0.16, d: 1.2 },
      { r: 2.97, l: 0.13, d: 1.0 },
      { r: 4.1, l: 0.1, d: 0.85 },
      { r: 5.48, l: 0.075, d: 0.7 },
      { r: 6.92, l: 0.05, d: 0.55 },
    ];
    for (const p of ringSpec) {
      addTone(g, out, 'sine', ringBase * p.r * rand(0.996, 1.004), t, gain * p.l, 0.004, p.d * rand(0.92, 1.08));
    }
    // 高频“叮”的一声
    const ding = base * 6.2 * rand(0.98, 1.02);
    addTone(g, out, 'sine', ding, t, gain * 0.05, 0.002, 0.5, ding * 0.985, 0.05);
  } else if (quality === 'good') {
    addTone(g, out, 'sine', base * 2.97 * rand(0.99, 1.01), t, gain * 0.1, 0.003, 0.5);
    addTone(g, out, 'sine', base * 4.12 * rand(0.99, 1.01), t, gain * 0.06, 0.003, 0.4);
  }
}

/** 装配敲击：小巧清脆的金属“嗒” */
function cueAssemblyTap(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.14);
  const gain = 0.42 * v;
  const base = rand(1480, 1900);
  addTone(g, out, 'sine', 190, t, gain * 0.22, 0.001, 0.045, 110, 0.04);
  addNoise(g, out, 'white', t, gain * 0.3, 0.0008, 0.008, 'bandpass', 4200, 1.0);
  const partials: MetalPartial[] = [
    { r: 1, l: 0.42, d: 0.2 },
    { r: 1.52, l: 0.26, d: 0.17 },
    { r: 2.04, l: 0.3, d: 0.14 },
    { r: 2.73, l: 0.18, d: 0.11 },
    { r: 3.51, l: 0.12, d: 0.08 },
    { r: 4.62, l: 0.07, d: 0.06 },
  ];
  for (const p of partials) {
    addTone(g, out, 'sine', base * p.r, t, gain * p.l * 0.8, 0.001, p.d * rand(0.9, 1.1));
    if (p.r >= 2) addTone(g, out, 'triangle', base * p.r * 1.002, t, gain * p.l * 0.1, 0.001, p.d * 0.5);
  }
}

type QuenchMedium = 'oil' | 'water' | 'brine' | 'polymer';

/**
 * 淬火：按介质区分质感，持续约 1.5–2.5 秒。
 *  - oil：中频嘶嘶 + 油泡爆裂；water：猛烈宽频嘶声 + 蒸汽爆；brine：更亮更尖锐 + 碎裂泡；polymer：平稳低嘶声
 */
function cueQuench(host: SynthHost, dest: AudioNode, t: number, v: number, medium: QuenchMedium): void {
  if (medium === 'oil') {
    const dur = rand(1.95, 2.25);
    const { g, out } = voiceOut(host, dest, 0.08);
    // 主中频嘶声
    sustainedNoise(g, out, 'pink', t, 0.25 * v, 0.05, dur, 'bandpass', 1500, 0.72, 820);
    // 较低频的油面翻涌
    sustainedNoise(g, out, 'white', t, 0.09 * v, 0.07, dur * 0.9, 'bandpass', 620, 0.95, 380);
    // 初始蒸汽爆
    addNoise(g, out, 'white', t, 0.13 * v, 0.008, 0.17, 'highpass', 2000, 0.7);
    // 刀身入油
    addTone(g, out, 'sine', 130, t, 0.15 * v, 0.004, 0.14, 55, 0.12);
    // 油泡：数量多、音高偏低、圆润上滑
    const bubbles = 22;
    for (let i = 0; i < bubbles; i++) {
      const at = t + rand(0.06, dur * 0.82);
      const f = rand(260, 920) * (1 - 0.28 * ((at - t) / dur));
      addBubble(g, out, at, f, rand(0.022, 0.07) * v, rand(0.018, 0.06), rand(1.3, 2.0));
    }
    // 细碎油星爆裂
    for (let i = 0; i < 9; i++) {
      const at = t + rand(0.05, dur * 0.7);
      addNoise(g, out, 'white', at, rand(0.012, 0.035) * v, 0.001, rand(0.007, 0.02), 'bandpass', rand(1700, 4200), 2.4);
    }
  } else if (medium === 'water') {
    const dur = rand(1.85, 2.15);
    const { g, out } = voiceOut(host, dest, 0.13);
    // 猛烈宽频嘶声
    sustainedNoise(g, out, 'white', t, 0.27 * v, 0.028, dur, 'bandpass', 3000, 0.45, 1100);
    sustainedNoise(g, out, 'white', t, 0.085 * v, 0.02, dur * 0.88, 'highpass', 1400, 0.7);
    // 蒸汽爆（开头）
    addNoise(g, out, 'white', t, 0.33 * v, 0.012, 0.2, 'bandpass', 2500, 0.5);
    addNoise(g, out, 'white', t, 0.16 * v, 0.008, 0.14, 'highpass', 3600, 0.7);
    // 低频翻涌 + 入水冲击
    sustainedNoise(g, out, 'brown', t, 0.11 * v, 0.1, dur * 0.85, 'lowpass', 170, 0.7);
    addTone(g, out, 'sine', 122, t, 0.24 * v, 0.004, 0.18, 44, 0.15);
    // 大气泡
    for (let i = 0; i < 11; i++) {
      const at = t + rand(0.05, dur * 0.75);
      addBubble(g, out, at, rand(150, 470), rand(0.04, 0.1) * v, rand(0.03, 0.075), rand(1.3, 1.8));
    }
    // 少量水花细响
    for (let i = 0; i < 10; i++) {
      const at = t + rand(0.08, dur * 0.8);
      addNoise(g, out, 'white', at, rand(0.015, 0.04) * v, 0.001, rand(0.008, 0.025), 'bandpass', rand(1200, 3600), 1.8);
    }
  } else if (medium === 'brine') {
    const dur = rand(1.75, 2.0);
    const { g, out } = voiceOut(host, dest, 0.11);
    // 更亮更尖锐的嘶声 + 高频颤动
    const main = sustainedNoise(g, out, 'white', t, 0.23 * v, 0.03, dur, 'bandpass', 4200, 0.65, 2400);
    const lfo = g.osc('sine', 27, t, t + dur + 0.05);
    const lfoDepth = g.gain(0.055 * v);
    lfo.connect(lfoDepth);
    lfoDepth.connect(main.amp.gain);
    sustainedNoise(g, out, 'white', t, 0.07 * v, 0.04, dur * 0.9, 'highpass', 6200, 0.8);
    // 尖锐蒸汽爆
    addNoise(g, out, 'white', t, 0.16 * v, 0.008, 0.13, 'highpass', 4600, 0.7);
    addTone(g, out, 'sine', 140, t, 0.13 * v, 0.004, 0.13, 60, 0.1);
    // 碎裂泡：音高更高、衰减更短、数量更多
    for (let i = 0; i < 30; i++) {
      const at = t + rand(0.04, dur * 0.86);
      addBubble(g, out, at, rand(420, 1500), rand(0.015, 0.05) * v, rand(0.008, 0.03), rand(1.5, 2.4));
    }
    // 盐粒/晶体碎裂般的细脆响
    for (let i = 0; i < 20; i++) {
      const at = t + rand(0.05, dur * 0.8);
      addNoise(g, out, 'white', at, rand(0.012, 0.04) * v, 0.0008, rand(0.005, 0.016), 'bandpass', rand(2200, 5200), 2.8);
    }
  } else {
    // polymer：平稳、低沉的柔和嘶声
    const dur = rand(2.25, 2.5);
    const { g, out } = voiceOut(host, dest, 0.07);
    sustainedNoise(g, out, 'pink', t, 0.21 * v, 0.16, dur, 'bandpass', 560, 0.55, 360);
    sustainedNoise(g, out, 'brown', t, 0.09 * v, 0.2, dur * 0.9, 'lowpass', 190, 0.7);
    sustainedNoise(g, out, 'white', t, 0.035 * v, 0.28, dur * 0.72, 'bandpass', 1750, 1.0, 1100);
    // 温柔的入液声与极少的气泡
    addTone(g, out, 'sine', 108, t, 0.08 * v, 0.02, 0.22, 48, 0.2);
    for (let i = 0; i < 6; i++) {
      const at = t + rand(0.1, dur * 0.75);
      addBubble(g, out, at, rand(140, 280), rand(0.014, 0.03) * v, rand(0.04, 0.09), rand(1.15, 1.4));
    }
  }
}

/** 研磨：砂带/金属摩擦的短促尖叫（带通噪声 + 锯齿滑音）+ 火花噼啪，随 quality 变化 */
function cueGrind(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  v: number,
  quality: 'perfect' | 'good' | 'miss',
): void {
  const dur = quality === 'perfect' ? rand(0.56, 0.66) : quality === 'good' ? rand(0.48, 0.58) : rand(0.3, 0.38);
  const vel = quality === 'perfect' ? 1 : quality === 'good' ? 0.88 : 0.62;
  const bright = quality === 'perfect' ? 1.16 : quality === 'good' ? 1 : 0.7;
  const { g, out } = voiceOut(host, dest, 0.06);

  // 摩擦噪声：带通中心先上扬再回落
  const nAmp = g.gain(EPS);
  const nEnd = swellEnv(nAmp.gain, t, t + dur * 0.32, 0.19 * v * vel, dur * 0.68);
  const ns = g.noise('white', t, nEnd);
  const bp = g.filter('bandpass', 1700 * bright, 1.35);
  bp.frequency.setValueAtTime(1700 * bright, t);
  bp.frequency.exponentialRampToValueAtTime(3300 * bright, t + dur * 0.35);
  bp.frequency.exponentialRampToValueAtTime(2100 * bright, t + dur * 0.95);
  ns.connect(bp);
  bp.connect(nAmp);
  nAmp.connect(out);

  // 锯齿滑音“尖叫”
  const baseF = (quality === 'perfect' ? 720 : quality === 'good' ? 620 : 400) * rand(0.95, 1.05);
  const sAmp = g.gain(EPS);
  const sEnd = sustainEnv(sAmp.gain, t, 0.095 * v * vel, 0.035, dur * 0.45, dur * 0.4);
  const o = g.osc('sawtooth', baseF * 0.82, t, sEnd);
  o.frequency.exponentialRampToValueAtTime(baseF * 1.35, t + dur * 0.32);
  o.frequency.exponentialRampToValueAtTime(baseF * 0.95, t + dur * 0.8);
  const sh = g.shaper(1.8);
  const bp2 = g.filter('bandpass', 1900, 1.3);
  o.connect(sh);
  sh.connect(bp2);
  bp2.connect(sAmp);
  sAmp.connect(out);

  // 金属被磨的高频泛音
  const ringPartial = [3120, 4360, 5740];
  for (let i = 0; i < ringPartial.length; i++) {
    addTone(g, out, 'sine', ringPartial[i] * bright * rand(0.98, 1.02), t + 0.02, 0.024 * v * vel, 0.03, rand(0.14, 0.26));
  }

  // 火花噼啪
  const sparks = quality === 'perfect' ? 14 : quality === 'good' ? 9 : 4;
  for (let i = 0; i < sparks; i++) {
    const at = t + rand(0.04, dur * 0.9);
    addNoise(g, out, 'white', at, rand(0.02, 0.06) * v * vel, 0.0008, rand(0.005, 0.016), 'bandpass', rand(3400, 7600), 2.2);
  }
  // 砂带低频压迫感
  addNoise(g, out, 'brown', t, 0.07 * v * vel, 0.03, dur * 0.5, 'lowpass', 260, 0.8);
}

/** 炉火风箱：低频 whoosh，带通噪声先上扫再回落 */
function cueFireWhoosh(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const dur = rand(0.68, 0.82);
  const peakT = t + dur * 0.42;
  const { g, out } = voiceOut(host, dest, 0.05);

  const env = g.gain(EPS);
  const end = swellEnv(env.gain, t, peakT, 0.36 * v, dur * 0.58);
  const n = g.noise('brown', t, end);
  const bp = g.filter('bandpass', 140, 0.9);
  bp.frequency.setValueAtTime(140, t);
  bp.frequency.exponentialRampToValueAtTime(620, peakT);
  bp.frequency.exponentialRampToValueAtTime(190, t + dur);
  n.connect(bp);
  bp.connect(env);
  env.connect(out);

  const env2 = g.gain(EPS);
  const end2 = swellEnv(env2.gain, t, peakT, 0.1 * v, dur * 0.58);
  const n2 = g.noise('pink', t, end2);
  const bp2 = g.filter('bandpass', 650, 1.1);
  bp2.frequency.setValueAtTime(520, t);
  bp2.frequency.exponentialRampToValueAtTime(1900, peakT);
  bp2.frequency.exponentialRampToValueAtTime(700, t + dur);
  n2.connect(bp2);
  bp2.connect(env2);
  env2.connect(out);

  // 风箱木架的轻微吱声
  addTone(g, out, 'sawtooth', 86, t + 0.06, 0.03 * v, 0.05, 0.18, 122, 0.16);
}

/** 蒸汽：泄漏嘶声 + 轻微哨音与颤动 */
function cueSteam(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const dur = rand(0.86, 1.06);
  const { g, out } = voiceOut(host, dest, 0.07);

  // 主嘶声（带 9Hz 颤动）
  const main = sustainedNoise(g, out, 'white', t, 0.15 * v, 0.05, dur, 'bandpass', 5200, 0.8);
  const lfo = g.osc('sine', 9, t, t + dur + 0.05);
  const lg = g.gain(0.035 * v);
  lfo.connect(lg);
  lg.connect(main.amp.gain);

  // 哨音
  const wAmp = g.gain(EPS);
  const wEnd = sustainEnv(wAmp.gain, t, Math.max(0.022 * v, EPS), 0.08, dur * 0.5, dur * 0.3);
  const wo = g.osc('sine', 3100, t, wEnd);
  wo.frequency.exponentialRampToValueAtTime(2860, t + dur * 0.7);
  const wLfo = g.osc('sine', 6.2, t, wEnd);
  const wDepth = g.gain(22);
  wLfo.connect(wDepth);
  wDepth.connect(wo.frequency);
  wo.connect(wAmp);
  wAmp.connect(out);

  // 低频湿气
  addNoise(g, out, 'pink', t, 0.05 * v, 0.08, dur * 0.7, 'bandpass', 900, 0.7);
}

/** 抛光：闪烁泛音 + 闪粉噪声，轻柔上扬 */
function cuePolish(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.24);
  // 闪粉噪声：高通的细碎光泽，带 7.5Hz 颤动
  const env = g.gain(EPS);
  const peakT = t + 0.24;
  const end = swellEnv(env.gain, t, peakT, 0.075 * v, 0.58);
  const ns = g.noise('white', t, end);
  const hp = g.filter('highpass', 5200, 0.7);
  ns.connect(hp);
  const trem = g.gain(0.7);
  hp.connect(trem);
  trem.connect(env);
  env.connect(out);
  const lfo = g.osc('sine', 7.5, t, end);
  const lfoG = g.gain(0.28);
  lfo.connect(lfoG);
  lfoG.connect(trem.gain);

  // 闪烁泛音：D 大调五声式的清亮钟音，错落进入
  const sparkleNotes = [74, 81, 78, 86, 83]; // D5 A5 F#5 D6 B5
  for (let i = 0; i < sparkleNotes.length; i++) {
    const at = t + i * 0.055;
    const f = midiToFreq(sparkleNotes[i]) * 2; // 高八度，清亮但不过分尖锐
    const g1 = g.gain(EPS);
    const e1 = percEnv(g1.gain, at, Math.max(0.075 * v * (1 - i * 0.1), EPS), 0.03, 0.42 - i * 0.04);
    const o1 = g.osc('sine', f, at, e1);
    o1.connect(g1);
    g1.connect(out);
    // 轻微失谐的伴随泛音（拍频闪烁）
    const g2 = g.gain(EPS);
    const e2 = percEnv(g2.gain, at, Math.max(0.03 * v, EPS), 0.04, 0.3);
    const o2 = g.osc('sine', f * 2.005, at, e2);
    o2.connect(g2);
    g2.connect(out);
  }
  // 低处的柔和托底
  addTone(g, out, 'sine', 587.33, t, 0.04 * v, 0.08, 0.36);
  addTone(g, out, 'sine', 880, t + 0.04, 0.03 * v, 0.06, 0.34);
}

// ===========================================================================
//  节目效果 / 转场 / 评审
// ===========================================================================

/** 转场 whoosh：主掠过层 + 低频推送层 */
function cueWhoosh(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  whoosh(host, dest, t, 0.62, 0.3 * v, {
    rev: 0.14,
    pan: -0.45,
    panTo: 0.45,
    from: 320,
    mid: 2600,
    to: 500,
    kind: 'pink',
  });
  whoosh(host, dest, t + 0.03, 0.58, 0.16 * v, {
    rev: 0.06,
    pan: 0.35,
    panTo: -0.35,
    from: 90,
    mid: 300,
    to: 110,
    kind: 'brown',
  });
}

/** 评审登场：短促 whoosh 引入 → 重击 + 金属轰鸣长余韵 + 第二下深鼓 */
function cueJudgeEnter(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const th = t + 0.07;
  whoosh(host, dest, t, 0.34, 0.22 * v, {
    rev: 0.2,
    pan: -0.2,
    panTo: 0.2,
    from: 260,
    mid: 1500,
    to: 320,
    kind: 'pink',
  });

  const { g, out } = voiceOut(host, dest, 0.32);
  // 低频重击
  addTone(g, out, 'sine', 176, th, 0.46 * v, 0.003, 0.62, 40, 0.35);
  addNoise(g, out, 'pink', th, 0.32 * v, 0.002, 0.09, 'lowpass', 240, 0.8);
  addNoise(g, out, 'white', th, 0.11 * v, 0.004, 0.55, 'highpass', 4200, 0.7);
  // 巨大金属轰鸣：非谐波泛音簇，长衰减
  const base = rand(170, 205);
  const spec: MetalPartial[] = [
    { r: 1, l: 0.32, d: 1.5 },
    { r: 2.01, l: 0.24, d: 1.35 },
    { r: 2.96, l: 0.2, d: 1.15 },
    { r: 4.13, l: 0.14, d: 0.95 },
    { r: 5.42, l: 0.1, d: 0.78 },
    { r: 6.9, l: 0.07, d: 0.62 },
    { r: 8.7, l: 0.045, d: 0.5 },
  ];
  for (const p of spec) {
    addTone(g, out, 'sine', base * p.r * rand(0.994, 1.006), th, 0.3 * v * p.l, 0.004, p.d * rand(0.92, 1.08));
  }
  addTone(g, out, 'sine', 1568 * rand(0.99, 1.01), th, 0.075 * v, 0.003, 0.9);
  // 第二下低鼓，稳住气场
  taiko(host, dest, th + 0.28, 0.3 * v, { pitch: 60, decay: 0.5, skin: 0.8, rev: 0.28 });
  cymbal(host, dest, th + 0.01, 0.1 * v, { rev: 0.25, decay: 1.3 });
}

/** 亮分小重音：每亮一票的短促鼓点 + 钟表 tick */
function cueScoreTick(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const jitter = rand(0.96, 1.04);
  taiko(host, dest, t, 0.28 * v, { pitch: 132 * jitter, decay: 0.13, skin: 0.85, rev: 0.05 });
  tick(host, dest, t, 0.08 * v, { pitch: 1820 * jitter, pan: 0.12, rev: 0.04 });
}

/** 亮分完成：D–A–D 亮铃 + 软鼓 + 高频闪光 */
function cueScoreReveal(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  kick(host, dest, t, 0.26 * v, { pitch: 58, decay: 0.25, rev: 0.12 });
  bell(host, dest, t, 74, 0.14 * v, { decay: 1.3, rev: 0.28, pan: -0.18 });
  bell(host, dest, t + 0.055, 81, 0.11 * v, { decay: 1.2, rev: 0.28, pan: 0.05 });
  bell(host, dest, t + 0.11, 86, 0.09 * v, { decay: 1.1, rev: 0.28, pan: 0.2 });
  taiko(host, dest, t + 0.12, 0.16 * v, { pitch: 160, decay: 0.18, skin: 0.8, rev: 0.12 });
  const { g, out } = voiceOut(host, dest, 0.22);
  addNoise(g, out, 'white', t, 0.06 * v, 0.03, 0.7, 'highpass', 5200, 0.7);
  addTone(g, out, 'sine', 2349.32, t + 0.02, 0.045 * v, 0.01, 0.8);
  addTone(g, out, 'sine', 3520, t + 0.08, 0.03 * v, 0.01, 0.7);
}

/** 滚奏：军鼓由慢到快、由弱到强，约 1.8–2.15 秒，末尾镲片渐强托起 */
function cueDrumroll(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const dur = clamp(1.85 + rand(-0.08, 0.2), 1.7, 2.2);
  let at = t + 0.012;
  let i = 0;
  while (at < t + dur - 0.015) {
    const prog = clamp((at - t) / dur, 0, 1);
    const peak = (0.05 + 0.23 * Math.pow(prog, 1.45)) * v;
    snare(host, dest, at, peak, {
      decay: 0.075 + 0.02 * prog,
      rev: 0.1,
      pan: i % 2 === 0 ? -0.16 : 0.16,
      crisp: 1.15,
      body: 188 + (i % 3) * 5,
    });
    at += (0.08 - 0.033 * prog) * rand(0.93, 1.07) * (i === 0 ? 1.3 : 1);
    i++;
  }
  // 镲片渐强到滚奏终点
  cymbal(host, dest, t + dur, 0.075 * v, { swell: dur * 0.85, decay: 0.7, rev: 0.2 });
}

/** 淘汰：减速的心跳 → 低沉重击 + 空腔金属长鸣 + 下行噪声 */
function cueElimination(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  heartbeat(host, dest, t, 0.3 * v, { pitch: 54, gap: 0.16, rev: 0.1 });
  heartbeat(host, dest, t + 0.62, 0.16 * v, { pitch: 50, gap: 0.18, rev: 0.12 });

  const th = t + 0.02;
  const { g, out } = voiceOut(host, dest, 0.34);
  addTone(g, out, 'sine', 150, th, 0.46 * v, 0.004, 0.85, 36, 0.4);
  addNoise(g, out, 'pink', th, 0.3 * v, 0.003, 0.14, 'lowpass', 220, 0.8);
  addNoise(g, out, 'white', th, 0.09 * v, 0.005, 0.5, 'highpass', 4200, 0.7);

  // 空腔金属长鸣（音高微微下坠）
  const base = rand(92, 112);
  const spec: MetalPartial[] = [
    { r: 1, l: 0.3, d: 2.3 },
    { r: 2.02, l: 0.22, d: 2.0 },
    { r: 3.01, l: 0.17, d: 1.7 },
    { r: 4.53, l: 0.12, d: 1.4 },
    { r: 6.1, l: 0.08, d: 1.1 },
    { r: 7.86, l: 0.05, d: 0.85 },
  ];
  for (const p of spec) {
    addTone(
      g,
      out,
      'sine',
      base * p.r * rand(0.996, 1.004),
      th,
      0.28 * v * p.l,
      0.006,
      p.d * rand(0.92, 1.08),
      base * p.r * 0.985,
      0.7,
    );
  }

  // 下行的噪声，像色彩被抽走
  const sweepAmp = g.gain(EPS);
  const swStart = t + 0.05;
  const swEnd = t + 1.3;
  sweepAmp.gain.setValueAtTime(EPS, swStart);
  sweepAmp.gain.linearRampToValueAtTime(Math.max(0.12 * v, EPS), t + 0.2);
  sweepAmp.gain.exponentialRampToValueAtTime(EPS, swEnd);
  sweepAmp.gain.setValueAtTime(0, swEnd + 0.02);
  const sn = g.noise('pink', swStart, swEnd + 0.05);
  const sf = g.filter('lowpass', 2400, 1.1);
  sf.frequency.setValueAtTime(2400, swStart);
  sf.frequency.exponentialRampToValueAtTime(110, swEnd);
  sn.connect(sf);
  sf.connect(sweepAmp);
  sweepAmp.connect(out);
}

/** 晋级：D4–A4–D5 上行拨奏 + 亮铃 + 短促上扬气流 */
function cueAdvance(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  mallet(host, dest, t, 62, 0.13 * v, { decay: 0.32, bright: 1.2, rev: 0.2, pan: -0.2 });
  mallet(host, dest, t + 0.085, 69, 0.13 * v, { decay: 0.34, bright: 1.2, rev: 0.2 });
  bell(host, dest, t + 0.17, 74, 0.15 * v, { decay: 0.9, rev: 0.26, pan: 0.15 });
  brass(host, dest, t + 0.17, 62, 0.3, 0.07 * v, { rev: 0.22, bright: 0.9, attack: 0.03, release: 0.18 });
  taiko(host, dest, t + 0.17, 0.2 * v, { pitch: 124, decay: 0.2, skin: 0.8, rev: 0.14 });
  whoosh(host, dest, t, 0.42, 0.1 * v, {
    rev: 0.12,
    pan: -0.3,
    panTo: 0.35,
    from: 500,
    mid: 3200,
    to: 1800,
    kind: 'pink',
  });
  const { g, out } = voiceOut(host, dest, 0.18);
  addTone(g, out, 'sine', 1174.66, t + 0.2, 0.04 * v, 0.01, 0.6);
  addTone(g, out, 'sine', 1760, t + 0.24, 0.03 * v, 0.01, 0.5);
}

/** 锣：非谐波正弦泛音簇 + 拍频 + 敲击噪声 + 弥散高频闪烁 */
function cueGong(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.32);
  const f0 = rand(78, 92);
  const ratios = [1, 1.48, 2.02, 2.57, 3.13, 3.82, 4.56, 5.42, 6.41, 7.63, 9.1, 10.9, 12.8];
  const levels = [0.5, 0.36, 0.31, 0.26, 0.22, 0.18, 0.15, 0.12, 0.1, 0.08, 0.062, 0.047, 0.032];
  const factors = [1, 0.95, 0.86, 0.78, 0.68, 0.58, 0.5, 0.42, 0.35, 0.29, 0.24, 0.19, 0.15];
  const baseDecay = rand(2.6, 3.2);
  for (let i = 0; i < ratios.length; i++) {
    const f = f0 * ratios[i];
    if (f > 9000) continue;
    const d = baseDecay * factors[i];
    const lvl = levels[i] * 0.3 * v;
    // 起音时略高再落定，模拟锣面张力释放
    addTone(g, out, 'sine', f * 1.012, t, lvl, 0.006, d, f, Math.min(0.35, d * 0.3));
    if (i >= 1 && i <= 7) {
      const beat = rand(0.7, 2.2);
      addTone(g, out, 'sine', f * 1.012 + beat, t, lvl * 0.42, 0.008, d * 0.9, f + rand(0.3, 1.2), 0.4);
    }
  }
  // 弥散的高频金属闪烁
  const sAmp = g.gain(EPS);
  sAmp.gain.setValueAtTime(EPS, t);
  sAmp.gain.linearRampToValueAtTime(Math.max(0.075 * v, EPS), t + 0.16);
  sAmp.gain.exponentialRampToValueAtTime(EPS, t + 3.0);
  sAmp.gain.setValueAtTime(0, t + 3.02);
  const sn = g.noise('white', t, t + 3.05);
  const hp = g.filter('highpass', 1500, 0.7);
  const bp = g.filter('bandpass', 3400, 0.55);
  sn.connect(hp);
  hp.connect(bp);
  bp.connect(sAmp);
  sAmp.connect(out);
  // 敲击
  addNoise(g, out, 'white', t, 0.3 * v, 0.002, 0.04, 'bandpass', 1700, 0.7);
  addNoise(g, out, 'pink', t, 0.22 * v, 0.002, 0.08, 'lowpass', 260, 0.8);
  addTone(g, out, 'sine', 120, t, 0.18 * v, 0.006, 0.22, 48, 0.16);
}

/** 悬念 stinger：低沉重击 + 小二度/三全音不协和音簇 + 高频神经质颤音 */
function cueSuspenseHit(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.36);
  addTone(g, out, 'sine', 150, t, 0.4 * v, 0.004, 0.7, 37, 0.35);
  addNoise(g, out, 'pink', t, 0.24 * v, 0.003, 0.1, 'lowpass', 230, 0.8);

  const cluster = [
    { f: 146.83, l: 0.16, d: 1.9 }, // D3
    { f: 155.56, l: 0.13, d: 1.8 }, // Eb3（小二度摩擦）
    { f: 220, l: 0.1, d: 1.7 }, // A3
    { f: 233.08, l: 0.08, d: 1.6 }, // Bb3
    { f: 1318.5, l: 0.045, d: 1.3 }, // E6
    { f: 1396.9, l: 0.035, d: 1.2 }, // F6
  ];
  for (const c of cluster) {
    addTone(g, out, 'sine', c.f, t + 0.01, c.l * 0.9 * v, 0.02, c.d);
    addTone(g, out, 'triangle', c.f * rand(1.001, 1.004), t + 0.012, c.l * 0.35 * v, 0.03, c.d * 0.8);
  }

  // 暗色空气涌起
  const aAmp = g.gain(EPS);
  const aEnd = swellEnv(aAmp.gain, t, t + 0.2, 0.07 * v, 1.1);
  const aN = g.noise('pink', t, aEnd);
  const aHp = g.filter('highpass', 900, 0.7);
  const aF = g.filter('bandpass', 1800, 0.8);
  aN.connect(aHp);
  aHp.connect(aF);
  aF.connect(aAmp);
  aAmp.connect(out);

  // 高频颤音，绷紧神经
  const hi = g.gain(EPS);
  const hiEnd = sustainEnv(hi.gain, t + 0.02, 0.03 * v, 0.15, 0.6, 0.8);
  const ho = g.osc('sine', 2489, t + 0.02, hiEnd);
  const hLfo = g.osc('sine', 6.8, t + 0.02, hiEnd);
  const hDepth = g.gain(0.018 * v);
  hLfo.connect(hDepth);
  hDepth.connect(hi.gain);
  ho.connect(hi);
  hi.connect(out);
}

/** 揭晓：重击 + 白镲 + D–A–D 亮钟 + 向上“shing” */
function cueRevealHit(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  kick(host, dest, t, 0.36 * v, { pitch: 55, decay: 0.5, rev: 0.15 });
  timpani(host, dest, t, 38, 0.26 * v, { rev: 0.25, decay: 0.8 });
  const { g, out } = voiceOut(host, dest, 0.3);
  addTone(g, out, 'sine', 130, t, 0.32 * v, 0.004, 0.7, 38, 0.35);
  addNoise(g, out, 'pink', t, 0.26 * v, 0.003, 0.12, 'lowpass', 260, 0.8);
  addNoise(g, out, 'white', t, 0.1 * v, 0.006, 1.25, 'highpass', 3800, 0.7);
  addNoise(g, out, 'white', t, 0.05 * v, 0.006, 0.9, 'bandpass', 7200, 0.9);
  // 向上“shing”
  const shAmp = g.gain(EPS);
  const shEnd = swellEnv(shAmp.gain, t, t + 0.16, 0.08 * v, 0.16);
  const shN = g.noise('white', t, shEnd);
  const shF = g.filter('bandpass', 1400, 1.6);
  shF.frequency.setValueAtTime(1400, t);
  shF.frequency.exponentialRampToValueAtTime(5200, t + 0.16);
  shN.connect(shF);
  shF.connect(shAmp);
  shAmp.connect(out);

  bell(host, dest, t + 0.02, 74, 0.13 * v, { decay: 1.7, rev: 0.3, pan: -0.15 });
  bell(host, dest, t + 0.055, 81, 0.11 * v, { decay: 1.6, rev: 0.3, pan: 0.15 });
  bell(host, dest, t + 0.09, 86, 0.09 * v, { decay: 1.5, rev: 0.3, pan: 0 });
  addTone(g, out, 'sine', 1174.66, t + 0.02, 0.05 * v, 0.005, 1.2);
  addTone(g, out, 'sine', 1760, t + 0.06, 0.035 * v, 0.005, 1.0);
  addTone(g, out, 'sine', 2349.32, t + 0.1, 0.025 * v, 0.005, 0.9);
}

function smooth01(x: number): number {
  const c = clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
}

/** 生成人群起伏的随机包络曲线（0..1），setValueCurveAtTime 用 */
function crowdCurve(points: number, riseEnd: number, fallStart: number): Float32Array {
  const curve = new Float32Array(points);
  let walk = 0.9;
  const p1 = rand(0, Math.PI * 2);
  const p2 = rand(0, Math.PI * 2);
  for (let i = 0; i < points; i++) {
    const u = i / (points - 1);
    const rise = smooth01(u / Math.max(0.01, riseEnd));
    const fall = 1 - smooth01((u - fallStart) / Math.max(0.01, 1 - fallStart));
    walk = clamp(walk + (Math.random() - 0.5) * 0.24, 0.45, 1.25);
    const wob = 0.82 + 0.18 * Math.sin(u * Math.PI * 6 + p1) * Math.sin(u * Math.PI * 2.6 + p2);
    curve[i] = Math.max(0, rise * fall * walk * wob);
  }
  curve[0] = 0;
  curve[points - 1] = 0;
  return curve;
}

/**
 * 人群欢呼合成：多路不同中心频率的带通噪声，各自独立随机起伏曲线 + 随机声像，
 * 再叠加少量“whoo”滑音人声与零星拍手。避免成为一片白噪风暴。
 * @param gain 整体缩放（约 0.3–1.0）
 */
function addCrowd(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  dur: number,
  gain: number,
  opts: { rev?: number; layers?: number; whoops?: number; claps?: number } = {},
): void {
  const v = createVoice(host, dest, opts.rev ?? 0.2);
  const g = v.g;
  const out = v.out;
  const layers = opts.layers ?? 7;
  const whoops = opts.whoops ?? 4;
  const claps = opts.claps ?? 12;
  const centers = [420, 610, 860, 1150, 1550, 2050, 2750, 3400];

  // 1) 人群底色：带通噪声层 + 随机曲线
  for (let i = 0; i < layers; i++) {
    const f = centers[i % centers.length] * rand(0.9, 1.1);
    const pn = g.panner(rand(-0.78, 0.78));
    pn.connect(out);
    const lvl = g.gain(0);
    const curve = crowdCurve(72, rand(0.06, 0.14), rand(0.62, 0.78));
    const peak = gain * rand(0.7, 1.05);
    for (let k = 0; k < curve.length; k++) curve[k] *= peak;
    lvl.gain.setValueCurveAtTime(curve, t, dur);
    const src = g.noise(i % 2 === 0 ? 'pink' : 'white', t, t + dur + 0.02);
    const flt = g.filter('bandpass', f, rand(0.85, 1.6));
    src.connect(flt);
    flt.connect(lvl);
    lvl.connect(pn);
  }

  // 2) “whoo” 滑音人声
  for (let i = 0; i < whoops; i++) {
    const at = t + rand(0.07, dur * 0.5);
    const len = rand(0.32, 0.68);
    const peak = gain * rand(0.085, 0.155);
    const baseF = rand(430, 760);
    const pn = g.panner(rand(-0.65, 0.65));
    pn.connect(out);
    const amp = g.gain(EPS);
    const end = sustainEnv(amp.gain, at, peak, 0.09, len, 0.2);
    const o = g.osc('sine', baseF, at, end);
    o.frequency.exponentialRampToValueAtTime(baseF * rand(1.3, 1.65), at + len * 0.55);
    o.frequency.exponentialRampToValueAtTime(baseF * rand(1.05, 1.25), at + len + 0.12);
    // 颤音
    const vib = g.osc('sine', rand(5.2, 7.4), at, end);
    const vibG = g.gain(baseF * 0.018);
    vib.connect(vibG);
    vibG.connect(o.frequency);
    o.connect(amp);
    // 少量二次谐波
    const o2 = g.osc('triangle', baseF * 2, at, end);
    const o2g = g.gain(0.16);
    o2.connect(o2g);
    o2g.connect(amp);
    amp.connect(pn);
  }

  // 3) 零星拍手
  for (let i = 0; i < claps; i++) {
    const at = t + rand(0.1, dur * 0.72);
    addNoise(g, out, 'pink', at, gain * rand(0.07, 0.16), 0.0015, rand(0.02, 0.045), 'bandpass', rand(1400, 2400), 1.15);
  }

  // 4) 中频人声“啊/哦”的共鸣质感（很轻的三角波簇）
  const body = g.gain(0);
  const bodyCurve = crowdCurve(48, 0.12, 0.66);
  for (let k = 0; k < bodyCurve.length; k++) bodyCurve[k] *= gain * 0.5;
  body.gain.setValueCurveAtTime(bodyCurve, t, dur);
  for (const m of [233.08, 293.66, 349.23, 440]) {
    const o = g.osc('triangle', m * rand(0.985, 1.015), t, t + dur + 0.03);
    const lv = g.gain(0.045);
    const bp = g.filter('bandpass', m * 3.1, 2.2);
    o.connect(bp);
    bp.connect(lv);
    lv.connect(body);
  }
  body.connect(out);
}

/** 人群欢呼（约 2.3–2.8 秒） */
function cueCrowdCheer(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const dur = rand(2.3, 2.8);
  addCrowd(host, dest, t, dur, 0.95 * v, { rev: 0.22, layers: 7, whoops: 4, claps: 12 });
}

/** 彩带礼花：爆点 + 细小闪片 + 纸屑扑动 */
function cueConfetti(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const { g, out } = voiceOut(host, dest, 0.18);
  // 礼花爆点
  addNoise(g, out, 'white', t, 0.34 * v, 0.002, 0.075, 'bandpass', 1400, 0.7);
  addNoise(g, out, 'pink', t, 0.22 * v, 0.002, 0.11, 'lowpass', 300, 0.8);
  addTone(g, out, 'sine', 190, t, 0.26 * v, 0.003, 0.12, 70, 0.1);
  addNoise(g, out, 'white', t + 0.035, 0.14 * v, 0.001, 0.04, 'bandpass', 2300, 0.9);

  // 细小闪片：高频短音随机散落
  const pings = 26;
  for (let i = 0; i < pings; i++) {
    const at = t + rand(0.04, 0.85);
    const u = (at - t) / 0.85;
    const f = rand(2600, 7200) * (1 - 0.22 * u);
    addTone(g, out, 'sine', f, at, rand(0.012, 0.042) * v, 0.0012, rand(0.02, 0.06), f * rand(0.9, 1.25), 0.03);
  }

  // 高频闪光噪声（14Hz 颤动）
  const shAmp = g.gain(EPS);
  const shEnd = swellEnv(shAmp.gain, t + 0.02, t + 0.12, 0.085 * v, 0.7);
  const shN = g.noise('white', t + 0.02, shEnd);
  const shF = g.filter('highpass', 5200, 0.7);
  const trem = g.gain(0.65);
  shN.connect(shF);
  shF.connect(trem);
  trem.connect(shAmp);
  shAmp.connect(out);
  const fl = g.osc('sine', 14, t + 0.02, shEnd);
  const fd = g.gain(0.3);
  fl.connect(fd);
  fd.connect(trem.gain);

  // 纸屑飘落的扑动声
  const pAmp = g.gain(EPS);
  const pEnd = swellEnv(pAmp.gain, t + 0.03, t + 0.2, 0.05 * v, 0.65);
  const pN = g.noise('pink', t + 0.03, pEnd);
  const pF = g.filter('bandpass', 1500, 0.6);
  pN.connect(pF);
  pF.connect(pAmp);
  pAmp.connect(out);
}

// ===========================================================================
//  测试音效（可带 grade / testId）
// ===========================================================================

type TestGradeLite = 'perfect' | 'good' | 'ok' | 'fail';
type TestFlavor = 'kill' | 'strength' | 'sharpness';

/** 斩杀测试：挥砍 whoosh + 干净脆响；按 grade 给不同收尾（perfect 带观众惊呼） */
function cueTestKill(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  v: number,
  grade: TestGradeLite,
  flavor: TestFlavor,
): void {
  const tune = flavor === 'strength' ? 0.88 : flavor === 'sharpness' ? 1.12 : 1;
  // 挥砍
  whoosh(host, dest, t, 0.34, (grade === 'fail' ? 0.2 : 0.27) * v, {
    rev: 0.08,
    pan: -0.35,
    panTo: 0.4,
    from: 550,
    mid: 3600 * tune,
    to: 800,
    kind: 'pink',
  });
  // 高频 shing
  {
    const { g, out } = voiceOut(host, dest, 0.12);
    const shAmp = g.gain(EPS);
    const shEnd = swellEnv(shAmp.gain, t + 0.08, t + 0.17, 0.075 * v * (grade === 'fail' ? 0.5 : 1), 0.12);
    const sn = g.noise('white', t + 0.08, shEnd);
    const bp = g.filter('bandpass', 3200, 2.0);
    bp.frequency.setValueAtTime(2600 * tune, t + 0.08);
    bp.frequency.exponentialRampToValueAtTime(5200 * tune, t + 0.2);
    sn.connect(bp);
    bp.connect(shAmp);
    shAmp.connect(out);
    addTone(g, out, 'sine', 4200 * tune, t + 0.14, 0.03 * v, 0.006, 0.12, 5200 * tune, 0.08);
  }

  const tc = t + 0.2;
  if (grade === 'fail') {
    const { g, out } = voiceOut(host, dest, 0.08);
    addTone(g, out, 'sine', 130 * tune, tc, 0.32 * v, 0.004, 0.14, 55, 0.12);
    addNoise(g, out, 'pink', tc, 0.3 * v, 0.002, 0.1, 'lowpass', 420, 0.8);
    addNoise(g, out, 'white', tc, 0.12 * v, 0.001, 0.03, 'bandpass', 900, 1.2);
    addTone(g, out, 'sine', 310 * tune, tc + 0.03, 0.1 * v, 0.004, 0.16, 260 * tune, 0.12);
    addTone(g, out, 'triangle', 190 * tune, tc + 0.05, 0.07 * v, 0.005, 0.1);
    return;
  }

  const clean = grade === 'perfect' ? 1 : grade === 'good' ? 0.85 : 0.58;
  const { g, out } = voiceOut(host, dest, grade === 'perfect' ? 0.2 : 0.1);
  // 干净利落的断裂/切开声
  addNoise(g, out, 'white', tc, 0.4 * v * clean, 0.001, 0.045, 'highpass', 1800, 0.7);
  addNoise(g, out, 'white', tc, 0.24 * v * clean, 0.001, 0.022, 'bandpass', 3600 * tune, 1.2);
  addTone(g, out, 'sine', 1350 * tune, tc, 0.22 * v * clean, 0.0015, 0.075, 900 * tune, 0.06);
  addTone(g, out, 'triangle', 640 * tune, tc, 0.12 * v * clean, 0.002, 0.05, 480 * tune, 0.05);

  if (grade === 'ok') {
    addNoise(g, out, 'pink', tc + 0.025, 0.12 * v, 0.004, 0.07, 'lowpass', 700, 0.8);
    addTone(g, out, 'sine', 240 * tune, tc + 0.025, 0.12 * v, 0.004, 0.08, 170 * tune, 0.06);
  } else {
    addTone(g, out, 'sine', 2637 * tune, tc + 0.01, (grade === 'perfect' ? 0.1 : 0.06) * v, 0.003, 0.5, 2600 * tune, 0.1);
    addTone(g, out, 'sine', 3520 * tune, tc + 0.02, (grade === 'perfect' ? 0.05 : 0.025) * v, 0.003, 0.35);
  }

  if (grade === 'perfect') {
    // 观众惊呼/喝彩
    addCrowd(host, dest, tc + 0.1, rand(0.85, 1.05), 0.42 * v, { rev: 0.2, layers: 4, whoops: 2, claps: 4 });
    bell(host, dest, tc + 0.05, 86, 0.07 * v, { decay: 0.8, rev: 0.25 });
  } else if (grade === 'good') {
    addCrowd(host, dest, tc + 0.12, 0.55, 0.14 * v, { rev: 0.15, layers: 2, whoops: 0, claps: 0 });
  }
}

/** 力量测试：重击金属/木头闷响 + 吱呀 + 不同 grade 的断裂/落地收尾 */
function cueTestStrength(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  v: number,
  grade: TestGradeLite,
  flavor: TestFlavor,
): void {
  const tune = flavor === 'kill' ? 1.08 : flavor === 'sharpness' ? 1.12 : 1;
  const th = t + 0.03;
  const { g, out } = voiceOut(host, dest, 0.28);

  // 重击低频
  addTone(g, out, 'sine', 165, th, 0.44 * v, 0.003, 0.45, 42, 0.3);
  addNoise(g, out, 'pink', th, 0.32 * v, 0.002, 0.12, 'lowpass', 260, 0.8);
  addNoise(g, out, 'white', th, 0.22 * v, 0.001, 0.03, 'bandpass', 2800, 0.9);

  // 金属主体
  const base = rand(170, 215) * tune;
  const spec: MetalPartial[] = [
    { r: 1, l: 0.3, d: 0.95 },
    { r: 2.02, l: 0.2, d: 0.82 },
    { r: 2.98, l: 0.16, d: 0.68 },
    { r: 4.1, l: 0.11, d: 0.55 },
    { r: 5.5, l: 0.075, d: 0.44 },
    { r: 6.85, l: 0.05, d: 0.34 },
  ];
  const clang = grade === 'perfect' ? 1 : grade === 'good' ? 0.8 : grade === 'ok' ? 0.55 : 0.4;
  for (const p of spec) {
    addTone(g, out, 'sine', base * p.r * rand(0.995, 1.005), th, 0.3 * v * p.l * clang, 0.002, p.d * rand(0.92, 1.08));
    if (p.r >= 2) {
      addTone(g, out, 'triangle', base * p.r * 1.004, th, 0.3 * v * p.l * clang * 0.25, 0.002, p.d * 0.5);
    }
  }

  if (grade === 'perfect') {
    // 钢音长鸣
    addTone(g, out, 'sine', base * 6.3, th + 0.01, 0.08 * v, 0.003, 0.9, base * 6.25, 0.1);
    addTone(g, out, 'sine', base * 8.9, th + 0.01, 0.045 * v, 0.003, 0.7);
    addNoise(g, out, 'white', th, 0.07 * v, 0.01, 0.6, 'highpass', 5000, 0.7);
    bell(host, dest, th + 0.05, 86, 0.05 * v, { decay: 0.9, rev: 0.25 });
  }

  // 木柄/木架吱呀
  {
    const creakV = voiceOut(host, dest, 0.1);
    const cd = grade === 'perfect' ? 0.16 : grade === 'good' ? 0.26 : grade === 'ok' ? 0.4 : 0.5;
    addCreak(creakV.g, creakV.out, th + 0.1, cd, (grade === 'fail' ? 0.16 : 0.12) * v, 170 * tune);
  }

  if (grade === 'fail') {
    const { g: g2, out: out2 } = voiceOut(host, dest, 0.14);
    const tc = th + 0.16;
    // 断裂脆响
    addNoise(g2, out2, 'white', tc, 0.34 * v, 0.001, 0.035, 'highpass', 1600, 0.7);
    addNoise(g2, out2, 'white', tc + 0.01, 0.22 * v, 0.001, 0.05, 'bandpass', 3100, 1.0);
    addTone(g2, out2, 'triangle', 240 * tune, tc, 0.16 * v, 0.002, 0.07, 110, 0.06);
    // 碎屑/木片
    for (let i = 0; i < 5; i++) {
      const at = tc + 0.07 + i * rand(0.04, 0.08);
      addNoise(g2, out2, 'pink', at, rand(0.05, 0.11) * v, 0.002, rand(0.02, 0.05), 'bandpass', rand(700, 1800), 1.4);
    }
    // 金属块落地
    addTone(g2, out2, 'sine', 190 * tune, tc + 0.28, 0.14 * v, 0.003, 0.25, 130 * tune, 0.2);
    addTone(g2, out2, 'triangle', 285 * tune, tc + 0.4, 0.08 * v, 0.003, 0.16);
    // 泄气下行
    addTone(g2, out2, 'sine', 220, tc + 0.1, 0.1 * v, 0.05, 0.6, 110, 0.6);
  } else if (grade === 'ok') {
    addTone(g, out, 'sine', 190, th + 0.22, 0.12 * v, 0.02, 0.18, 130, 0.16);
  }
}

/** 锋利测试：切割皮革/沙袋/绳索的质感；perfect 顺滑、fail 卡顿 */
function cueTestSharpness(
  host: SynthHost,
  dest: AudioNode,
  t: number,
  v: number,
  grade: TestGradeLite,
  flavor: TestFlavor,
): void {
  const tune = flavor === 'kill' ? 0.92 : flavor === 'strength' ? 0.88 : 1;
  // 挥动 swish
  whoosh(host, dest, t, 0.3, 0.2 * v, {
    rev: 0.08,
    pan: 0.3,
    panTo: -0.3,
    from: 700 * tune,
    mid: 3800 * tune,
    to: 1000,
    kind: 'pink',
  });
  const tc = t + 0.14;

  if (grade === 'fail') {
    // 卡顿的三下摩擦 + 闷响
    const { g, out } = voiceOut(host, dest, 0.08);
    for (let i = 0; i < 3; i++) {
      const at = tc + i * 0.085;
      const amp = g.gain(EPS);
      const end = percEnv(amp.gain, at, Math.max((0.13 - i * 0.02) * v, EPS), 0.012, 0.045);
      const n = g.noise('pink', at, end);
      const bp = g.filter('bandpass', Math.max(100, (1500 - i * 250) * tune), 1.7);
      n.connect(bp);
      bp.connect(amp);
      amp.connect(out);
      addNoise(g, out, 'white', at, 0.035 * v, 0.002, 0.02, 'bandpass', 4800, 1.6);
    }
    addTone(g, out, 'sine', 120 * tune, tc + 0.28, 0.26 * v, 0.006, 0.14, 58, 0.12);
    addNoise(g, out, 'pink', tc + 0.28, 0.2 * v, 0.004, 0.09, 'lowpass', 420, 0.8);
    addTone(g, out, 'sine', 300, tc + 0.34, 0.08 * v, 0.01, 0.2, 190, 0.2);
    return;
  }

  const q = grade === 'perfect' ? 1 : grade === 'good' ? 0.82 : 0.58;
  const { g, out } = voiceOut(host, dest, 0.12);
  // 主切割声：从中频扫到高频再落下
  const aAmp = g.gain(EPS);
  const aEnd = swellEnv(aAmp.gain, tc, tc + 0.09, 0.2 * v * q, 0.26);
  const n = g.noise('pink', tc, aEnd);
  const bp = g.filter('bandpass', 1800 * tune, 1.0);
  bp.frequency.setValueAtTime(1600 * tune, tc);
  bp.frequency.exponentialRampToValueAtTime(4300 * tune, tc + 0.11);
  bp.frequency.exponentialRampToValueAtTime(1900 * tune, tc + 0.34);
  n.connect(bp);
  bp.connect(aAmp);
  aAmp.connect(out);
  // 高频“嘶”的净切感
  const hAmp = g.gain(EPS);
  const hEnd = swellEnv(hAmp.gain, tc + 0.015, tc + 0.1, 0.075 * v * q, 0.2);
  const hn = g.noise('white', tc + 0.015, hEnd);
  const hb = g.filter('bandpass', 5200 * tune, 1.8);
  hb.frequency.setValueAtTime(5000 * tune, tc + 0.015);
  hb.frequency.exponentialRampToValueAtTime(7200 * tune, tc + 0.14);
  hn.connect(hb);
  hb.connect(hAmp);
  hAmp.connect(out);

  if (grade === 'ok') {
    addNoise(g, out, 'pink', tc + 0.12, 0.07 * v, 0.02, 0.06, 'bandpass', 900, 1.4);
    addTone(g, out, 'sine', 180, tc + 0.12, 0.06 * v, 0.01, 0.08, 140, 0.06);
  }
  // 穿过目标的落点闷响
  addTone(g, out, 'sine', 155 * tune, tc + 0.11, (grade === 'perfect' ? 0.11 : 0.13) * v, 0.004, 0.09, 80, 0.08);
  addNoise(g, out, 'pink', tc + 0.11, 0.1 * v, 0.004, 0.08, 'lowpass', 500, 0.8);
  if (grade === 'perfect') {
    addTone(g, out, 'sine', 2637 * tune, tc + 0.15, 0.06 * v, 0.003, 0.4, 2600 * tune, 0.08);
    addTone(g, out, 'sine', 3520 * tune, tc + 0.17, 0.03 * v, 0.003, 0.3);
    addNoise(g, out, 'white', tc + 0.16, 0.03 * v, 0.01, 0.35, 'highpass', 6000, 0.7);
  } else if (grade === 'good') {
    addTone(g, out, 'sine', 2093 * tune, tc + 0.15, 0.025 * v, 0.003, 0.22);
  }
}

/** 测试成功提示：按 testId 改变音色（kill 明亮上扬铃 / strength 温暖低铃 / sharpness 清亮嘶声） */
function cueTestSuccess(host: SynthHost, dest: AudioNode, t: number, v: number, testId: TestFlavor): void {
  const { g, out } = voiceOut(host, dest, 0.2);
  if (testId === 'strength') {
    bell(host, dest, t, 62, 0.14 * v, { decay: 0.9, rev: 0.25, pan: -0.12 });
    bell(host, dest, t + 0.08, 69, 0.11 * v, { decay: 0.9, rev: 0.25, pan: 0.1 });
    addTone(g, out, 'sine', 110, t, 0.18 * v, 0.004, 0.16, 55, 0.12);
    addNoise(g, out, 'pink', t, 0.1 * v, 0.003, 0.05, 'bandpass', 800, 0.9);
  } else if (testId === 'sharpness') {
    const sAmp = g.gain(EPS);
    const sEnd = swellEnv(sAmp.gain, t, t + 0.07, 0.11 * v, 0.14);
    const sn = g.noise('white', t, sEnd);
    const sb = g.filter('bandpass', 3600, 2.0);
    sb.frequency.setValueAtTime(3200, t);
    sb.frequency.exponentialRampToValueAtTime(6800, t + 0.09);
    sn.connect(sb);
    sb.connect(sAmp);
    sAmp.connect(out);
    bell(host, dest, t + 0.05, 81, 0.11 * v, { decay: 0.7, rev: 0.22, pan: 0.12 });
    bell(host, dest, t + 0.11, 86, 0.085 * v, { decay: 0.7, rev: 0.22, pan: -0.1 });
    addTone(g, out, 'sine', 3200, t + 0.02, 0.035 * v, 0.004, 0.1, 5200, 0.07);
  } else {
    bell(host, dest, t, 74, 0.14 * v, { decay: 0.95, rev: 0.25, pan: -0.12 });
    bell(host, dest, t + 0.065, 81, 0.115 * v, { decay: 0.9, rev: 0.25 });
    bell(host, dest, t + 0.13, 86, 0.1 * v, { decay: 0.85, rev: 0.25, pan: 0.12 });
    addTone(g, out, 'sine', 2349.32, t + 0.13, 0.045 * v, 0.003, 0.5);
    addTone(g, out, 'sine', 1174.66, t, 0.05 * v, 0.004, 0.3);
  }
}

/** 测试失败提示：按 testId 改变音高的下行两音 + 低闷响，柔和但不含糊 */
function cueTestFail(host: SynthHost, dest: AudioNode, t: number, v: number, testId: TestFlavor): void {
  let f1 = 220; // A3
  let f2 = 174.61; // F3
  if (testId === 'strength') {
    f1 = 174.61; // F3
    f2 = 130.81; // C3
  } else if (testId === 'sharpness') {
    f1 = 349.23; // F4
    f2 = 261.63; // C4
  }
  const { g, out } = voiceOut(host, dest, 0.12);
  const tone = (at: number, f: number, peak: number): void => {
    const amp = g.gain(EPS);
    const end = sustainEnv(amp.gain, at, Math.max(peak * v, EPS), 0.008, 0.12, 0.14);
    const o = g.osc('sawtooth', f, at, end);
    o.frequency.exponentialRampToValueAtTime(f * 0.97, at + 0.24);
    const lp = g.filter('lowpass', 900, 1.1);
    o.connect(lp);
    lp.connect(amp);
    const tri = g.osc('triangle', f * 0.5, at, end);
    const tg = g.gain(0.5);
    tri.connect(tg);
    tg.connect(amp);
    amp.connect(out);
  };
  tone(t, f1, 0.2);
  tone(t + 0.14, f2, 0.17);
  addTone(g, out, 'sine', 130, t, 0.16 * v, 0.006, 0.14, 60, 0.12);
  addNoise(g, out, 'pink', t, 0.08 * v, 0.006, 0.1, 'lowpass', 420, 0.8);
}

// ===========================================================================
//  终局 stinger
// ===========================================================================

/** 冠军号角（约 3.9–4.0 秒）：A-A-A 三连 → D 大调 → G → A → D 大调辉煌收束，大鼓/定音鼓/镲片齐鸣 */
function cueFanfare(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  const A4 = 69;
  const D5 = 74;
  // 三连上行引出
  for (let i = 0; i < 3; i++) {
    const at = t + 0.21 * i;
    brass(host, dest, at, A4, 0.11, 0.15 * v, {
      rev: 0.24,
      bright: 1.05,
      attack: 0.025,
      release: 0.1,
      pan: i === 0 ? -0.1 : i === 1 ? 0.1 : 0,
    });
    snare(host, dest, at, (0.13 + i * 0.012) * v, { rev: 0.16, decay: 0.11 });
  }

  // 第一声 D 大调
  const c1 = t + 0.63;
  for (const m of [62, 66, 69, 74]) {
    brass(host, dest, c1, m, 0.56, 0.098 * v, {
      rev: 0.26,
      bright: 0.95,
      attack: 0.035,
      release: 0.2,
      pan: (m - 68) * 0.025,
    });
  }
  brass(host, dest, c1, D5, 0.58, 0.12 * v, { rev: 0.28, bright: 1.12, attack: 0.03, release: 0.22 });
  brass(host, dest, c1, 50, 0.6, 0.075 * v, { rev: 0.15, bright: 0.7, attack: 0.04, release: 0.24 });
  timpani(host, dest, c1, 38, 0.26 * v, { rev: 0.24, decay: 0.9 });
  cymbal(host, dest, c1, 0.1 * v, { rev: 0.28, decay: 1.1 });
  kick(host, dest, c1, 0.16 * v, { rev: 0.1 });
  snare(host, dest, c1, 0.16 * v, { rev: 0.16, decay: 0.13 });

  // G 大调
  const c2 = t + 1.36;
  for (const m of [55, 59, 62, 67]) {
    brass(host, dest, c2, m, 0.33, 0.09 * v, {
      rev: 0.25,
      bright: 0.95,
      attack: 0.03,
      release: 0.14,
      pan: (m - 61) * 0.03,
    });
  }
  brass(host, dest, c2, D5, 0.34, 0.115 * v, { rev: 0.27, bright: 1.1, attack: 0.03, release: 0.14 });
  snare(host, dest, c2, 0.13 * v, { rev: 0.15, decay: 0.1 });

  // A 大调
  const c3 = t + 1.76;
  for (const m of [57, 61, 64, 69]) {
    brass(host, dest, c3, m, 0.33, 0.092 * v, {
      rev: 0.25,
      bright: 0.98,
      attack: 0.03,
      release: 0.14,
      pan: (m - 63) * 0.03,
    });
  }
  brass(host, dest, c3, 76, 0.34, 0.12 * v, { rev: 0.27, bright: 1.12, attack: 0.03, release: 0.14 });
  snare(host, dest, c3, 0.14 * v, { rev: 0.15, decay: 0.1 });

  // 定音鼓滚奏推向终章
  for (let i = 0; i < 6; i++) {
    const at = t + 1.86 + i * (0.27 / 6);
    const pr = i / 5;
    timpani(host, dest, at, 38, (0.07 + 0.15 * pr) * v, { rev: 0.2, decay: 0.28 });
  }

  // 终章 D 大调
  const c4 = t + 2.16;
  for (const m of [50, 57, 62, 66, 69, 74]) {
    brass(host, dest, c4, m, 1.36, (m < 60 ? 0.085 : 0.088) * v, {
      rev: 0.3,
      bright: 0.98,
      attack: 0.035,
      release: 0.42,
      pan: (m - 64) * 0.02,
    });
  }
  brass(host, dest, c4, 78, 1.32, 0.125 * v, { rev: 0.32, bright: 1.15, attack: 0.032, release: 0.4 });
  brass(host, dest, c4, 81, 1.25, 0.075 * v, { rev: 0.32, bright: 1.1, attack: 0.05, release: 0.45, pan: 0.15 });
  timpani(host, dest, c4, 38, 0.34 * v, { rev: 0.26, decay: 1.15 });
  kick(host, dest, c4, 0.24 * v, { rev: 0.1, decay: 0.45 });
  cymbal(host, dest, c4, 0.165 * v, { rev: 0.3, decay: 2.0 });
  snare(host, dest, c4, 0.17 * v, { rev: 0.2, decay: 0.15 });
  bell(host, dest, c4 + 0.02, 86, 0.06 * v, { rev: 0.3, decay: 1.8 });

  // 终章低频轰鸣
  const { g, out } = voiceOut(host, dest, 0.15);
  addTone(g, out, 'sine', 130, c4, 0.3 * v, 0.004, 0.7, 42, 0.35);
  addNoise(g, out, 'pink', c4, 0.18 * v, 0.003, 0.12, 'lowpass', 240, 0.8);
}

/** 失落下行小调：A4–F4–E4–D4 圆号式下行 + 低鼓 + Dm 暗色铺底 */
function cueDefeatSting(host: SynthHost, dest: AudioNode, t: number, v: number): void {
  timpani(host, dest, t, 38, 0.24 * v, { rev: 0.3, decay: 1.2 });
  const { g, out } = voiceOut(host, dest, 0.28);
  addTone(g, out, 'sine', 140, t, 0.26 * v, 0.01, 0.7, 48, 0.4);
  addNoise(g, out, 'pink', t, 0.16 * v, 0.01, 0.2, 'lowpass', 240, 0.8);

  // A4 F4 E4 D4
  const line: Array<[number, number, number]> = [
    [0.03, 69, 0.36],
    [0.4, 65, 0.34],
    [0.76, 64, 0.34],
    [1.12, 62, 0.68],
  ];
  for (const [dt, m, dur] of line) {
    brass(host, dest, t + dt, m, dur, 0.105 * v, {
      rev: 0.3,
      bright: 0.58,
      attack: 0.07,
      release: 0.22,
      vibrato: true,
      pan: (m - 65) * 0.02,
    });
  }
  brass(host, dest, t + 1.12, 57, 0.68, 0.06 * v, { rev: 0.28, bright: 0.5, attack: 0.1, release: 0.25 });

  pad(host, dest, t + 1.12, [50, 53, 57, 62], 0.72, 0.13 * v, {
    tone: 'dark',
    attack: 0.35,
    release: 1.0,
    rev: 0.28,
  });
  bell(host, dest, t + 1.16, 74, 0.06 * v, { decay: 2.2, rev: 0.34, pan: 0.15 });
  bell(host, dest, t + 1.22, 65, 0.045 * v, { decay: 2.0, rev: 0.34, pan: -0.15 });
  pluck(host, dest, t + 1.7, 50, 0.07 * v, { type: 'harp', decay: 1.4, rev: 0.3 });
}

// ===========================================================================
//  SfxPlayer：cue 分发 + 声部登记（供引擎销毁时统一取消）
// ===========================================================================

export class SfxPlayer implements SynthHost {
  readonly ctx: AudioContext;
  readonly bank: import('./synth').BufferBank;
  readonly reverb: AudioNode;
  private readonly dest: AudioNode;
  private readonly active = new Set<VoiceGraph>();

  constructor(ctx: AudioContext, bank: import('./synth').BufferBank, dest: AudioNode, reverb: AudioNode) {
    this.ctx = ctx;
    this.bank = bank;
    this.dest = dest;
    this.reverb = reverb;
  }

  trackVoice(g: VoiceGraph): void {
    this.active.add(g);
  }

  untrackVoice(g: VoiceGraph): void {
    this.active.delete(g);
  }

  /** 立即取消所有仍在发声的音效声部（引擎 dispose 时调用） */
  dispose(): void {
    for (const g of [...this.active]) g.cancel();
    this.active.clear();
  }

  play(cue: AudioCue, options: PlayOptions = {}): void {
    const opts = options ?? {};
    const rawVol = opts.volume;
    const vol = rawVol === undefined || !Number.isFinite(rawVol) ? 1 : clamp(rawVol, 0, 1);
    if (vol <= 0.0005) return;
    const rawDelay = opts.delay;
    const delay = typeof rawDelay === 'number' && Number.isFinite(rawDelay) ? clamp(rawDelay, 0, 30) : 0;
    // 预留 8ms 调度余量，避免“立刻播放”时 start 时间已过
    const t = this.ctx.currentTime + 0.008 + delay;
    const dest = this.dest;
    const host = this;

    switch (cue) {
      // ---- UI ----
      case 'click':
        cueClick(host, dest, t, vol);
        break;
      case 'hover':
        cueHover(host, dest, t, vol);
        break;
      case 'confirm':
        cueConfirm(host, dest, t, vol);
        break;
      case 'back':
        cueBack(host, dest, t, vol);
        break;
      case 'select':
        cueSelect(host, dest, t, vol);
        break;
      case 'deny':
        cueDeny(host, dest, t, vol);
        break;
      case 'timerTick':
        cueTimerTick(host, dest, t, vol);
        break;
      case 'timerUrgent':
        cueTimerUrgent(host, dest, t, vol);
        break;
      case 'timeUp':
        cueTimeUp(host, dest, t, vol);
        break;

      // ---- 锻造 ----
      case 'hammerPerfect':
        cueHammer(host, dest, t, vol, opts.quality ?? 'perfect');
        break;
      case 'hammerGood':
        cueHammer(host, dest, t, vol, opts.quality ?? 'good');
        break;
      case 'hammerMiss':
        cueHammer(host, dest, t, vol, opts.quality ?? 'miss');
        break;
      case 'quenchOil':
        cueQuench(host, dest, t, vol, opts.medium ?? 'oil');
        break;
      case 'quenchWater':
        cueQuench(host, dest, t, vol, opts.medium ?? 'water');
        break;
      case 'quenchBrine':
        cueQuench(host, dest, t, vol, opts.medium ?? 'brine');
        break;
      case 'quenchPolymer':
        cueQuench(host, dest, t, vol, opts.medium ?? 'polymer');
        break;
      case 'grindPass':
        cueGrind(host, dest, t, vol, opts.quality ?? 'good');
        break;
      case 'assemblyTap':
        cueAssemblyTap(host, dest, t, vol);
        break;
      case 'polish':
        cuePolish(host, dest, t, vol);
        break;
      case 'fireWhoosh':
        cueFireWhoosh(host, dest, t, vol);
        break;
      case 'steam':
        cueSteam(host, dest, t, vol);
        break;

      // ---- 节目效果 ----
      case 'whoosh':
        cueWhoosh(host, dest, t, vol);
        break;
      case 'judgeEnter':
        cueJudgeEnter(host, dest, t, vol);
        break;
      case 'scoreTick':
        cueScoreTick(host, dest, t, vol);
        break;
      case 'scoreReveal':
        cueScoreReveal(host, dest, t, vol);
        break;
      case 'drumroll':
        cueDrumroll(host, dest, t, vol);
        break;
      case 'elimination':
        cueElimination(host, dest, t, vol);
        break;
      case 'advance':
        cueAdvance(host, dest, t, vol);
        break;
      case 'gong':
        cueGong(host, dest, t, vol);
        break;
      case 'suspenseHit':
        cueSuspenseHit(host, dest, t, vol);
        break;
      case 'revealHit':
        cueRevealHit(host, dest, t, vol);
        break;
      case 'crowdCheer':
        cueCrowdCheer(host, dest, t, vol);
        break;
      case 'confetti':
        cueConfetti(host, dest, t, vol);
        break;

      // ---- 测试 ----
      case 'testKill':
        cueTestKill(host, dest, t, vol, opts.grade ?? 'good', opts.testId ?? 'kill');
        break;
      case 'testStrength':
        cueTestStrength(host, dest, t, vol, opts.grade ?? 'good', opts.testId ?? 'strength');
        break;
      case 'testSharpness':
        cueTestSharpness(host, dest, t, vol, opts.grade ?? 'good', opts.testId ?? 'sharpness');
        break;
      case 'testSuccess':
        cueTestSuccess(host, dest, t, vol, opts.testId ?? 'kill');
        break;
      case 'testFail':
        cueTestFail(host, dest, t, vol, opts.testId ?? 'kill');
        break;

      // ---- 终局 ----
      case 'fanfare':
        cueFanfare(host, dest, t, vol);
        break;
      case 'defeatSting':
        cueDefeatSting(host, dest, t, vol);
        break;

      default:
        break;
    }
  }
}
