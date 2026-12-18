// ============================================================================
//  AudioEngine：对外唯一入口（单例见 index.ts）
//  - unlock() 之前绝不创建 AudioContext；play / setScene 安全排队
//  - 主输出链路：musicBus / sfxBus → master → DynamicsCompressor → destination
//    共享卷积混响挂接在 master 之前，仅作为效果发送
//  - 单一 setInterval 前瞻调度器（每 100ms 安排未来 0.26s 的配乐/环境事件）
//  - 页面隐藏时停止调度，恢复可见后自动跳过迟到事件继续播放
// ============================================================================

import { Ambience } from './ambience';
import { MusicPlayer } from './music';
import { SfxPlayer } from './sfx';
import { BufferBank, clamp, FIRE_LEVEL } from './synth';
import {
  AUDIO_SCENES,
  type AudioCue,
  type AudioEngineApi,
  type AudioEngineState,
  type AudioScene,
  type PlayOptions,
} from './types';

/** 默认音量（由上层决定是否持久化；引擎不读取 localStorage） */
export const DEFAULT_MUSIC_VOLUME = 0.55;
export const DEFAULT_SFX_VOLUME = 0.8;
/** 总音量（再乘 mute 开关） */
const MASTER_GAIN = 0.9;
/** 卷积混响湿声返回增益 */
const REVERB_RETURN = 0.5;
/** 调度器间隔（毫秒） */
const TICK_MS = 100;
/** 前瞻时长（秒） */
const LOOKAHEAD = 0.26;
/** unlock 前 play 队列上限 */
const PENDING_MAX = 32;
/** 排队请求的“可迟到”余量（毫秒）：超过则丢弃，避免解锁瞬间补放陈旧音效 */
const PENDING_LATE_MS = 250;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

interface PendingPlay {
  cue: AudioCue;
  options: PlayOptions;
  /** 请求发起时刻（performance.now） */
  at: number;
}

interface EngineGraph {
  bank: BufferBank;
  master: GainNode;
  compressor: DynamicsCompressorNode;
  musicBus: GainNode;
  sfxBus: GainNode;
  reverbIn: GainNode;
  convolver: ConvolverNode;
  reverbOut: GainNode;
  music: MusicPlayer;
  sfx: SfxPlayer;
  ambience: Ambience;
}

type AudioContextCtor = new (contextOptions?: AudioContextOptions) => AudioContext;

export class AudioEngine implements AudioEngineApi {
  private ctx: AudioContext | null = null;
  private bank: BufferBank | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private reverbIn: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbOut: GainNode | null = null;
  private music: MusicPlayer | null = null;
  private sfx: SfxPlayer | null = null;
  private ambience: Ambience | null = null;

  private timer: ReturnType<typeof setInterval> | null = null;
  private listenerAttached = false;
  private disposed = false;

  private scene: AudioScene = 'silent';
  private tension = 0;
  private musicVolume = DEFAULT_MUSIC_VOLUME;
  private sfxVolume = DEFAULT_SFX_VOLUME;
  private muted = false;
  private pending: PendingPlay[] = [];

  // =========================================================================
  //  公共 API
  // =========================================================================

  /**
   * 在浏览器用户手势（点击/触摸/按键）里调用：首次调用会懒创建 AudioContext 并启动
   * 已请求的场景；重复调用只会尝试恢复被挂起的上下文。
   */
  unlock(): void {
    if (this.disposed) return;
    if (this.ctx) {
      this.resumeContext();
      return;
    }
    const Ctor = this.resolveContextCtor();
    if (!Ctor) return;

    let ctx: AudioContext | null = null;
    let graph: EngineGraph | null = null;
    try {
      ctx = new Ctor();
      graph = this.buildGraph(ctx);
    } catch (err) {
      // 例如浏览器限制 AudioContext 数量 / 上下文构建失败：安静失败，下次手势可重试
      if (ctx) {
        try {
          const p = ctx.close();
          if (p && typeof p.catch === 'function') p.catch(() => undefined);
        } catch {
          /* 忽略 */
        }
      }
      if (import.meta.env.DEV) console.warn('[audio] AudioContext 初始化失败：', err);
      return;
    }

    // 只有整张图构建成功后才写入字段，避免半初始化状态
    this.ctx = ctx;
    this.bank = graph.bank;
    this.master = graph.master;
    this.compressor = graph.compressor;
    this.musicBus = graph.musicBus;
    this.sfxBus = graph.sfxBus;
    this.reverbIn = graph.reverbIn;
    this.convolver = graph.convolver;
    this.reverbOut = graph.reverbOut;
    this.music = graph.music;
    this.sfx = graph.sfx;
    this.ambience = graph.ambience;

    this.resumeContext();
    this.attachListeners();
    this.startTimer();

    const now = ctx.currentTime;
    // 应用 unlock 之前记住的场景 / 环境声
    try {
      this.music.setScene(this.scene, now);
    } catch (err) {
      if (import.meta.env.DEV) console.error('[audio] 启动场景配乐失败：', err);
    }
    try {
      const level = FIRE_LEVEL[this.scene] ?? 0;
      this.ambience.setIntensity(level, now, 0.8);
    } catch (err) {
      if (import.meta.env.DEV) console.error('[audio] 启动环境声失败：', err);
    }

    // 回放 unlock 前收到的 play 请求
    this.flushPending();
    // 立即安排第一帧
    this.tick();
  }

