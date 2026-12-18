// ============================================================================
//  底层合成工具：随机/音高工具、噪声与混响脉冲响应缓存、包络、声部图
//  —— 所有一次性的振荡器/噪声源都挂在 VoiceGraph 上，声部自然结束后
//     自动 stop/disconnect，避免节点泄漏。
// ============================================================================

import type { AudioScene } from './types';

export const EPS = 0.0001;

// ---------------------------------------------------------------------------
//  数学 / 随机 / 音高
// ---------------------------------------------------------------------------

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** 含两端的随机整数 */
export function randInt(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function chance(p: number): boolean {
  return Math.random() < p;
}

/** 均值为 mean 的指数分布随机数（用于泊松过程的间隔） */
export function randExp(mean: number): number {
  return -Math.log(1 - Math.random()) * mean;
}

/** MIDI 音高 → 频率（A4 = 69 = 440Hz） */
export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** 场景强度表（背景炉火） */
export const FIRE_LEVEL: Record<AudioScene, number> = {
  silent: 0,
  title: 0.18,
  cast: 0.16,
  forge: 0.85,
  round2: 0.7,
  reveal: 0.14,
  finalForge: 0.95,
  tests: 0.07,
  judging: 0,
  finale: 0.12,
  champion: 0.06,
  defeat: 0.07,
};

// ---------------------------------------------------------------------------
//  噪声 / 混响脉冲响应缓存
// ---------------------------------------------------------------------------

export type NoiseKind = 'white' | 'pink' | 'brown';

/**
 * 每个 AudioContext 一份缓冲缓存：
 *  - 白/粉/棕噪声：单声道、可无缝循环（首尾交叉淡化，避免滤波后循环爆音）
 *  - 混响 IR：立体声指数衰减噪声 + 早期反射，供 ConvolverNode 使用
 */
export class BufferBank {
  private noises = new Map<NoiseKind, AudioBuffer>();
  private reverbIR: AudioBuffer | null = null;

  constructor(private readonly ctx: BaseAudioContext) {}

  getNoise(kind: NoiseKind): AudioBuffer {
    let buf = this.noises.get(kind);
    if (!buf) {
      buf = this.buildNoise(kind);
      this.noises.set(kind, buf);
    }
    return buf;
  }

  getReverbIR(): AudioBuffer {
    if (!this.reverbIR) this.reverbIR = this.buildReverbIR(2.6);
    return this.reverbIR;
  }

  dispose(): void {
    this.noises.clear();
    this.reverbIR = null;
  }

  private buildNoise(kind: NoiseKind): AudioBuffer {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const seconds = 2.2;
    const fade = Math.floor(sr * 0.06);
    const length = Math.floor(sr * seconds);
    const total = length + fade;
    const src = new Float32Array(total);

    if (kind === 'white') {
      for (let i = 0; i < total; i++) src[i] = Math.random() * 2 - 1;
    } else if (kind === 'pink') {
      // Paul Kellet 粉噪声滤波器
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < total; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        src[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
      }
    } else {
      // 棕噪声：带泄漏的积分
      let last = 0;
      for (let i = 0; i < total; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        src[i] = last * 3.5;
      }
    }

    // 生成可无缝循环的缓冲：把 [length, length+fade) 这一段与开头交叉淡化，
    // 使末尾自然衔接到开头（因为 P[0] = src[length] 紧接在 src[length-1] 之后）。
    const data = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      if (i < fade) {
        const t = i / fade;
        data[i] = src[length + i] * (1 - t) + src[i] * t;
      } else {
        data[i] = src[i];
      }
    }

    // 峰值归一化到 0.88，避免不同噪声种类响度差异过大
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
    const gain = peak > 1e-6 ? 0.88 / peak : 1;
    for (let i = 0; i < length; i++) data[i] *= gain;

    const buffer = ctx.createBuffer(1, length, sr);
    buffer.copyToChannel(data, 0);
    return buffer;
  }

  private buildReverbIR(seconds: number): AudioBuffer {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * seconds);
    const buffer = ctx.createBuffer(2, length, sr);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      // 早期反射（场馆墙面）：稀疏脉冲，左右声道时间不同以获得宽度
      const earlyTimes = [0.011, 0.019, 0.031, 0.047, 0.066, 0.089].map(
        (t) => t * (ch === 0 ? 1 : 1.07) + rand(0, 0.004),
      );
      const earlyGains = [0.44, 0.36, 0.3, 0.24, 0.2, 0.15];
      const earlySamples = earlyTimes.map((t, i) => ({
        at: Math.floor(t * sr),
        g: earlyGains[i] * (ch === 0 ? 1 : 0.9),
      }));

      // 衰减噪声尾巴：高频随时间变暗（简单一阶低通，系数随时间下降）
      let lp = 0;
      let peak = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const u = t / seconds;
        const env = Math.exp(-t * 2.75) * (1 - u * u * 0.65);
        const coef = lerp(0.42, 0.07, Math.min(1, u * 1.3));
        lp = lp + coef * (Math.random() * 2 - 1 - lp);
        let v = lp * env * 1.0;
        // 预延迟后的淡入
        if (t < 0.018) v *= t / 0.018;
        // 高频空气感小尾巴
        v += (Math.random() * 2 - 1) * env * 0.035;
        data[i] = v;
        if (Math.abs(v) > peak) peak = Math.abs(v);
      }
      // 归一化干声尾巴到 ~0.7（ConvolverNode 的 normalize 会再统一能量）
      const norm = peak > 1e-6 ? 0.7 / peak : 1;
      for (let i = 0; i < length; i++) data[i] *= norm;
      // 叠加早期反射
      for (const e of earlySamples) {
        if (e.at < length - 2) {
          data[e.at] += e.g * 0.5;
          data[e.at + 1] -= e.g * 0.22;
        }
      }
      // 尾部淡出，确保 IR 末尾归零
      const fadeOut = Math.floor(sr * 0.12);
      for (let i = 0; i < fadeOut; i++) {
        data[length - 1 - i] *= i / fadeOut;
      }
    }
    return buffer;
  }
}

