// ============================================================================
//  程序化配乐：单主时钟 + 前瞻调度，按场景切换（0.8 秒交叉淡入淡出）
//  —— D 小调为底色（champion 转入 D 大调，finale 温暖中性，defeat 低沉下行）
//  —— 不抢戏：固定和声进行 + 克制音色 + 每场景独立配器/律动。
// ============================================================================

import {
  clamp,
  rand,
  type BufferBank,
  type SynthHost,
  type VoiceGraph,
} from './synth';
import {
  anvil,
  bass,
  bell,
  brass,
  cymbal,
  hat,
  heartbeat,
  kick,
  mallet,
  pad,
  pluck,
  rim,
  riser,
  shaker,
  snare,
  taiko,
  tick,
  timpani,
  tom,
} from './instruments';
import type { AudioScene } from './types';

/** 前瞻时间（秒）：每次 tick 安排到 now + LOOKAHEAD 为止的事件 */
export const MUSIC_LOOKAHEAD = 0.26;
/** 场景切换交叉淡化时长（秒） */
export const MUSIC_CROSSFADE = 0.8;

// ---------------------------------------------------------------------------
//  和声素材
// ---------------------------------------------------------------------------

interface ChordDef {
  /** 铺底和弦音（八度 3–4） */
  pad: number[];
  /** 琶音/旋律用音（八度 4–5） */
  arp: number[];
  /** 铜管短和声（八度 3–4） */
  stab: number[];
}

const CH = {
  Dm: { pad: [50, 53, 57, 62], arp: [62, 65, 69, 74, 77], stab: [57, 62, 65] },
  Bb: { pad: [46, 50, 53, 58], arp: [58, 62, 65, 70, 74], stab: [58, 62, 65] },
  F: { pad: [53, 57, 60, 65], arp: [60, 65, 69, 72, 77], stab: [57, 60, 65] },
  C: { pad: [48, 52, 55, 60], arp: [60, 64, 67, 72, 76], stab: [55, 60, 64] },
  Gm: { pad: [43, 50, 55, 58], arp: [55, 58, 62, 67, 70], stab: [55, 58, 62] },
  A: { pad: [45, 52, 57, 61], arp: [57, 61, 64, 69, 73], stab: [57, 61, 64] },
  D: { pad: [50, 54, 57, 62, 66], arp: [62, 66, 69, 74, 78, 81], stab: [57, 62, 66] },
  G: { pad: [43, 50, 55, 59, 62], arp: [59, 62, 67, 71, 74, 79], stab: [59, 62, 67] },
  Bm: { pad: [47, 54, 59, 62, 66], arp: [59, 62, 66, 71, 74, 78], stab: [59, 62, 66] },
} satisfies Record<string, ChordDef>;

type ChordName = keyof typeof CH;

/** 低沉长音根音（八度 1–2）：标题 / 揭晓 / 评审 / 终局 / 落败 */
const ROOT_LOW: Partial<Record<ChordName, number>> = {
  Dm: 38,
  Bb: 34,
  F: 29,
  C: 36,
  Gm: 31,
  A: 33,
  D: 38,
  G: 31,
  Bm: 35,
};

/** 推进型根音（八度 2）：锻造 / 测试 / 冠军 */
const ROOT_DRIVE: Partial<Record<ChordName, number>> = {
  Dm: 38,
  Bb: 34,
  F: 41,
  C: 36,
  Gm: 43,
  A: 45,
  D: 38,
  G: 43,
  Bm: 47,
};

function rootLow(name: ChordName): number {
  return ROOT_LOW[name] ?? 38;
}

function rootDrive(name: ChordName): number {
  return ROOT_DRIVE[name] ?? 38;
}

// ---------------------------------------------------------------------------
//  各场景的固定进行
// ---------------------------------------------------------------------------

const TITLE_PROG: ChordName[] = ['Dm', 'Dm', 'Bb', 'Bb', 'F', 'C', 'Gm', 'A'];
const CAST_PROG: ChordName[] = ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'F', 'C'];
const FORGE_PROG: ChordName[] = ['Dm', 'Dm', 'Bb', 'C', 'Dm', 'Dm', 'Gm', 'A'];
const ROUND2_PROG: ChordName[] = ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'F', 'A'];
const REVEAL_PROG: ChordName[] = ['Dm', 'Dm', 'Bb', 'Bb', 'Gm', 'Gm', 'A', 'A'];
const FINALFORGE_PROG: ChordName[] = ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Gm', 'A'];
const TESTS_PROG: ChordName[] = ['Dm', 'Dm', 'Bb', 'Bb', 'Gm', 'Gm', 'A', 'A'];
const JUDGING_PROG: ChordName[] = ['Dm', 'Dm', 'Bb', 'Bb', 'Gm', 'Gm', 'A', 'A'];
const FINALE_PROG: ChordName[] = ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'F', 'C'];
const CHAMPION_PROG: ChordName[] = ['D', 'D', 'G', 'A', 'Bm', 'G', 'D', 'A'];
const DEFEAT_PROG: ChordName[] = ['Dm', 'C', 'Bb', 'A'];
const DEFEAT_BASS = [38, 36, 34, 33];
const DEFEAT_MELODY = [74, 72, 70, 69]; // D5–C5–Bb4–A4 下行四音

/** 标题场景的铁砧/钟动机：bar → [step, midi][] */
const TITLE_ANVIL: Record<number, Array<[number, number]>> = {
  0: [[3, 74]],
  1: [[5, 69]],
  2: [[4, 77]],
  3: [[6, 72]],
  4: [[2, 74], [6, 69]],
  5: [[3, 77]],
  6: [[5, 74]],
  7: [[4, 76]],
};

// ---------------------------------------------------------------------------
//  LayerSpec / MusicLayer
// ---------------------------------------------------------------------------

export interface LayerSpec {
  bpm: number;
  /** 每拍步数：4 = 十六分音符网格，2 = 八分音符网格 */
  stepsPerBeat: number;
  beatsPerBar: number;
  /** 该场景总线送往混响的比例 */
  reverbSend: number;
  play: (layer: MusicLayer, s: number, bar: number, t: number) => void;
}

/**
 * 一个配乐层 = 独立的音序器状态 + 独立输出总线（可整体淡出并销毁）。
 * 只有“当前层”会被 tick 调度；被替换的层立即停止产生新事件、淡出后销毁。
 */
class MusicLayer implements SynthHost {
  readonly ctx: AudioContext;
  readonly bank: BufferBank;
  readonly reverb: AudioNode;
  /** 声部汇总输入（乐器都接到这里） */
  readonly bus: GainNode;
  readonly stepsPerBar: number;
  readonly stepDur: number;
  readonly barDur: number;

  private readonly fade: GainNode;
  private readonly send: GainNode;
  private readonly spec: LayerSpec;
  private readonly getTension: () => number;
  private readonly active = new Set<VoiceGraph>();
  private nextTime: number;
  private stepIndex = 0;
  private errorLogged = false;

