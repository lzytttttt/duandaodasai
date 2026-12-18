// ============================================================================
//  环境声：炉火 / 风噪床 + 随机噼啪爆裂
//  —— 常驻循环噪声经 LFO 缓慢起伏（低频风噪 + 中频火舌），
//     噼啪声按当前场景强度以泊松过程稀疏触发，全部声部自动回收。
//  —— 输出接到 music 总线（随 music 音量），场景切换时淡入淡出 0.8 秒。
// ============================================================================

import {
  clamp,
  EPS,
  percEnv,
  rand,
  randExp,
  VoiceGraph,
  type BufferBank,
} from './synth';

const AMBIENCE_FADE = 0.8;

export class Ambience {
  private readonly ctx: AudioContext;
  private readonly bank: BufferBank;
  private readonly out: GainNode;
  /** 常驻节点（滤波器/LFO 增益/声像等），dispose 时统一断开 */
  private readonly nodes: AudioNode[] = [];
  /** 常驻声源（噪声循环 + LFO 振荡器） */
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly crackles = new Set<VoiceGraph>();
  private intensity = 0;
  private nextCrackleAt = 0;
  private disposed = false;

  constructor(ctx: AudioContext, bank: BufferBank, musicBus: AudioNode, now: number) {
    this.ctx = ctx;
    this.bank = bank;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(musicBus);
    this.nodes.push(this.out);

    const start = Math.max(0, now + 0.01);

    // ---- 低频风噪（棕噪声 → 低通，缓慢 LFO 起伏） ----
    const windSrc = this.loopNoise('brown', start, 0.2, 0.42);
    const windLp = this.filter('lowpass', 112, 0.6);
    const windGain = this.gain(0.105);
    const windPan = this.panner(-0.16);
    windSrc.connect(windLp);
    windLp.connect(windGain);
    windGain.connect(windPan);
    windPan.connect(this.out);
    // 阵风：0.11Hz 慢速振幅起伏
    const windLfo = this.osc('sine', 0.11, start);
    const windDepth = this.gain(0.04);
    windLfo.connect(windDepth);
    windDepth.connect(windGain.gain);
    // 风道开合：0.073Hz 轻微摆动低通截止
    const windLfo2 = this.osc('sine', 0.073, start);
    const windDepth2 = this.gain(22);
    windLfo2.connect(windDepth2);
    windDepth2.connect(windLp.frequency);

    // ---- 火舌中频（粉噪声带通，随呼吸起伏） ----
    const roarSrc = this.loopNoise('pink', start, 0.55, 0.71);
    const roarBp = this.filter('bandpass', 420, 0.78);
    const roarGain = this.gain(0.034);
    const roarPan = this.panner(0.18);
    roarSrc.connect(roarBp);
    roarBp.connect(roarGain);
    roarGain.connect(roarPan);
    roarPan.connect(this.out);
    const roarLfo = this.osc('sine', 0.23, start);
    const roarDepth = this.gain(0.014);
    roarLfo.connect(roarDepth);
    roarDepth.connect(roarGain.gain);

    // ---- 极轻的高频余烬嘶声 ----
    const emberSrc = this.loopNoise('pink', start, 0.33, 0.29);
    const emberHp = this.filter('highpass', 2600, 0.7);
    const emberGain = this.gain(0.0055);
    emberSrc.connect(emberHp);
    emberHp.connect(emberGain);
    emberGain.connect(this.out);

    this.nextCrackleAt = now + 0.08;
  }

  /** 场景切换时设置炉火强度（0..1）与淡入淡出时长 */
  setIntensity(intensity: number, now: number, fade = AMBIENCE_FADE, instant = false): void {
    if (this.disposed) return;
    const target = clamp(Number.isFinite(intensity) ? intensity : 0, 0, 1);
    this.intensity = target;
    // 输出增益：强度 1 时约 0.78
    const gainTarget = target * 0.78;
    const p = this.out.gain;
    if (instant || !(fade > 0.001)) {
      p.cancelScheduledValues(now);
      p.setValueAtTime(gainTarget, now);
    } else {
      if (typeof p.cancelAndHoldAtTime === 'function') {
        p.cancelAndHoldAtTime(now);
      } else {
        p.cancelScheduledValues(now);
        p.setValueAtTime(Math.max(p.value, EPS), now);
      }
      p.linearRampToValueAtTime(gainTarget, now + fade);
    }
  }