// ---------------------------------------------------------------------------
//  包络工具：全部返回“声源最迟应停止的时间”（已含安全余量）
// ---------------------------------------------------------------------------

/** 打击型包络：EPS → peak(attack) → [hold] → EPS(decay) → 0，返回声源停止时间 */
export function percEnv(
  param: AudioParam,
  t: number,
  peak: number,
  attack: number,
  decay: number,
  hold = 0,
): number {
  const peakV = Math.max(peak, EPS);
  const atk = Math.max(0.0006, attack);
  const holdT = Math.max(0, hold);
  const dec = Math.max(0.006, decay);
  const sustainEnd = t + atk + holdT;
  const end = sustainEnd + dec;
  param.setValueAtTime(EPS, t);
  param.linearRampToValueAtTime(peakV, t + atk);
  if (holdT > 0) param.setValueAtTime(peakV, sustainEnd);
  param.exponentialRampToValueAtTime(EPS, end);
  param.setValueAtTime(0, end + 0.004);
  return end + 0.035;
}

/** 持续型包络：EPS → attack 到 peak → 保持 hold → 指数释放 release，返回声源停止时间 */
export function sustainEnv(
  param: AudioParam,
  t: number,
  peak: number,
  attack: number,
  hold: number,
  release: number,
): number {
  const peakV = Math.max(peak, EPS);
  const atk = Math.max(0.0008, attack);
  const holdT = Math.max(0.012, hold);
  const rel = Math.max(0.02, release);
  const sustainEnd = t + atk + holdT;
  const end = sustainEnd + rel;
  param.setValueAtTime(EPS, t);
  param.linearRampToValueAtTime(peakV, t + atk);
  param.setValueAtTime(peakV, sustainEnd);
  param.exponentialRampToValueAtTime(EPS, end);
  param.setValueAtTime(0, end + 0.004);
  return end + 0.035;
}

/**
 * “渐强到峰值再衰减”的包络：EPS → (tPeak) peak → EPS(tPeak + decay)。
 * 用于镲片渐强、鼓滚奏的单次击打等。返回声源停止时间。
 */