  retiring = false;
  retireAt = 0;

  constructor(
    ctx: AudioContext,
    bank: BufferBank,
    reverbIn: AudioNode,
    musicBus: AudioNode,
    spec: LayerSpec,
    now: number,
    getTension: () => number,
  ) {
    this.ctx = ctx;
    this.bank = bank;
    this.reverb = reverbIn;
    this.spec = spec;
    this.getTension = getTension;
    this.stepsPerBar = spec.stepsPerBeat * spec.beatsPerBar;
    this.stepDur = 60 / spec.bpm / spec.stepsPerBeat;
    this.barDur = this.stepDur * this.stepsPerBar;

    this.bus = ctx.createGain();
    this.bus.gain.value = 1;
    this.fade = ctx.createGain();
    this.fade.gain.setValueAtTime(0, now);
    this.fade.gain.linearRampToValueAtTime(1, now + 0.75);
    this.send = ctx.createGain();
    this.send.gain.value = spec.reverbSend;

    this.bus.connect(this.fade);
    this.fade.connect(musicBus);
    this.fade.connect(this.send);
    this.send.connect(reverbIn);

    // 稍微延后第一拍，让淡入先起步
    this.nextTime = now + 0.07;
  }

  /** 当前紧张度 0..1（judging / tests 等场景使用） */
  get tension(): number {
    return clamp(this.getTension(), 0, 1);
  }

  trackVoice(g: VoiceGraph): void {
    this.active.add(g);
  }

  untrackVoice(g: VoiceGraph): void {
    this.active.delete(g);
  }

  /** 把 nextTime 之前尚未安排的事件补齐到 horizon（lookahead 调度） */
  tick(now: number, horizon: number): void {
    if (this.retiring) return;
    // 标签页隐藏/计时器被节流后，跳过已经过去的事件，避免堆积后同时爆发
    if (this.nextTime < now - 0.035) {
      const skip = Math.ceil((now - 0.035 - this.nextTime) / this.stepDur);
      if (skip > 0) {
        this.stepIndex += skip;
        this.nextTime += skip * this.stepDur;
      }
    }
    let guard = 0;
    while (this.nextTime < horizon && guard < 64) {
      const abs = this.stepIndex;
      const s = abs % this.stepsPerBar;
      const bar = Math.floor(abs / this.stepsPerBar);
      const t = this.nextTime;
      this.stepIndex++;
      this.nextTime += this.stepDur;
      guard++;
      try {
        this.spec.play(this, s, bar, t);
      } catch (err) {
        if (!this.errorLogged) {
          this.errorLogged = true;
          if (import.meta.env.DEV) console.error('[audio] music pattern error:', err);
        }
      }
    }
  }

  /** 停止产生新事件，把总线淡出，并预约销毁时间 */
  retire(now: number, fade: number): void {
    this.retiring = true;
    const dur = Math.max(0.03, fade);
    const p = this.fade.gain;
    if (typeof p.cancelAndHoldAtTime === 'function') {
      p.cancelAndHoldAtTime(now);
    } else {
      p.cancelScheduledValues(now);
      p.setValueAtTime(Math.max(p.value, 0.0001), now);
    }
    p.linearRampToValueAtTime(0.0001, now + dur);
    p.setValueAtTime(0, now + dur + 0.005);
    this.retireAt = now + dur + 0.14;
  }

  /** 立即取消全部声部并断开层总线（交叉淡化结束或引擎销毁时调用） */
  dispose(): void {
    this.retiring = true;
    for (const g of [...this.active]) g.cancel();
    this.active.clear();
    try {
      this.fade.gain.cancelScheduledValues(0);
      this.fade.gain.value = 0;
    } catch {
      /* 忽略 */
    }
    for (const n of [this.bus, this.fade, this.send]) {
      try {
        n.disconnect();
      } catch {
        /* 已断开 */
      }
    }
  }
}

// ===========================================================================
//  场景配乐编写
// ===========================================================================

// ---------------------------------------------------------------------------
//  title：暗调电影感 pad + 缓慢低音 + 稀疏铁砧/深鼓，史诗期待（72 BPM 八分网格）
// ---------------------------------------------------------------------------
function playTitle(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = TITLE_PROG[idx];
  const c = CH[name];
  const root = rootLow(name);
  const barDur = layer.barDur;

  if (s === 0) {
    // 暗色铺底 + 高八度空气层
    pad(layer, layer.bus, t, c.pad, barDur * 0.86, 0.15, {
      tone: 'dark',
      attack: 0.65,
      release: 1.75,
      cutoff: 620,
    });
    pad(layer, layer.bus, t, [c.arp[2] + 12, c.arp[3] + 12], barDur * 0.8, 0.034, {
      tone: 'strings',
      attack: 1.0,
      release: 1.6,
      cutoff: 1800,
    });
    // 缓慢低音（长音）
    bass(layer, layer.bus, t, root, barDur * 0.88, 0.24, {
      tone: 'drone',
      attack: 0.5,
      release: 1.2,
      cutoff: 170,
    });
    // 远方的深鼓 / 心跳，只在结构点出现
    if (idx === 0) timpani(layer, layer.bus, t, root + 12, 0.2, { decay: 1.1 });
    if (idx === 4) taiko(layer, layer.bus, t, 0.25, { pitch: 62, decay: 0.6, skin: 0.8 });
    if (idx % 2 === 1) heartbeat(layer, layer.bus, t + layer.stepDur * 6, 0.13, { pitch: 46, gap: 0.22 });
  }

  // 后半段轻微推进的低音鼓
  if (s === 4 && idx >= 4) {
    taiko(layer, layer.bus, t, 0.17, { pitch: 64, decay: 0.45, skin: 0.7 });
  }

  // 稀疏铁砧/钟动机
  const hits = TITLE_ANVIL[idx];
  if (hits) {
    for (const [step, midi] of hits) {
      if (s === step) {
        anvil(layer, layer.bus, t, midi, 0.085, { decay: 1.9, pan: midi % 2 === 0 ? 0.25 : -0.25 });
      }
    }
  }
}

