import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from './store';
import type {
  BladeResult,
  FinalResult,
  FinishStyle,
  GlowLevel,
  HandleLook,
  HandleResult,
  PatternTexture,
  RoundDraft,
  RoundId,
  Screen,
  ShotName,
  TestTargets,
  WeaponKind,
  WorldState,
} from './types';
import { getSteel, STEEL_MAP } from './data/steels';
import { FINISH_MAP, getFinish, getGuard, getHandle } from './data/materials';
import { getWeapon } from './data/weapons';

const DEFAULT_LOOK: HandleLook = {
  guardId: 'brass_guard',
  handleId: 'walnut',
  guardColor: '#c79a4a',
  handleColor: '#6b4630',
  finishStyle: 'wax',
};

export function patternLookFromTechs(
  steelId: string | undefined,
  forgeTechIds: string[] = [],
  heatTechIds: string[] = [],
): { patternTexture: PatternTexture; hasHamon: boolean; steelTint: string } {
  const steel = getSteel(steelId);
  const hasHamon = heatTechIds.includes('clayhamon');
  let patternTexture: PatternTexture = 'plain';
  if (hasHamon) patternTexture = 'hamon';
  else if (forgeTechIds.includes('twist')) patternTexture = 'twist';
  else if (forgeTechIds.includes('canister')) patternTexture = 'canister';
  else if (forgeTechIds.includes('folding')) patternTexture = 'fold';
  else if (steel.id === 'damascus_billet') patternTexture = 'damascus';
  else if (steel.id === 'mystery_canister') patternTexture = 'canister';
  return { patternTexture, hasHamon, steelTint: steel.swatch };
}

const GLOW_BY_SHOT: Record<ShotName, GlowLevel> = {
  title: 'warm',
  cast: 'warm',
  forge: 'warm',
  forgeStrike: 'hot',
  heat: 'hot',
  quench: 'critical',
  grind: 'warm',
  bench: 'cold',
  assembly: 'cold',
  weaponReveal: 'cold',
  finalForge: 'warm',
  finalStrike: 'hot',
  finalHeat: 'hot',
  finalGrind: 'warm',
  finalHandle: 'cold',
  finalPolish: 'cold',
  testStage: 'cold',
  testKill: 'cold',
  testStrength: 'cold',
  testSharpness: 'cold',
  judging: 'cold',
  victory: 'warm',
  defeat: 'cold',
};

export interface BuildWorldStateArgs {
  shot: ShotName;
  screen: Screen;
  round: RoundId;
  step: string;
  weaponId: WeaponKind;
  draft: RoundDraft;
  blade: BladeResult | null;
  handle: HandleResult | null;
  final: FinalResult | null;
  reduceMotion: boolean;
}