export function swellEnv(
  param: AudioParam,
  tStart: number,
  tPeak: number,
  peak: number,
  decay: number,
): number {
  const peakV = Math.max(peak, EPS);
  const start = Math.max(tStart, 0);
  const pk = Math.max(tPeak, start + 0.002);
  const end = pk + Math.max(0.01, decay);
  param.setValueAtTime(EPS, start);
  param.linearRampToValueAtTime(peakV, pk);
  param.exponentialRampToValueAtTime(EPS, end);
  param.setValueAtTime(0, end + 0.004);
  return end + 0.035;
}

/** 平滑地滑到目标值（线性），用于滤波器频率等正数参数 */
export function glide(
  param: AudioParam,
  t0: number,
  v0: number,
  t1: number,
  v1: number,
): void {
  param.setValueAtTime(Math.max(1, v0), t0);
  param.exponentialRampToValueAtTime(Math.max(1, v1), Math.max(t0 + 0.002, t1));
}

// ---------------------------------------------------------------------------
//  失真曲线（缓存）
// ---------------------------------------------------------------------------

const clipCurves = new Map<number, Float32Array<ArrayBuffer>>();

/** 软削波曲线 tanh(amount * x) / tanh(amount)，amount 越大越接近方波 */
export function getClipCurve(amount: number): Float32Array<ArrayBuffer> {
  const key = Math.round(clamp(amount, 0.1, 12) * 20) / 20;
  let curve = clipCurves.get(key);
  if (!curve) {
    const n = 1025;
    curve = new Float32Array(n);
    const norm = Math.tanh(key);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(key * x) / norm;
    }
    clipCurves.set(key, curve);
  }
  return curve;
}

// ---------------------------------------------------------------------------
//  VoiceGraph：一个声部（可能包含多个振荡器/噪声源）的生命周期管理
// ---------------------------------------------------------------------------

export class VoiceGraph {
  readonly ctx: AudioContext;
  readonly bank: BufferBank;
  private nodes: AudioNode[] = [];
  private sources: AudioScheduledSourceNode[] = [];
  private pending = 0;
  private closed = false;
  private readonly onClosed?: (g: VoiceGraph) => void;

  constructor(ctx: AudioContext, bank: BufferBank, onClosed?: (g: VoiceGraph) => void) {
    this.ctx = ctx;
    this.bank = bank;
    this.onClosed = onClosed;
  }

  /** 登记一个非声源节点，关闭时统一 disconnect */
  node<T extends AudioNode>(n: T): T {
    this.nodes.push(n);
    return n;
  }

  // ---- 节点工厂（均自动登记） ----