// ---------------------------------------------------------------------------
//  cast：节目开场，推进感鼓点 + 贝斯律动 + 铜管短和声（114 BPM 十六分网格）
// ---------------------------------------------------------------------------
function playCast(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = CAST_PROG[idx];
  const c = CH[name];
  const root = rootDrive(name);
  const barDur = layer.barDur;
  const sd = layer.stepDur;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.55, 0.065, {
      tone: 'warm',
      attack: 0.06,
      release: 0.55,
      cutoff: 1100,
    });
    if (idx === 0 || idx === 4) {
      cymbal(layer, layer.bus, t, 0.11, { decay: 1.5 });
      timpani(layer, layer.bus, t, root + 12, 0.24, { decay: 0.9 });
    }
  }

  // 底鼓
  if (s === 0) kick(layer, layer.bus, t, 0.42, { pitch: 54, decay: 0.32 });
  if (s === 8) kick(layer, layer.bus, t, 0.36, { pitch: 52, decay: 0.3 });
  if (s === 11 && idx % 2 === 1) kick(layer, layer.bus, t, 0.24, { pitch: 50, decay: 0.2 });
  if (s === 14 && idx % 4 === 3) kick(layer, layer.bus, t, 0.25, { pitch: 50, decay: 0.2 });

  // 军鼓
  if (s === 4 || s === 12) snare(layer, layer.bus, t, s === 12 ? 0.24 : 0.21, { decay: 0.13 });
  if (s === 15 && idx % 2 === 1 && idx !== 7) snare(layer, layer.bus, t, 0.09, { decay: 0.06, crisp: 1.3 });
  if (idx === 7 && s >= 12) snare(layer, layer.bus, t, 0.1 + (s - 12) * 0.035, { decay: 0.075 });

  // 踩镲 / 沙锤
  if (s % 2 === 0) hat(layer, layer.bus, t, s % 4 === 0 ? 0.095 : 0.07);
  if (s === 14) hat(layer, layer.bus, t, 0.085, { open: true });
  if (s % 2 === 1 && s !== 15) shaker(layer, layer.bus, t, 0.028, { pan: 0.15 });

  // 手鼓点缀
  if (s === 3) taiko(layer, layer.bus, t, 0.15, { pitch: 128, decay: 0.2, skin: 1.1, pan: -0.2 });
  if (s === 10) taiko(layer, layer.bus, t, 0.14, { pitch: 118, decay: 0.2, skin: 1.1, pan: 0.2 });
  if (s === 6 && idx % 2 === 0) rim(layer, layer.bus, t, 0.06, { pitch: 1150, pan: 0.25 });

  // 切分贝斯
  const bassHits: Record<number, [number, number]> = {
    0: [0, 1],
    3: [0, 0.58],
    6: [0, 0.7],
    8: [0, 0.95],
    10: [7, 0.6],
    12: [0, 0.78],
    14: [12, 0.6],
  };
  const bh = bassHits[s];
  if (bh && !(idx === 7 && s >= 12)) {
    bass(layer, layer.bus, t, root + bh[0], sd * 1.15, 0.225 * bh[1], {
      tone: 'pulse',
      cutoff: 320,
      q: 2.2,
      release: 0.07,
    });
  }

  // 铜管短和声:每小节头拍一下，奇数小节第 4 拍前半拍补一下
  if (s === 0) {
    for (const m of c.stab) {
      brass(layer, layer.bus, t, m, 0.22, 0.065, {
        bright: 0.92,
        attack: 0.02,
        release: 0.16,
        pan: (m - 61) * 0.03,
      });
    }
  }
  if (s === 6 && idx % 2 === 1) {
    for (const m of c.stab.slice(0, 2)) {
      brass(layer, layer.bus, t, m, 0.16, 0.045, { bright: 0.9, attack: 0.02, release: 0.12 });
    }
  }

  // 合成拨奏琶音点缀
  const arpMap: Record<number, number> = { 2: 2, 6: 1, 10: 3, 14: 2 };
  const ai = arpMap[s];
  if (ai !== undefined) {
    pluck(layer, layer.bus, t, c.arp[ai] + 12, 0.042, {
      type: 'synth',
      decay: 0.2,
      bright: 1.15,
      pan: s === 6 || s === 14 ? 0.22 : -0.22,
    });
  }
}

// ---------------------------------------------------------------------------
//  forge：稳定而有张力的手鼓/太鼓律动 + 脉冲贝斯 + 暖垫（94 BPM 十六分网格）
// ---------------------------------------------------------------------------
function playForge(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = FORGE_PROG[idx];
  const c = CH[name];
  const root = rootDrive(name);
  const barDur = layer.barDur;
  const sd = layer.stepDur;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.82, 0.11, {
      tone: 'warm',
      attack: 0.55,
      release: 1.15,
      cutoff: 850,
    });
    bass(layer, layer.bus, t, root, barDur * 0.9, 0.16, {
      tone: 'drone',
      attack: 0.45,
      release: 0.9,
      cutoff: 165,
    });
    if (idx === 0 || idx === 4) {
      timpani(layer, layer.bus, t, root + 12, 0.22, { decay: 1.0 });
      cymbal(layer, layer.bus, t, 0.055, { decay: 1.2 });
    }
  }

  // 太鼓低音（稳定重心）
  if (s === 0) taiko(layer, layer.bus, t, 0.36, { pitch: 66, decay: 0.5, skin: 0.9 });
  if (s === 8) taiko(layer, layer.bus, t, 0.29, { pitch: 64, decay: 0.46, skin: 0.9 });
  if (s === 14 && idx % 2 === 1) taiko(layer, layer.bus, t, 0.16, { pitch: 70, decay: 0.3, skin: 0.8 });

  // 中音手鼓错落
  if (s === 3) taiko(layer, layer.bus, t, 0.17, { pitch: 126, decay: 0.22, skin: 1.15, pan: -0.22 });
  if (s === 6 && idx % 2 === 0) taiko(layer, layer.bus, t, 0.18, { pitch: 118, decay: 0.2, skin: 1.15, pan: 0.2 });
  if (s === 11) taiko(layer, layer.bus, t, 0.16, { pitch: 132, decay: 0.2, skin: 1.1, pan: 0.15 });
  // 每 4 小节末尾的小通鼓过门（第 13 步起）
  if (s === 13 && idx % 4 === 3) {
    tom(layer, layer.bus, t, 0.15, 142, { pan: -0.1 });
    tom(layer, layer.bus, t + sd * 0.5, 0.17, 120, { pan: 0.15 });
    tom(layer, layer.bus, t + sd, 0.19, 104, { pan: 0 });
  }
  if (s === 15 && idx % 4 === 3) taiko(layer, layer.bus, t, 0.22, { pitch: 90, decay: 0.3, skin: 0.9 });

  // 沙锤
  if (s % 2 === 0) shaker(layer, layer.bus, t, s % 4 === 0 ? 0.042 : 0.032, { pan: -0.15 });
  if (s % 2 === 1 && s % 4 === 3) shaker(layer, layer.bus, t, 0.018, { pan: 0.2 });
  if (s === 12) rim(layer, layer.bus, t, 0.045, { pitch: 980, pan: 0.25 });

  // 八分脉冲贝斯
  if (s % 2 === 0) {
    const acc = [0.85, 0.5, 0.68, 0.5, 0.8, 0.52, 0.6, 0.58][s / 2];
    const off = s === 10 ? 7 : s === 14 ? 12 : 0;
    bass(layer, layer.bus, t, root + off, sd * 0.95, 0.165 * acc, {
      tone: 'pulse',
      cutoff: 240,
      q: 2.0,
      release: 0.06,
    });
  }

  // 铁砧点缀
  if (idx === 3 && s === 10) anvil(layer, layer.bus, t, 74, 0.06, { decay: 1.6, pan: 0.25 });
  if (idx === 7 && s === 4) anvil(layer, layer.bus, t, 69, 0.06, { decay: 1.6, pan: -0.25 });
}