  /** 切换配乐/环境声场景；可在 unlock 之前调用（记住场景，解锁后启动） */
  setScene(scene: AudioScene): void {
    if (this.disposed) return;
    if (!AUDIO_SCENES.includes(scene)) return;
    if (scene === this.scene) return;
    this.scene = scene;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      this.music?.setScene(scene, now);
    } catch (err) {
      if (import.meta.env.DEV) console.error('[audio] 切换场景配乐失败：', err);
    }
    try {
      this.ambience?.setIntensity(FIRE_LEVEL[scene] ?? 0, now, 0.8);
    } catch (err) {
      if (import.meta.env.DEV) console.error('[audio] 切换环境声失败：', err);
    }
  }

  /**
   * 播放音效。
   * - options.delay：秒，相对调用时刻；未解锁时会按调用时刻计入延迟
   * - options.volume：0..1 相对音量
   * - 其余选项（quality / medium / grade / testId）的覆盖规则见各 cue 说明
   */
  play(cue: AudioCue, options?: PlayOptions): void {
    if (this.disposed) return;
    const opts: PlayOptions = options ? { ...options } : {};
    if (!this.ctx || !this.sfx) {
      // 尚未解锁：放入有界队列，解锁时按“原定时刻”回放；过期请求丢弃
      if (this.pending.length >= PENDING_MAX) this.pending.shift();
      this.pending.push({ cue, options: opts, at: nowMs() });
      return;
    }
    try {
      this.sfx.play(cue, opts);
    } catch (err) {
      if (import.meta.env.DEV) console.error(`[audio] 播放音效 ${cue} 失败：`, err);
    }
  }

  /** 紧张度 0..1：评审/测试等场景会提升律动与高频压迫感，可随时平滑/立即生效 */
  setTension(level: number): void {
    if (this.disposed) return;
    this.tension = typeof level === 'number' && Number.isFinite(level) ? clamp(level, 0, 1) : 0;
  }

  /** 配乐音量 0..1（默认 0.55） */
  setMusicVolume(v: number): void {
    if (this.disposed) return;
    if (typeof v !== 'number' || !Number.isFinite(v)) return;
    this.musicVolume = clamp(v, 0, 1);
    this.smoothParam(this.musicBus?.gain, this.musicVolume);
  }

  /** 音效音量 0..1（默认 0.8） */
  setSfxVolume(v: number): void {
    if (this.disposed) return;
    if (typeof v !== 'number' || !Number.isFinite(v)) return;
    this.sfxVolume = clamp(v, 0, 1);
    this.smoothParam(this.sfxBus?.gain, this.sfxVolume);
  }

  /** 静音开关：平滑压低总输出，不影响各音量设定值 */
  setMuted(muted: boolean): void {
    if (this.disposed) return;
    this.muted = Boolean(muted);
    this.smoothParam(this.master?.gain, MASTER_GAIN * (this.muted ? 0 : 1), 0.04);
  }

  getState(): AudioEngineState {
    return { unlocked: this.ctx !== null && !this.disposed, scene: this.scene };
  }

  /** 释放全部资源：取消调度、停止所有声部、断开节点、关闭上下文；之后实例不可再用 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopTimer();
    this.detachListeners();
    this.pending = [];

    const ctx = this.ctx;
    try {
      this.sfx?.dispose();
    } catch {
      /* 忽略 */
    }
    try {
      this.music?.disposeAll();
    } catch {
      /* 忽略 */
    }
    try {
      this.ambience?.dispose();
    } catch {
      /* 忽略 */
    }

    const nodes: Array<AudioNode | null> = [
      this.reverbIn,
      this.convolver,
      this.reverbOut,
      this.musicBus,
      this.sfxBus,
      this.master,
      this.compressor,
    ];
    for (const n of nodes) {
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        /* 已断开 */
      }
    }
    try {
      this.bank?.dispose();
    } catch {
      /* 忽略 */
    }

    this.sfx = null;
    this.music = null;
    this.ambience = null;
    this.bank = null;
    this.reverbIn = null;
    this.convolver = null;
    this.reverbOut = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.master = null;
    this.compressor = null;
    this.ctx = null;

    if (ctx) {
      try {
        const p = ctx.close();
        if (p && typeof p.catch === 'function') p.catch(() => undefined);
      } catch {
        /* 忽略 */
      }
    }
  }

  // =========================================================================
  //  内部实现
  // =========================================================================

  private resolveContextCtor(): AudioContextCtor | null {
    if (typeof window === 'undefined') return null;
    const w = window as typeof window & { webkitAudioContext?: AudioContextCtor };
    const ctor = w.AudioContext ?? w.webkitAudioContext;
    return typeof ctor === 'function' ? ctor : null;
  }

  /** 构建完整音频图（任意一步失败都由调用方关闭上下文，不留下半成品字段） */
  private buildGraph(ctx: AudioContext): EngineGraph {
    const bank = new BufferBank(ctx);

    // 主输出：master → compressor → destination
    const master = ctx.createGain();
    master.gain.value = MASTER_GAIN * (this.muted ? 0 : 1);
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -6; // dB：峰值超过约 0.5 后开始限幅
    compressor.knee.value = 6;
    compressor.ratio.value = 12;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.18;
    master.connect(compressor);
    compressor.connect(ctx.destination);

    // 两条分总线
    const musicBus = ctx.createGain();
    musicBus.gain.value = this.musicVolume;
    musicBus.connect(master);
    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.sfxVolume;
    sfxBus.connect(master);

    // 共享卷积混响（程序化 IR）
    const reverbIn = ctx.createGain();
    reverbIn.gain.value = 1;
    const convolver = ctx.createConvolver();
    convolver.normalize = true;
    convolver.buffer = bank.getReverbIR();
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = REVERB_RETURN;
    reverbIn.connect(convolver);
    convolver.connect(reverbOut);
    reverbOut.connect(master);

    // 三个子系统
    const music = new MusicPlayer(ctx, bank, musicBus, reverbIn, () => this.tension);
    const sfx = new SfxPlayer(ctx, bank, sfxBus, reverbIn);
    const ambience = new Ambience(ctx, bank, musicBus, ctx.currentTime);

    return { bank, master, compressor, musicBus, sfxBus, reverbIn, convolver, reverbOut, music, sfx, ambience };
  }

  private resumeContext(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => undefined);
      } catch {
        /* 浏览器拒绝恢复时保持现状，下一次用户手势再试 */
      }
    }
  }

  /** 平滑设置 AudioParam（线性斜坡），避免阶跃爆音 */
  private smoothParam(param: AudioParam | undefined, value: number, time = 0.05): void {
    if (!param) return;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
      }
      param.linearRampToValueAtTime(value, now + Math.max(0.005, time));
    } catch {
      try {
        param.value = value;
      } catch {
        /* 忽略 */
      }
    }
  }

  // ---- 调度器 ----

  private startTimer(): void {
    if (this.timer !== null || this.disposed || !this.ctx) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** 前瞻调度：安排未来 LOOKAHEAD 秒内的配乐与环境声事件 */
  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = ctx.currentTime;
    try {
      this.music?.tick(now);
    } catch (err) {
      if (import.meta.env.DEV) console.error('[audio] music tick error:', err);
    }
    try {
      this.ambience?.tick(now, now + LOOKAHEAD);
    } catch (err) {
      if (import.meta.env.DEV) console.error('[audio] ambience tick error:', err);
    }
  }

  // ---- 页面可见性 ----

  private attachListeners(): void {
    if (this.listenerAttached || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.listenerAttached = true;
  }

  private detachListeners(): void {
    if (!this.listenerAttached || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.listenerAttached = false;
  }

  private handleVisibility = (): void => {
    if (this.disposed || !this.ctx) return;
    if (typeof document !== 'undefined' && document.hidden) {
      // 隐藏：停止调度（已排期的 0.26s 尾巴自然结束），不空转计时器
      this.stopTimer();
    } else {
      // 恢复：先恢复上下文（若被系统挂起），重新启动计时器并立刻补排一帧
      this.resumeContext();
      this.startTimer();
      this.tick();
    }
  };

  // ---- unlock 前队列 ----

  private flushPending(): void {
    const ctx = this.ctx;
    const sfx = this.sfx;
    if (!ctx || !sfx || this.pending.length === 0) return;
    const queued = this.pending;
    this.pending = [];
    const nowPerf = nowMs();
    for (const item of queued) {
      const ageMs = nowPerf - item.at;
      const rawDelay = item.options.delay;
      const delayMs = typeof rawDelay === 'number' && Number.isFinite(rawDelay) ? Math.max(0, rawDelay) * 1000 : 0;
      const remainingMs = delayMs - ageMs;
      // 按原定发声时刻计算；迟到超过余量的请求直接丢弃
      if (remainingMs < -PENDING_LATE_MS) continue;
      const opts: PlayOptions = {
        ...item.options,
        delay: Math.max(0, remainingMs) / 1000,
      };
      try {
        sfx.play(item.cue, opts);
      } catch (err) {
        if (import.meta.env.DEV) console.error(`[audio] 回放音效 ${item.cue} 失败：`, err);
      }
    }
  }
}
