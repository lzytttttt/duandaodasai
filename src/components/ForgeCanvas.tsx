import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Flame } from 'lucide-react';
import { useWorldState } from '../game/selectors';
import { registerWorld } from '../game/worldBridge';
import type { ForgeWorldApi } from '../game/types';

export function ForgeCanvas() {
  const worldState = useWorldState();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<ForgeWorldApi | null>(null);
  const latestStateRef = useRef(worldState);
  latestStateRef.current = worldState;

  // 挂载 3D 世界（动态 import，世界初始化失败时降级为 CSS 背景，不影响游戏进行）
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let world: ForgeWorldApi | null = null;
    let timeout: number | null = null;

    (async () => {
      try {
        const mod = await import('../three/ForgeWorld');
        if (cancelled) return;
        const instance = new mod.ForgeWorld({
          container,
          onReady: () => {
            if (cancelled) return;
            setReady(true);
          },
        });
        world = instance;
        worldRef.current = instance;
        registerWorld(instance);
        instance.setState(latestStateRef.current);
        // 如果 WebGL 初始化较慢，先展示氛围背景，不阻塞游戏
        timeout = window.setTimeout(() => {
          if (!cancelled) setFailed((prev) => prev || false);
        }, 12000);
      } catch (err) {
        console.error('[ForgeCanvas] 3D 场景加载失败，已切换到氛围降级背景。', err);
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      if (timeout !== null) window.clearTimeout(timeout);
      registerWorld(null);
      worldRef.current = null;
      try {
        world?.dispose();
      } catch (err) {
        console.warn('[ForgeCanvas] dispose failed', err);
      }
    };
  }, []);

  useEffect(() => {
    if (!worldRef.current) return;
    try {
      worldRef.current.setState(worldState);
    } catch (err) {
      console.warn('[ForgeCanvas] setState failed', err);
    }
  }, [worldState]);

  return (
    <div
      className={clsx('forge-stage', ready && 'is-ready', failed && 'is-fallback')}
      aria-hidden="true"
    >
      <div className="forge-stage__backdrop" />
      <div className="forge-canvas" ref={containerRef} />
      <div className="forge-stage__grade" />
      <div className="forge-stage__grain" />
      <div className="forge-stage__vignette" />
      {!ready && !failed && (
        <div className="forge-loader">
          <span className="forge-loader__icon">
            <Flame size={22} />
          </span>
          <span className="forge-loader__title">正在点燃炉火</span>
          <span className="forge-loader__sub">LOADING THE FORGE…</span>
        </div>
      )}
    </div>
  );
}