// ---------------------------------------------------------------------------
//  round2：更轻快巧妙——木鱼/沙锤/轻拨贝斯 + 马林巴琶音（106 BPM 十六分网格）
// ---------------------------------------------------------------------------
function playRound2(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = ROUND2_PROG[idx];
  const c = CH[name];
  const root = rootDrive(name);
  const barDur = layer.barDur;
  const sd = layer.stepDur;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.82, 0.075, {
      tone: 'warm',
      attack: 0.25,
      release: 0.7,
      cutoff: 1200,
    });
    bass(layer, layer.bus, t, root, barDur * 0.85, 0.1, {
      tone: 'drone',
      attack: 0.3,
      release: 0.7,
      cutoff: 150,
    });
    if (idx === 0 || idx === 4) {
      for (const m of c.stab.slice(0, 2)) {
        brass(layer, layer.bus, t, m, 0.5, 0.045, {
          bright: 0.7,
          attack: 0.05,
          release: 0.2,
          pan: (m - 61) * 0.04,
        });
      }
    }
  }

  // 轻底鼓
  if (s === 0) kick(layer, layer.bus, t, 0.28, { pitch: 50, decay: 0.22 });
  if (s === 8) kick(layer, layer.bus, t, 0.22, { pitch: 50, decay: 0.2 });
  if (s === 10 && idx % 2 === 1) kick(layer, layer.bus, t, 0.16, { pitch: 48, decay: 0.16 });

  // 沙锤铺底
  if (s % 2 === 0) shaker(layer, layer.bus, t, s % 4 === 0 ? 0.055 : 0.036, { pan: s % 8 === 0 ? -0.2 : 0.2 });
  if (s % 2 === 1) shaker(layer, layer.bus, t, 0.018, { pan: s % 4 === 1 ? -0.25 : 0.25 });

  // 轻刷（替代军鼓）
  if (s === 4 || s === 12) snare(layer, layer.bus, t, 0.07, { decay: 0.12, crisp: 0.65 });

  // 木鱼/边击错落
  if (s === 3) rim(layer, layer.bus, t, 0.095, { pitch: 1120, pan: 0.22 });
  if (s === 6) rim(layer, layer.bus, t, 0.11, { pitch: 880, pan: -0.25 });
  if (s === 11) rim(layer, layer.bus, t, 0.085, { pitch: 1250, pan: 0.28 });
  if (s === 14) rim(layer, layer.bus, t, 0.1, { pitch: 940, pan: -0.2 });
  if (s === 7 && idx % 4 === 2) tick(layer, layer.bus, t, 0.035, { pitch: 2400, pan: 0.3 });

  // 拨奏贝斯律动
  const bassHits: Record<number, [number, number]> = {
    0: [0, 0.9],
    3: [0, 0.55],
    6: [7, 0.62],
    8: [0, 0.85],
    11: [12, 0.55],
    14: [7, 0.5],
  };
  const bh = bassHits[s];
  if (bh) {
    bass(layer, layer.bus, t, root + bh[0], sd, 0.2 * bh[1], {
      tone: 'pluck',
      cutoff: 260,
      q: 1.6,
      release: 0.18,
    });
  }

  // 马林巴/卡林巴式轻琶音（八分音符，带空拍）
  const arpPattern = [0, -1, 2, -1, 1, -1, 3, -1, 2, -1, 4, -1, 3, -1, 2, -1];
  const ai = arpPattern[s];
  if (ai >= 0 && !(idx === 7 && s >= 12)) {
    mallet(layer, layer.bus, t, c.arp[ai] + 12, s % 4 === 0 ? 0.062 : 0.048, {
      decay: 0.42,
      bright: 0.95,
      pan: s % 4 === 0 ? -0.2 : 0.22,
    });
  }

  // 竖琴式对答
  if ((idx === 3 || idx === 7) && (s === 5 || s === 13)) {
    pluck(layer, layer.bus, t, c.arp[s === 5 ? 3 : 2] + 12, 0.045, {
      type: 'harp',
      decay: 0.3,
      pan: 0.15,
    });
  }
}

// ---------------------------------------------------------------------------
//  reveal：神秘上升——滚奏 + 铜管短动机 + 镲片渐强 + 高音铃（96 BPM 十六分网格）
// ---------------------------------------------------------------------------
function playReveal(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = REVEAL_PROG[idx];
  const c = CH[name];
  const root = rootLow(name);
  const barDur = layer.barDur;
  const sd = layer.stepDur;
  const section = idx >= 4;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.86, section ? 0.145 : 0.12, {
      tone: 'dark',
      attack: 0.7,
      release: 1.2,
      cutoff: section ? 820 : 620,
    });
    pad(layer, layer.bus, t, [c.arp[2] + 12, c.arp[3] + 12], barDur * 0.8, section ? 0.045 : 0.032, {
      tone: 'strings',
      attack: 1.0,
      release: 1.3,
      cutoff: 1800,
    });
    bass(layer, layer.bus, t, root, barDur * 0.9, 0.19, {
      tone: 'drone',
      attack: 0.45,
      release: 1.0,
      cutoff: 170,
    });

    // 号角式短动机：每小节头拍一个和弦，后半段中拍再补一个
    for (const m of c.stab) {
      brass(layer, layer.bus, t, m, section ? 0.7 : 0.55, section ? 0.085 : 0.07, {
        bright: 0.8,
        attack: 0.06,
        release: 0.24,
        pan: (m - 63) * 0.03,
      });
    }
    if (section) {
      for (const m of c.stab) {
        brass(layer, layer.bus, t + barDur * 0.5, m, 0.38, 0.06, {
          bright: 0.85,
          attack: 0.05,
          release: 0.18,
        });
      }
    }

    // 定音鼓 / 滚奏 / 镲片渐强 / 上升噪音
    if (idx === 0 || idx === 4) timpani(layer, layer.bus, t, root + 12, 0.25, { decay: 1.1 });
    if (idx === 3 || idx === 7) {
      // 后半小节的定音鼓滚奏，渐强
      const half = barDur * 0.5;
      for (let i = 0; i < 8; i++) {
        const at = t + half + i * (half / 8);
        timpani(layer, layer.bus, at, root + 12, 0.06 + i * 0.021, { decay: 0.36, pan: -0.12 + i * 0.03 });
      }
      cymbal(layer, layer.bus, t + barDur, 0.105, { swell: barDur * 0.9, decay: 1.35 });
      if (idx === 7) riser(layer, layer.bus, t + barDur * 0.15, barDur * 0.8, 0.075, { pan: 0 });
    } else {
      cymbal(layer, layer.bus, t, 0.07, { decay: 1.4 });
    }

    // 高音神秘铃
    if (idx % 2 === 0) bell(layer, layer.bus, t, c.arp[3] + 12, 0.05, { decay: 2.2, pan: 0.2 });
  }

  // 神秘铃/拨弦动机
  if (idx % 2 === 0) {
    if (s === 4) bell(layer, layer.bus, t, c.arp[2] + 12, 0.038, { decay: 1.7, pan: -0.22 });
    if (s === 10) bell(layer, layer.bus, t, c.arp[1] + 12, 0.032, { decay: 1.6, pan: 0.22 });
  } else {
    if (s === 2) bell(layer, layer.bus, t, c.arp[3] + 12, 0.034, { decay: 1.6, pan: 0.18 });
    if (s === 8) bell(layer, layer.bus, t, c.arp[2] + 12, 0.038, { decay: 1.7, pan: -0.18 });
  }

  // 后半段加入上行的马林巴/木琴琶音，制造“逐渐揭晓”的推进
  if (section && s % 2 === 0 && !(idx === 7 && s >= 12)) {
    const seq = [0, 2, 1, 3, 2, 4, 3, 2];
    mallet(layer, layer.bus, t, c.arp[seq[s / 2]] + 12, 0.033, {
      decay: 0.3,
      bright: 1.0,
      pan: s % 4 === 0 ? -0.2 : 0.2,
    });
  }

  // 后半段的轻低鼓，托住推进
  if (section && s === 8) {
    taiko(layer, layer.bus, t, 0.14, { pitch: 64, decay: 0.35, skin: 0.85 });
  }
  if (section && s === 0) {
    taiko(layer, layer.bus, t, 0.18, { pitch: 62, decay: 0.4, skin: 0.85 });
  }
  void sd;
}

