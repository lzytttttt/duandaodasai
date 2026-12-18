// ============================================================================
//  锻刀大赛 · 炽刃 — 程序化音频模块入口
//  用法：
//    import { audio } from './audio';
//    audio.unlock();                       // 首次用户手势时调用
//    audio.setScene('forge');              // 可在 unlock 前调用
//    audio.play('hammerPerfect');          // 40 个 cue，全部实时合成
//    audio.setTension(0.7);                // judging / tests 等场景提升紧张度
//    audio.setMusicVolume(0.55); audio.setSfxVolume(0.8); audio.setMuted(false);
//    audio.dispose();                      // 页面卸载/热更新清理
// ============================================================================

import { AudioEngine } from './AudioEngine';

export { AudioEngine, DEFAULT_MUSIC_VOLUME, DEFAULT_SFX_VOLUME } from './AudioEngine';
export { AUDIO_CUES, AUDIO_SCENES } from './types';
export type {
  AudioCue,
  AudioEngineApi,
  AudioEngineState,
  AudioScene,
  PlayOptions,
} from './types';

/** 全局单例：模块加载时不创建 AudioContext，首次 unlock() 才懒创建 */
export const audio = new AudioEngine();

export default audio;