  /** 主调度器每次 tick 调用：按强度稀疏触发噼啪声 */
  tick(now: number, horizon: number): void {
    if (this.disposed) return;
    if (this.intensity < 0.012) {
      // 静音场景不排期；恢复时重新对齐
      if (this.nextCrackleAt < now) this.nextCrackleAt = now + 0.1;
      return;
    }
    if (this.nextCrackleAt < now - 0.05) this.nextCrackleAt = now + 0.02;
    const rate = 2.2 + 7.6 * this.intensity; // 次/秒：安静约 2.6/s，全强度约 9.4/s
    let guard = 0;
    while (this.nextCrackleAt < horizon && guard < 6) {
      const at = this.nextCrackleAt;
      this.scheduleCrackle(at, this.intensity);
      // 泊松间隔，限制最短间隔避免叠成一片
      this.nextCrackleAt = at + clamp(randExp(1 / rate), 0.04, 0.9);
      guard++;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.sources) {
      try {
        s.stop(0);
      } catch {
        /* 忽略 */
      }
    }
    for (const g of [...this.crackles]) g.cancel();
    this.crackles.clear();
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        /* 忽略 */
      }
    }
    this.nodes.length = 0;
    this.sources.length = 0;
  }

  // ---- 常驻节点辅助 ----

  private gain(value: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    this.nodes.push(g);
    return g;
  }

  private filter(type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    this.nodes.push(f);
    return f;
  }

  private panner(pan: number): StereoPannerNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    this.nodes.push(p);
    return p;
  }

  /** 常驻 LFO 振荡器：只创建并启动，连接由调用方完成 */
  private osc(type: OscillatorType, freq: number, start: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.start(start);
    this.sources.push(o);
    this.nodes.push(o);
    return o;
  }

  /** 常驻循环噪声源：只创建并启动，连接由调用方完成 */
  private loopNoise(
    kind: 'white' | 'pink' | 'brown',
    start: number,
    offsetFrac: number,
    rate: number,
  ): AudioBufferSourceNode {
    const buf = this.bank.getNoise(kind);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(start, clamp(offsetFrac, 0, 0.95) * buf.duration);
    this.sources.push(src);
    this.nodes.push(src);
    return src;
  }

  // ---- 噼啪声部 ----

  private scheduleCrackle(at: number, intensity: number): void {
    const g = new VoiceGraph(this.ctx, this.bank, (v) => {
      this.crackles.delete(v);
    });
    this.crackles.add(g);
    const pan = g.panner(rand(-0.55, 0.55));
    pan.connect(this.out);
    const lvl = 0.3 + 0.7 * intensity;
    const roll = Math.random();

    if (roll < 0.62) {
      // 细小火星“啪”
      const peak = rand(0.03, 0.085) * lvl;
      const amp = g.gain(EPS);
      const end = percEnv(amp.gain, at, peak, 0.0008, rand(0.004, 0.015));
      const src = g.noise('white', at, end);
      const bp = g.filter('bandpass', rand(1800, 5200), rand(1.8, 3.0));
      src.connect(bp);
      bp.connect(amp);
      amp.connect(pan);
    } else if (roll < 0.9) {
      // 中等爆裂：带通噪声 + 一点低频“噗”
      const peak = rand(0.09, 0.2) * lvl;
      const amp = g.gain(EPS);
      const end = percEnv(amp.gain, at, peak, 0.0015, rand(0.02, 0.05));
      const src = g.noise('pink', at, end);
      const bp = g.filter('bandpass', rand(450, 1600), rand(1.3, 2.2));
      src.connect(bp);
      bp.connect(amp);
      amp.connect(pan);

      const tAmp = g.gain(EPS);
      const f = rand(120, 190);
      const tEnd = percEnv(tAmp.gain, at, peak * 0.55, 0.002, rand(0.02, 0.04));
      const o = g.osc('sine', f, at, tEnd);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f * 0.55), at + 0.035);
      o.connect(tAmp);
      tAmp.connect(pan);
    } else {
      // 偶尔的大块木柴爆裂：一团中频噪声 + 若干小火星
      const peak = rand(0.11, 0.2) * lvl;
      const dur = rand(0.06, 0.11);
      const amp = g.gain(EPS);
      const end = percEnv(amp.gain, at, peak, 0.004, dur, rand(0.008, 0.02));
      const src = g.noise('pink', at, end);
      const bp = g.filter('bandpass', rand(420, 900), 0.9);
      src.connect(bp);
      bp.connect(amp);
      amp.connect(pan);

      const ticks = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < ticks; i++) {
        const tat = at + rand(0.008, 0.07);
        const tAmp = g.gain(EPS);
        const tEnd = percEnv(tAmp.gain, tat, rand(0.02, 0.05) * lvl, 0.0008, rand(0.004, 0.012));
        const tn = g.noise('white', tat, tEnd);
        const tf = g.filter('bandpass', rand(2000, 4800), 2.4);
        tn.connect(tf);
        tf.connect(tAmp);
        tAmp.connect(pan);
      }
    }
  }
}