// ---------------------------------------------------------------------------
//  finalForge：更宏大——弦乐/合唱铺底 + 圆号长音 + 太鼓组 + 铁砧（90 BPM 十六分网格）
// ---------------------------------------------------------------------------
function playFinalForge(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = FINALFORGE_PROG[idx];
  const c = CH[name];
  const root = rootDrive(name);
  const barDur = layer.barDur;
  const sd = layer.stepDur;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.88, 0.125, {
      tone: 'strings',
      attack: 0.4,
      release: 1.2,
      cutoff: 1500,
    });
    pad(layer, layer.bus, t, [c.arp[2] + 12, c.arp[3] + 12], barDur * 0.82, 0.038, {
      tone: 'choir',
      attack: 0.8,
      release: 1.3,
      cutoff: 1700,
    });
    bass(layer, layer.bus, t, root, barDur * 0.9, 0.17, {
      tone: 'drone',
      attack: 0.4,
      release: 1.0,
      cutoff: 160,
    });
    // 圆号长音和弦
    for (const m of c.stab) {
      brass(layer, layer.bus, t, m, barDur * 0.78, 0.068, {
        bright: 0.72,
        attack: 0.1,
        release: 0.35,
        pan: (m - 63) * 0.03,
      });
    }
    brass(layer, layer.bus, t, root + 12, barDur * 0.8, 0.06, {
      bright: 0.6,
      attack: 0.12,
      release: 0.35,
    });
    // 后半段的高音号角旋律
    if (idx >= 4) {
      const highLine = [81, 74, 74, 76];
      brass(layer, layer.bus, t, highLine[idx - 4], barDur * 0.78, 0.058, {
        bright: 1.0,
        attack: 0.08,
        release: 0.3,
        pan: 0.1,
      });
    }
    if (idx === 0 || idx === 4) {
      timpani(layer, layer.bus, t, root + 12, 0.3, { decay: 1.1 });
      cymbal(layer, layer.bus, t, 0.13, { decay: 1.9 });
      kick(layer, layer.bus, t, 0.34, { pitch: 52, decay: 0.42 });
      taiko(layer, layer.bus, t, 0.4, { pitch: 62, decay: 0.55, skin: 0.95 });
    }
  }

  // 太鼓组
  if (s === 0 && idx !== 0 && idx !== 4) taiko(layer, layer.bus, t, 0.36, { pitch: 62, decay: 0.52, skin: 0.95 });
  if (s === 8) taiko(layer, layer.bus, t, 0.3, { pitch: 64, decay: 0.46, skin: 0.9 });
  if (s === 3) taiko(layer, layer.bus, t, 0.2, { pitch: 118, decay: 0.24, skin: 1.15, pan: -0.22 });
  if (s === 6) taiko(layer, layer.bus, t, 0.22, { pitch: 110, decay: 0.24, skin: 1.15, pan: 0.22 });
  if (s === 10) tom(layer, layer.bus, t, 0.18, 140, { pan: -0.15 });
  if (s === 11) taiko(layer, layer.bus, t, 0.2, { pitch: 104, decay: 0.26, skin: 1.05, pan: 0.15 });
  if (s === 13) tom(layer, layer.bus, t, 0.17, 128, { pan: 0.2 });
  if (s === 14) taiko(layer, layer.bus, t, 0.26, { pitch: 76, decay: 0.36, skin: 0.9 });

  // 军鼓 / 沙锤 / 重拍
  if (s === 4 || s === 12) snare(layer, layer.bus, t, s === 12 ? 0.15 : 0.13, { decay: 0.13 });
  if ((idx === 3 || idx === 7) && s >= 12) {
    snare(layer, layer.bus, t, (0.08 + (s - 12) * 0.03) * (idx === 7 ? 1.25 : 1), { decay: 0.08, crisp: 1.1 });
  }
  // 第 8 小节末：定音鼓 + 军鼓渐强滚奏
  if (idx === 7 && s >= 8) {
    timpani(layer, layer.bus, t, root + 12, 0.045 + ((s - 8) / 7) * 0.16, { decay: 0.32 });
  }
  if (s % 2 === 0) shaker(layer, layer.bus, t, s % 4 === 0 ? 0.042 : 0.032, { pan: 0.15 });
  if (s % 2 === 1 && s % 4 === 3) shaker(layer, layer.bus, t, 0.018, { pan: -0.2 });

  // 八分脉冲贝斯
  if (s % 2 === 0) {
    const acc = [0.9, 0.5, 0.68, 0.5, 0.82, 0.52, 0.62, 0.58][s / 2];
    const off = s === 10 ? 7 : s === 14 ? 12 : 0;
    bass(layer, layer.bus, t, root + off, sd * 0.95, 0.155 * acc, {
      tone: 'pulse',
      cutoff: 280,
      q: 2.2,
      release: 0.07,
    });
  }

  // 铁砧点缀
  if (idx === 2 && s === 12) anvil(layer, layer.bus, t, c.arp[2] + 12, 0.065, { decay: 1.8, pan: 0.25 });
  if (idx === 6 && s === 12) anvil(layer, layer.bus, t, c.arp[1] + 12, 0.06, { decay: 1.8, pan: -0.25 });
}