  gain(value = 1): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    return this.node(g);
  }

  filter(type: BiquadFilterType, freq: number, q = 0.7071, gainDb = 0): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = Math.max(10, Math.min(20000, freq));
    f.Q.value = q;
    f.gain.value = gainDb;
    return this.node(f);
  }

  panner(pan: number): StereoPannerNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    return this.node(p);
  }

  shaper(amount = 1.5, oversample: OverSampleType = '2x'): WaveShaperNode {
    const s = this.ctx.createWaveShaper();
    s.curve = getClipCurve(amount);
    s.oversample = oversample;
    return this.node(s);
  }

  delay(maxSeconds: number): DelayNode {
    const d = this.ctx.createDelay(Math.max(0.02, maxSeconds));
    return this.node(d);
  }

  // ---- 声源工厂（自动 start + stop + onended 清理） ----

  /**
   * 创建并启动一个振荡器。
   * @param freq 起始频率（when 时刻的 setValueAtTime）；之后调用方可用 ramp 改变频率
   * @param stopAt 绝对停止时间（秒）
   */
  osc(
    type: OscillatorType,
    freq: number,
    when: number,
    stopAt: number,
    detune = 0,
  ): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(0.01, freq), when);
    if (detune !== 0) o.detune.setValueAtTime(detune, when);
    return this.addSource(o, when, stopAt);
  }

  /** 创建并启动一个循环噪声源（随机起始偏移以避免重复感） */
  noise(kind: NoiseKind, when: number, stopAt: number, rate = 1): AudioBufferSourceNode {
    const buf = this.bank.getNoise(kind);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    const offset = rand(0.02, Math.max(0.05, buf.duration - 0.06));
    return this.addSource(src, when, stopAt, offset);
  }

  private addSource<T extends AudioScheduledSourceNode>(
    src: T,
    when: number,
    stopAt: number,
    offset?: number,
  ): T {
    this.nodes.push(src);
    this.sources.push(src);
    this.pending++;
    src.addEventListener('ended', this.handleEnded, { once: true });

    const start = Math.max(0, when);
    const stop = Math.max(stopAt, start + 0.02) + 0.02;
    let started = false;
    try {
      if (offset !== undefined) {
        (src as unknown as AudioBufferSourceNode).start(start, offset);
      } else {
        src.start(start);
      }
      started = true;
    } catch {
      // 上下文已关闭 / 参数非法：视为立即结束，避免 pending 悬挂
      this.forgetSource(src);
      return src;
    }
    if (started) {
      try {
        src.stop(stop);
      } catch {
        /* 忽略：上下文可能已关闭 */
      }
    }
    return src;
  }

  private forgetSource(src: AudioScheduledSourceNode): void {
    src.removeEventListener('ended', this.handleEnded);
    const idx = this.sources.indexOf(src);
    if (idx >= 0) this.sources.splice(idx, 1);
    this.pending--;
    if (this.pending <= 0) this.close();
  }

  private handleEnded = (): void => {
    this.pending--;
    if (this.pending <= 0) this.close();
  };

  /** 声部关闭：断开所有节点并通知宿主移除引用（可重复调用） */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const s of this.sources) s.removeEventListener('ended', this.handleEnded);
    const nodes = this.nodes;
    this.sources = [];
    this.nodes = [];
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        /* 已断开 */
      }
    }
    if (this.onClosed) {
      try {
        this.onClosed(this);
      } catch {
        /* 宿主清理异常不应影响其他声部 */
      }
    }
  }

  /** 强制取消：立即停止所有声源并断开（用于场景切换/销毁） */
  cancel(): void {
    if (this.closed) return;
    for (const s of this.sources) {
      try {
        s.stop(0);
      } catch {
        /* 忽略 */
      }
    }
    this.close();
  }
}

// ---------------------------------------------------------------------------
//  宿主与声部（Voice）工厂
// ---------------------------------------------------------------------------

export interface SynthHost {
  readonly ctx: AudioContext;
  readonly bank: BufferBank;
  /** 混响输入节点（Voice 的 rev 发送目标） */
  readonly reverb: AudioNode;
  trackVoice(g: VoiceGraph): void;
  untrackVoice(g: VoiceGraph): void;
}

export interface Voice {
  host: SynthHost;
  g: VoiceGraph;
  /** 汇总输出（已接 dest，并按 rev 接了混响发送） */
  out: GainNode;
}

/**
 * 创建一个声部图：out 已连接到 dest（音效总线/配乐层总线），
 * 若 rev > 0 还会并联一条 rev 增益到共享混响输入。所有源结束后自动清理。
 */
export function createVoice(host: SynthHost, dest: AudioNode, rev = 0): Voice {
  const g = new VoiceGraph(host.ctx, host.bank, (v) => host.untrackVoice(v));
  host.trackVoice(g);
  const out = g.gain(1);
  out.connect(dest);
  if (rev > 0.0005) {
    const send = g.gain(clamp(rev, 0, 2));
    out.connect(send);
    send.connect(host.reverb);
  }
  return { host, g, out };
}

/** 把声部内部末端节点接到 Voice 输出，可选声像 */
export function routeOut(v: Voice, node: AudioNode, pan = 0): void {
  if (Math.abs(pan) > 0.015) {
    const p = v.g.panner(pan);
    node.connect(p);
    p.connect(v.out);
  } else {
    node.connect(v.out);
  }
}
