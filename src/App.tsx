/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { StrikeForceEngine } from './game/StrikeForceEngine';
import { HudSnapshot, STARTING_MISSILES, createDefaultFleet, loadBestStats } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'setup',
  missiles: STARTING_MISSILES,
  ships: createDefaultFleet(),
  selectedShipId: 'vanguard',
  shots: [],
  lastShot: null,
  diceX: null,
  diceY: null,
  totalShipCells: 12,
  totalHits: 0,
  shipsSunk: 0,
  muted: false,
  notice: null,
  bestStats: loadBestStats(),
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<StrikeForceEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    try {
      const engine = new StrikeForceEngine(el, (snapshot) => {
        setHud(snapshot);
      });
      engineRef.current = engine;
    } catch {
      setWebglError(true);
    }

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keyboard shortcuts: R to rotate, Space/Enter to roll
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const eng = engineRef.current;
      if (!eng) return;

      if (e.key === 'r' || e.key === 'R') {
        eng.rotateSelectedShip();
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        eng.rollAndFire();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelectShip = useCallback((id: string) => engineRef.current?.selectShip(id), []);
  const handleRotate = useCallback(() => engineRef.current?.rotateSelectedShip(), []);
  const handleAutoArrange = useCallback(() => engineRef.current?.autoArrangeFleet(), []);
  const handleRoll = useCallback(() => engineRef.current?.rollAndFire(), []);
  const handleNewGame = useCallback(() => engineRef.current?.newGame(), []);
  const handleResetCamera = useCallback(() => engineRef.current?.resetCamera(), []);
  const handleToggleMute = useCallback(() => engineRef.current?.toggleMute(), []);

  if (webglError) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#0d1f2d] p-6 text-center text-slate-100">
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>
          Strike Force
        </h1>
        <p className="mt-2 max-w-md text-sm text-slate-300">
          3D graphics could not be initialized in this browser. Enable WebGL hardware acceleration
          or try another browser to play.
        </p>
      </div>
    );
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#b6d6e6]">
      {/* Dedicated empty mount node isolated from React HUD re-renders */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      <GameHud
        state={hud}
        onSelectShip={handleSelectShip}
        onRotate={handleRotate}
        onAutoArrange={handleAutoArrange}
        onRoll={handleRoll}
        onNewGame={handleNewGame}
        onResetCamera={handleResetCamera}
        onToggleMute={handleToggleMute}
      />
    </main>
  );
}