// ---------------------------------------------------------------------------
//  tests：紧张脉冲 + 逐级加强（随层年龄与 setTension 提升鼓/贝斯/混合度）
// ---------------------------------------------------------------------------
function playTests(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = TESTS_PROG[idx];
  const c = CH[name];
  const root = rootDrive(name);
  const barDur = layer.barDur;
  const sd = layer.stepDur;
  const T = layer.tension;
  // 随播放时长（0→12 小节）与外部 tension 共同升级
  const esc = clamp(0.28 + Math.min(1, bar / 12) * 0.4 + T * 0.32, 0, 1);

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.86, 0.065 + 0.04 * esc, {
      tone: 'strings',
      attack: 0.35,
      release: 0.7,
      cutoff: 900 + 700 * esc,
    });
    bass(layer, layer.bus, t, root, barDur * 0.9, 0.1 + 0.05 * esc, {
      tone: 'drone',
      attack: 0.3,
      release: 0.7,
      cutoff: 160,
    });
    pad(layer, layer.bus, t, [c.arp[3] + 12], barDur * 0.85, 0.022 + 0.028 * esc, {
      tone: 'choir',
      attack: 0.9,
      release: 0.9,
      cutoff: 2000,
    });
    if (idx === 0 || idx === 4) {
      timpani(layer, layer.bus, t, root + 12, 0.18 + 0.1 * esc, { decay: 0.8 });
    }
    if (idx === 7) {
      riser(layer, layer.bus, t + sd, barDur - sd * 1.2, 0.045 + 0.05 * esc, { pan: 0 });
    }
    if (idx % 2 === 0 && esc > 0.5) {
      bell(layer, layer.bus, t, c.arp[3] + 12, 0.028 * esc, { decay: 1.2, pan: 0.2 });
    }
  }

  // 紧张滴答：八分音符为基础，高 tension 时补十六分细分
  if (s % 2 === 0) {
    tick(layer, layer.bus, t, 0.028 + 0.03 * esc, { pitch: s % 4 === 0 ? 2300 : 1900, pan: s % 4 === 0 ? -0.18 : 0.18 });
  }
  if (esc > 0.55 && s % 2 === 1) {
    tick(layer, layer.bus, t, 0.014 + 0.012 * esc, { pitch: 2600, pan: 0 });
  }

  // 八分脉冲贝斯
  if (s % 2 === 0) {
    const acc = [0.9, 0.55, 0.72, 0.55, 0.85, 0.55, 0.68, 0.6][s / 2];
    const off = s === 10 ? 7 : s === 14 ? 12 : 0;
    bass(layer, layer.bus, t, root + off, sd * 0.95, (0.11 + 0.07 * esc) * acc, {
      tone: 'pulse',
      cutoff: 250,
      q: 2.0,
      release: 0.06,
    });
  }

  // 太鼓脉冲
  if (s === 0) taiko(layer, layer.bus, t, 0.24 + 0.1 * esc, { pitch: 66, decay: 0.4, skin: 0.85 });
  if (s === 8) taiko(layer, layer.bus, t, 0.18 + 0.08 * esc, { pitch: 64, decay: 0.36, skin: 0.85 });
  if (s === 6 && esc > 0.3) {
    taiko(layer, layer.bus, t, 0.04 + 0.12 * esc, { pitch: 120, decay: 0.2, skin: 1.1, pan: -0.2 });
  }
  if ((s === 11 || s === 14) && esc > 0.55) {
    taiko(layer, layer.bus, t, 0.03 + 0.1 * esc, { pitch: s === 14 ? 138 : 124, decay: 0.18, skin: 1.1, pan: 0.2 });
  }
  if (s % 2 === 0) shaker(layer, layer.bus, t, 0.02 + 0.02 * esc, { pan: 0.15 });

  // 第 3 / 7 小节末的军鼓渐强
  if ((idx === 3 || idx === 7) && s >= 12) {
    snare(layer, layer.bus, t, (0.05 + (s - 12) * 0.028) * (0.7 + 0.6 * esc), { decay: 0.075, crisp: 1.15 });
  }
}

// ---------------------------------------------------------------------------
//  judging：悬疑极简——时钟 tick + 低频心跳 + 暗色铺底；setTension 逐步增强
// ---------------------------------------------------------------------------
function playJudging(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = JUDGING_PROG[idx];
  const c = CH[name];
  const root = rootLow(name);
  const barDur = layer.barDur;
  const T = layer.tension;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad.slice(0, 3), barDur * 0.92, 0.095 + 0.035 * T, {
      tone: 'dark',
      attack: 0.9,
      release: 1.5,
      cutoff: 520 + 380 * T,
    });
    bass(layer, layer.bus, t, root, barDur * 0.95, 0.16, {
      tone: 'drone',
      attack: 0.5,
      release: 1.2,
      cutoff: 160,
    });
    // 高张力时增加一层颤动的弦乐高音
    if (T > 0.3) {
      pad(layer, layer.bus, t, [c.arp[3] + 12, c.arp[2] + 12], barDur * 0.9, 0.02 + 0.045 * T, {
        tone: 'strings',
        attack: 0.7,
        release: 1.1,
        cutoff: 1500 + 900 * T,
      });
    }
    // 稀疏的钟/钢琴单音
    if (bar % 2 === 0) bell(layer, layer.bus, t, c.arp[2] + 12, 0.042 + 0.02 * T, { decay: 2.4, pan: 0.2 });
    if (bar % 4 === 1) bell(layer, layer.bus, t, c.arp[1] + 12, 0.033, { decay: 2.2, pan: -0.2 });
  }

  // 时钟：每拍一次，1/3 拍高音，2/4 拍低音
  if (s % 4 === 0) {
    const high = s === 0 || s === 8;
    tick(layer, layer.bus, t, 0.062 + 0.02 * T, {
      pitch: (high ? 2050 : 1650) * rand(0.99, 1.01),
      pan: high ? -0.15 : 0.15,
    });
  }
  // 高张力：加入八分音符细分滴答
  if (T > 0.55 && s % 4 === 2) {
    tick(layer, layer.bus, t, 0.026 * (T - 0.35), { pitch: 2350, pan: 0.08 });
  }

  // 心跳：基础每两拍一次 lub-dub；T > 0.5 后每拍一次（加一份较弱的）
  if (s === 0 || s === 8) heartbeat(layer, layer.bus, t, 0.26 + 0.14 * T, { pitch: 54, gap: 0.19 });
  if (T > 0.5 && (s === 4 || s === 12)) {
    heartbeat(layer, layer.bus, t, 0.14 + 0.1 * T, { pitch: 52, gap: 0.17 });
  }

  // 极高张力时的暗色定音鼓
  if (T > 0.65 && (idx === 0 || idx === 4) && s === 0) {
    timpani(layer, layer.bus, t, root + 12, 0.08 + 0.12 * ((T - 0.65) / 0.35), { decay: 1.0 });
  }
}