export function buildWorldState(args: BuildWorldStateArgs): WorldState {
  const { shot, screen, round, step, weaponId, draft, blade, handle, final, reduceMotion } = args;
  const weapon = getWeapon(weaponId);
  const isFinalStage = round === 3;
  const testTargets: TestTargets = {
    kill: weapon.tests.kill.targetKind as TestTargets['kill'],
    strength: weapon.tests.strength.targetKind as TestTargets['strength'],
    sharpness: weapon.tests.sharpness.targetKind as TestTargets['sharpness'],
  };

  // ---------- 花纹与钢色 ----------
  let bladeLook = patternLookFromTechs(undefined);
  if (isFinalStage) {
    if (final) {
      bladeLook = {
        patternTexture: final.look.patternTexture,
        hasHamon: final.look.hasHamon,
        steelTint: final.look.steelTint,
      };
    } else {
      const fallbackSteel = draft.steelId || weapon.idealSteelIds[0];
      bladeLook = patternLookFromTechs(fallbackSteel, draft.forgeTechIds, draft.heatTechIds);
    }
  } else if (round === 2) {
    if (blade) {
      bladeLook = {
        patternTexture: blade.patternTexture,
        hasHamon: blade.hasHamon,
        steelTint: blade.steelTint,
      };
    } else if (draft.steelId) {
      bladeLook = patternLookFromTechs(draft.steelId, draft.forgeTechIds, draft.heatTechIds);
    }
  } else {
    // 第一回合实时预览：花纹只采用已经“开工”的工艺
    bladeLook = patternLookFromTechs(draft.steelId || '1080', draft.forgeTechIds, draft.heatTechIds);
  }

  // ---------- 握柄与护手 ----------
  let look: HandleLook = DEFAULT_LOOK;
  let visible = false;

  if (round === 2) {
    if (handle) {
      look = handle.look;
    } else {
      const guard = getGuard(draft.guardId);
      const h = getHandle(draft.handleId);
      const finishStyle: FinishStyle = draft.finishId
        ? FINISH_MAP[draft.finishId]?.style || 'wax'
        : 'none';
      look = {
        guardId: guard.id,
        handleId: h.id,
        guardColor: guard.swatch,
        handleColor: h.swatch,
        finishStyle,
      };
    }
    visible = Boolean(draft.guardId || draft.handleId || handle);
  } else if (isFinalStage) {
    const pkgId = final?.handlePackageId ?? draft.handlePackageId;
    let pkg = pkgId ? weapon.handlePackages.find((p) => p.id === pkgId) : undefined;
    if (screen === 'weaponReveal' || screen === 'finalTests' || screen === 'finale' || screen === 'judging') {
      visible = true;
    } else if (screen === 'finalForge') {
      visible = Boolean(pkg) || step === 'handle' || step === 'refine';
    }
    if (!pkg && visible) pkg = weapon.handlePackages[0];
    if (final) {
      look = final.look.handle;
    } else if (pkg) {
      look = {
        guardId: pkg.id,
        handleId: pkg.id,
        guardColor: pkg.guardColor,
        handleColor: pkg.handleColor,
        finishStyle: pkg.finishStyle,
      };
    }
  }

  return {
    shot,
    weaponKind: isFinalStage ? weaponId : 'bowie',
    glow: GLOW_BY_SHOT[shot] || 'cold',
    bladeLook,
    handle: {
      visible,
      look,
    },
    testTargets,
    reduceMotion,
  };
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    onChange();
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else if (mq.removeListener) mq.removeListener(onChange);
    };
  }, []);
  return reduced;
}

/** 供 ForgeCanvas 使用：仅在真正影响 3D 世界的状态变化时生成新对象。 */
export function useWorldState(): WorldState {
  const shot = useGameStore((s) => s.shot);
  const screen = useGameStore((s) => s.screen);
  const round = useGameStore((s) => s.round);
  const step = useGameStore((s) => s.step);
  const weaponId = useGameStore((s) => s.episode?.weaponId ?? 'bowie');
  const draft = useGameStore((s) => s.draft);
  const blade = useGameStore((s) => s.blade);
  const handle = useGameStore((s) => s.handle);
  const final = useGameStore((s) => s.final);
  const reduceMotion = useReducedMotion();

  return useMemo(
    () =>
      buildWorldState({
        shot,
        screen,
        round,
        step,
        weaponId,
        draft,
        blade,
        handle,
        final,
        reduceMotion,
      }),
    [shot, screen, round, step, weaponId, draft, blade, handle, final, reduceMotion],
  );
}

/** 当前选手（玩家） */
export function usePlayer() {
  return useGameStore((s) => s.episode?.smiths.find((sm) => sm.isPlayer) ?? null);
}

/** 当前存活的 AI 对手 */
export function useAliveRivals() {
  return useGameStore((s) => s.episode?.smiths.filter((sm) => !sm.isPlayer && sm.alive) ?? []);
}

export function useWeapon() {
  const weaponId = useGameStore((s) => s.episode?.weaponId ?? 'bowie');
  return getWeapon(weaponId);
}

export function steelSwatch(steelId: string | undefined): string {
  return getSteel(steelId).swatch || STEEL_MAP['1080'].swatch;
}

export function finishLabel(finishId: string | undefined): string {
  return getFinish(finishId).name;
}