// ---------------------------------------------------------------------------
//  finale：温暖中性的收束——柔和铺底 + 竖琴琶音 + 轻圆号（78 BPM 十六分网格）
// ---------------------------------------------------------------------------
function playFinale(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = FINALE_PROG[idx];
  const c = CH[name];
  const root = rootDrive(name);
  const barDur = layer.barDur;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.88, 0.115, {
      tone: 'warm',
      attack: 0.65,
      release: 1.1,
      cutoff: 1000,
    });
    pad(layer, layer.bus, t, [c.arp[2] + 12, c.arp[3] + 12], barDur * 0.82, 0.032, {
      tone: 'choir',
      attack: 0.9,
      release: 1.2,
      cutoff: 1700,
    });
    bass(layer, layer.bus, t, root, barDur * 0.9, 0.18, {
      tone: 'drone',
      attack: 0.4,
      release: 0.95,
      cutoff: 170,
    });
    // 每两小节一次的圆号长音
    if (idx % 2 === 0) {
      for (const m of c.stab.slice(0, 2)) {
        brass(layer, layer.bus, t, m, barDur * 1.7, 0.048, {
          bright: 0.7,
          attack: 0.2,
          release: 0.6,
          pan: (m - 61) * 0.04,
        });
      }
    }
    if (idx % 4 === 0) {
      timpani(layer, layer.bus, t, root + 12, 0.17, { decay: 1.0 });
      bell(layer, layer.bus, t, c.arp[2] + 12, 0.05, { decay: 2.4, pan: 0.15 });
    }
  }

  // 竖琴式八分音符琶音（第 8 小节末收住）
  if (s % 2 === 0 && !(idx === 7 && s >= 12)) {
    const arpPattern = [0, 1, 2, 3, 4, 3, 2, 1];
    const note = c.arp[arpPattern[s / 2]] + 12;
    pluck(layer, layer.bus, t, note, s % 8 === 0 ? 0.06 : 0.048, {
      type: 'harp',
      decay: 0.75,
      pan: (s / 2) % 2 === 0 ? -0.22 : 0.22,
    });
  }

  // 轻沙锤与稀疏低鼓
  if (s % 2 === 0) shaker(layer, layer.bus, t, s % 4 === 0 ? 0.028 : 0.02, { pan: 0.1 });
  if (idx % 4 === 0 && s === 8) taiko(layer, layer.bus, t, 0.18, { pitch: 62, decay: 0.45, skin: 0.85 });
  if (idx % 4 === 2 && s === 8) taiko(layer, layer.bus, t, 0.14, { pitch: 64, decay: 0.4, skin: 0.8 });
  if ((idx === 3 || idx === 7) && s === 14) tom(layer, layer.bus, t, 0.12, 108, { pan: 0.1 });
}

// ---------------------------------------------------------------------------
//  champion：D 大调胜利进行——号角旋律 + 亮垫 + 鼓组 + 铃/木琴闪光（104 BPM）
// ---------------------------------------------------------------------------
const CHAMP_MELODY: Record<number, Array<[number, number, number]>> = {
  0: [[0, 74, 2], [8, 69, 1], [12, 74, 1]],
  1: [[0, 78, 2], [8, 76, 1], [12, 74, 1]],
  2: [[0, 71, 2], [8, 74, 1], [12, 79, 1]],
  3: [[0, 76, 2], [8, 73, 1], [12, 76, 1]],
  4: [[0, 78, 2], [8, 74, 1], [12, 71, 1]],
  5: [[0, 74, 2], [8, 71, 1], [12, 74, 1]],
  6: [[0, 81, 2], [8, 78, 1], [12, 74, 1]],
  7: [[0, 76, 2], [8, 73, 1], [12, 76, 1]],
};

function playChampion(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 8;
  const name = CHAMPION_PROG[idx];
  const c = CH[name];
  const root = rootDrive(name);
  const barDur = layer.barDur;
  const sd = layer.stepDur;
  const beat = sd * 4;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.86, 0.115, {
      tone: 'bright',
      attack: 0.25,
      release: 0.9,
      cutoff: 2200,
    });
    pad(layer, layer.bus, t, [c.arp[2] + 12, c.arp[3] + 12], barDur * 0.82, 0.036, {
      tone: 'strings',
      attack: 0.5,
      release: 1.0,
      cutoff: 2200,
    });
    bass(layer, layer.bus, t, root, barDur * 0.88, 0.15, {
      tone: 'drone',
      attack: 0.25,
      release: 0.8,
      cutoff: 170,
    });
    // 号角根音+五度长音
    brass(layer, layer.bus, t, root + 12, barDur * 0.82, 0.06, { bright: 0.8, attack: 0.08, release: 0.3 });
    brass(layer, layer.bus, t, root + 19, barDur * 0.82, 0.05, { bright: 0.8, attack: 0.08, release: 0.3 });
    if (idx === 0 || idx === 4) {
      cymbal(layer, layer.bus, t, 0.13, { decay: 1.8 });
      timpani(layer, layer.bus, t, root + 12, 0.28, { decay: 1.0 });
      kick(layer, layer.bus, t, 0.3, { pitch: 54, decay: 0.35 });
    }
  }

  // 铜管号角旋律
  for (const [step, midi, beats] of CHAMP_MELODY[idx]) {
    if (s === step) {
      brass(layer, layer.bus, t, midi, beat * beats * 0.94, 0.075, {
        bright: 1.0,
        attack: 0.04,
        release: 0.2,
        pan: rand(-0.08, 0.08),
      });
    }
  }

  // 鼓组
  if (s === 0 || s === 8) kick(layer, layer.bus, t, s === 0 ? 0.4 : 0.33, { pitch: 52, decay: 0.3 });
  if (s === 6 || s === 14) kick(layer, layer.bus, t, 0.2, { pitch: 50, decay: 0.18 });
  if (s === 4 || s === 12) snare(layer, layer.bus, t, s === 12 ? 0.22 : 0.2, { decay: 0.13 });
  if (s === 15 && idx % 2 === 1) snare(layer, layer.bus, t, 0.09, { decay: 0.06, crisp: 1.3 });
  if (s % 2 === 0) hat(layer, layer.bus, t, s % 4 === 0 ? 0.075 : 0.055);
  if (s === 14) hat(layer, layer.bus, t, 0.075, { open: true });
  if (s % 2 === 1) shaker(layer, layer.bus, t, 0.026, { pan: 0.18 });

  // 八分脉冲贝斯
  if (s % 2 === 0) {
    const acc = [0.9, 0.55, 0.7, 0.52, 0.86, 0.55, 0.68, 0.58][s / 2];
    const off = s === 10 ? 7 : s === 14 ? 12 : 0;
    bass(layer, layer.bus, t, root + off, sd * 0.95, 0.19 * acc, {
      tone: 'pulse',
      cutoff: 300,
      q: 2.2,
      release: 0.07,
    });
  }

  // 明亮木琴琶音（前半段稀疏，后半段更密）
  if (s % 2 === 0 && (idx >= 4 || s % 4 === 2) && !(idx === 7 && s >= 12)) {
    const seq = [0, 2, 1, 3, 2, 4, 3, 2];
    mallet(layer, layer.bus, t, c.arp[seq[s / 2]] + 12, 0.036, {
      decay: 0.35,
      bright: 1.15,
      pan: s % 4 === 2 ? -0.22 : 0.22,
    });
  }

  // 第 3 / 7 小节末：军鼓 + 定音鼓滚奏填充
  if ((idx === 3 || idx === 7) && s >= 12) {
    snare(layer, layer.bus, t, 0.1 + (s - 12) * 0.035, { decay: 0.075, crisp: 1.15 });
    timpani(layer, layer.bus, t, root + 12, 0.08 + (s - 12) * 0.035, { decay: 0.3 });
  }
  if ((idx === 2 || idx === 6) && s === 12) anvil(layer, layer.bus, t, 86, 0.05, { decay: 1.4, pan: 0.25 });
}

// ---------------------------------------------------------------------------
//  defeat：低沉失落的 4 小节下行——Dm–C–Bb–A，缓慢低音 + 圆号下行 + 长铃（60 BPM）
// ---------------------------------------------------------------------------
function playDefeat(layer: MusicLayer, s: number, bar: number, t: number): void {
  const idx = bar % 4;
  const name = DEFEAT_PROG[idx];
  const c = CH[name];
  const root = DEFEAT_BASS[idx];
  const barDur = layer.barDur;

  if (s === 0) {
    pad(layer, layer.bus, t, c.pad, barDur * 0.86, 0.125, {
      tone: 'dark',
      attack: 1.0,
      release: 1.9,
      cutoff: 500,
    });
    bass(layer, layer.bus, t, root, barDur * 0.9, 0.2, {
      tone: 'drone',
      attack: 0.5,
      release: 1.4,
      cutoff: 150,
    });
    // 下行旋律（圆号/大提琴质感）
    brass(layer, layer.bus, t, DEFEAT_MELODY[idx], barDur * 0.78, 0.082, {
      bright: 0.6,
      attack: 0.22,
      release: 0.55,
      vibrato: true,
    });
    brass(layer, layer.bus, t, DEFEAT_MELODY[idx] - 12, barDur * 0.78, 0.045, {
      bright: 0.45,
      attack: 0.3,
      release: 0.55,
    });
    // 空灵高音长音
    pad(layer, layer.bus, t, [DEFEAT_MELODY[idx] + 12], barDur * 0.8, 0.018, {
      tone: 'choir',
      attack: 1.2,
      release: 1.4,
      cutoff: 1500,
    });
    // 远方的落寞钟声
    bell(layer, layer.bus, t + barDur * 0.5, DEFEAT_MELODY[idx] - 12, 0.04, { decay: 2.6, pan: 0.2 });
    if (idx === 0 || idx === 2) timpani(layer, layer.bus, t, root + 12, idx === 0 ? 0.22 : 0.13, { decay: 1.3 });
    if (idx === 0) cymbal(layer, layer.bus, t, 0.035, { decay: 2.2 });
  }

  // 极稀疏的竖琴低音
  if (s === 8) pluck(layer, layer.bus, t, root + 12, 0.06, { type: 'harp', decay: 1.2, pan: -0.15 });
  if (s === 8 && idx % 2 === 1) bell(layer, layer.bus, t, DEFEAT_MELODY[idx] - 5, 0.03, { decay: 2.4, pan: -0.2 });
}

// ===========================================================================
//  场景总谱表
// ===========================================================================

export type ScoreScene = Exclude<AudioScene, 'silent'>;

export const SCORES: Record<ScoreScene, LayerSpec> = {
  title: { bpm: 72, stepsPerBeat: 2, beatsPerBar: 4, reverbSend: 0.55, play: playTitle },
  cast: { bpm: 114, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.25, play: playCast },
  forge: { bpm: 94, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.28, play: playForge },
  round2: { bpm: 106, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.3, play: playRound2 },
  reveal: { bpm: 96, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.55, play: playReveal },
  finalForge: { bpm: 90, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.38, play: playFinalForge },
  tests: { bpm: 122, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.32, play: playTests },
  judging: { bpm: 76, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.55, play: playJudging },
  finale: { bpm: 78, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.5, play: playFinale },
  champion: { bpm: 104, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.36, play: playChampion },
  defeat: { bpm: 60, stepsPerBeat: 4, beatsPerBar: 4, reverbSend: 0.6, play: playDefeat },
};

// ===========================================================================
//  MusicPlayer：场景切换 + 交叉淡化 + 销毁
// ===========================================================================

export class MusicPlayer {
  private layers: MusicLayer[] = [];
  private scene: AudioScene = 'silent';
  private readonly ctx: AudioContext;
  private readonly bank: BufferBank;
  private readonly musicBus: AudioNode;
  private readonly reverbIn: AudioNode;
  private readonly getTension: () => number;

  constructor(
    ctx: AudioContext,
    bank: BufferBank,
    musicBus: AudioNode,
    reverbIn: AudioNode,
    getTension: () => number,
  ) {
    this.ctx = ctx;
    this.bank = bank;
    this.musicBus = musicBus;
    this.reverbIn = reverbIn;
    this.getTension = getTension;
  }

  get currentScene(): AudioScene {
    return this.scene;
  }

  /** 当前仍在维护的层数（1 个当前层 + 至多临时的淡出层，测试/诊断用） */
  get layerCount(): number {
    return this.layers.length;
  }

  /**
   * 切换配乐场景：旧层立刻停止调度并淡出（0.8s），新层从 0 淡入（0.75s）。
   * 若快速连续切换，更早的淡出层会被加速淡出，避免多层长期叠加。
   */
  setScene(scene: AudioScene, now: number): void {
    if (scene === this.scene) return;
    this.scene = scene;

    for (const layer of this.layers) {
      if (layer.retiring) layer.retire(now, 0.08);
      else layer.retire(now, MUSIC_CROSSFADE);
    }

    if (scene !== 'silent') {
      const spec = SCORES[scene];
      if (spec) {
        const layer = new MusicLayer(
          this.ctx,
          this.bank,
          this.reverbIn,
          this.musicBus,
          spec,
          now,
          this.getTension,
        );
        this.layers.push(layer);
      }
    }
  }

  /** 主调度器每次 tick 调用：只驱动当前（非 retiring）层 */
  tick(now: number): void {
    const horizon = now + MUSIC_LOOKAHEAD;
    for (const layer of this.layers) {
      if (!layer.retiring) layer.tick(now, horizon);
    }
    // 清理淡出结束的层
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i];
      if (layer.retiring && now >= layer.retireAt) {
        layer.dispose();
        this.layers.splice(i, 1);
      }
    }
  }

  /** 立即销毁全部层（引擎 dispose） */
  disposeAll(): void {
    for (const layer of this.layers) layer.dispose();
    this.layers.length = 0;
    this.scene = 'silent';
  }
}
