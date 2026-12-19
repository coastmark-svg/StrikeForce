import { RotateCw, Shuffle, Volume2, VolumeX, Compass, ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { HudSnapshot, STARTING_MISSILES } from '../game/types';

interface GameHudProps {
  state: HudSnapshot;
  onSelectShip: (id: string) => void;
  onRotate: () => void;
  onAutoArrange: () => void;
  onRoll: () => void;
  onNewGame: () => void;
  onResetCamera: () => void;
  onToggleMute: () => void;
}

export function GameHud({
  state,
  onSelectShip,
  onRotate,
  onAutoArrange,
  onRoll,
  onNewGame,
  onResetCamera,
  onToggleMute,
}: GameHudProps) {
  const [collapsed, setCollapsed] = useState(false);

  const isSetup = state.phase === 'setup';
  const isBusy = state.phase === 'rolling' || state.phase === 'firing';
  const isGameOver = state.phase === 'victory' || state.phase === 'defeat';
  const canRoll = (state.phase === 'setup' || state.phase === 'combat') && state.missiles > 0;

  const accuracy =
    state.shots.length > 0 ? Math.round((state.totalHits / state.shots.length) * 100) : 0;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between">
      {/* Minimal Top Bar — clean single-line wordmark left, quiet tabular status right */}
      <header className="flex items-start justify-between gap-4 px-5 pt-4 sm:px-7 sm:pt-5">
        <h1
          className="pointer-events-auto text-3xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-4xl"
          style={{
            fontFamily: 'var(--font-display)',
            textShadow: '0 1px 14px rgba(255,255,255,0.65)',
          }}
        >
          Strike Force
        </h1>

        <div className="pointer-events-auto flex items-center gap-3 rounded-lg bg-[#0d1f2d]/92 px-3.5 py-2 text-slate-100 shadow-lg border border-white/10">
          <div className="flex items-center gap-3 text-xs sm:text-sm font-medium tabular-nums whitespace-nowrap">
            <span className="flex items-center gap-1.5">
              <span className="text-slate-400">Missiles</span>
              <span
                className={`font-mono font-semibold ${
                  state.missiles <= 1 ? 'text-rose-400' : 'text-amber-400'
                }`}
              >
                {state.missiles}
              </span>
              <span className="ml-0.5 flex items-center gap-1" aria-hidden="true">
                {Array.from({ length: Math.max(STARTING_MISSILES, state.missiles) }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-2.5 w-1.5 rounded-[1px] transition-colors ${
                      i < state.missiles ? 'bg-amber-400' : 'bg-white/15'
                    }`}
                  />
                ))}
              </span>
            </span>

            <span className="text-white/25" aria-hidden="true">
              ·
            </span>

            <span>
              <span className="text-slate-400">Sunk </span>
              <span className="font-mono font-semibold text-white">
                {state.shipsSunk}/{state.ships.length}
              </span>
            </span>

            <span className="hidden sm:inline text-white/25" aria-hidden="true">
              ·
            </span>

            <span className="hidden sm:inline">
              <span className="text-slate-400">Hits </span>
              <span className="font-mono font-semibold text-white">
                {state.totalHits}/{state.totalShipCells}
              </span>
            </span>
          </div>

          <span className="h-4 w-px bg-white/15" aria-hidden="true" />

          <button
            type="button"
            onClick={onResetCamera}
            aria-label="Reset camera view"
            title="Reset view"
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <Compass className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={state.muted ? 'Unmute audio' : 'Mute audio'}
            title={state.muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {state.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Brief floating notice message directly above dock (no pill box, crisp readable scrim) */}
      <div className="flex flex-col items-center px-4 pb-4 sm:pb-5">
        {state.notice && !isGameOver && (
          <div className="mb-2.5 rounded-md bg-[#0d1f2d]/88 px-3.5 py-1.5 text-xs sm:text-sm font-medium text-slate-100 shadow-md border border-white/10">
            {state.notice}
          </div>
        )}

        {/* Collapsible Unified Bottom Control Dock */}
        {!isGameOver && (
          <div className="pointer-events-auto flex flex-col items-center max-w-[96vw]">
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="mb-1 flex items-center gap-1 rounded-t-md bg-[#0d1f2d]/88 px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors border-x border-t border-white/10"
            >
              {collapsed ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>Show controls</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Hide controls</span>
                </>
              )}
            </button>

            {!collapsed && (
              <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl bg-[#0d1f2d]/94 px-4 py-3 text-slate-100 shadow-2xl border border-white/12 sm:flex-nowrap sm:gap-4">
                {isSetup ? (
                  <>
                    {/* Fleet selector strip */}
                    <div className="flex items-center gap-1.5" role="group" aria-label="Select ship">
                      {state.ships.map((ship) => {
                        const selected = state.selectedShipId === ship.id;
                        return (
                          <button
                            key={ship.id}
                            type="button"
                            onClick={() => onSelectShip(ship.id)}
                            className={`flex flex-col items-start rounded-lg px-2.5 py-1.5 text-left transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                              selected
                                ? 'bg-amber-500/20 text-white border border-amber-400/70'
                                : 'bg-white/5 text-slate-300 border border-transparent hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <span className="text-xs font-semibold leading-none">{ship.name}</span>
                            <span className="mt-1.5 flex items-center gap-1" aria-hidden="true">
                              {Array.from({ length: ship.length }).map((_, idx) => (
                                <span
                                  key={idx}
                                  className="h-1.5 w-2.5 rounded-[1px]"
                                  style={{ backgroundColor: ship.accentHex }}
                                />
                              ))}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <span className="hidden h-8 w-px bg-white/12 sm:block" aria-hidden="true" />

                    {/* Ship manipulation controls */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={onRotate}
                        disabled={!state.selectedShipId}
                        title="Rotate selected ship (R)"
                        className="flex h-10 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-xs font-medium text-slate-100 transition-colors hover:bg-white/15 disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>Rotate</span>
                      </button>

                      <button
                        type="button"
                        onClick={onAutoArrange}
                        title="Randomize ship placement"
                        className="flex h-10 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-xs font-medium text-slate-100 transition-colors hover:bg-white/15 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        <Shuffle className="h-3.5 w-3.5" />
                        <span>Shuffle</span>
                      </button>
                    </div>

                    <span className="hidden h-8 w-px bg-white/12 sm:block" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    {/* Compact Dice Coordinates & Recent Result Readout */}
                    <div className="flex items-center gap-4 px-1 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-[#efe9dc] font-mono text-lg font-bold text-[#0f2738] shadow-inner">
                          {state.diceX ?? '–'}
                        </div>
                        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-[#1f3242] font-mono text-lg font-bold text-amber-300 border border-amber-400/50 shadow-inner">
                          {state.diceY ?? '–'}
                        </div>
                      </div>

                      <div className="text-xs sm:text-sm tabular-nums">
                        <div className="font-semibold text-white">
                          {state.phase === 'rolling'
                            ? 'Rolling dice…'
                            : state.phase === 'firing'
                              ? 'Missile inbound…'
                              : state.lastShot
                                ? state.lastShot.result === 'sunk'
                                  ? `${state.lastShot.shipName} sunk`
                                  : state.lastShot.result === 'hit'
                                    ? `Hit (+1 missile)`
                                    : 'Miss'
                                : 'Ready'}
                        </div>
                        <div className="text-slate-400">
                          {state.shots.length} {state.shots.length === 1 ? 'shot' : 'shots'} fired
                        </div>
                      </div>
                    </div>

                    <span className="hidden h-8 w-px bg-white/12 sm:block" aria-hidden="true" />

                    <button
                      type="button"
                      onClick={onNewGame}
                      className="flex h-10 items-center rounded-lg bg-white/8 px-3.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/15 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      New Game
                    </button>
                  </>
                )}

                {/* Primary Roll Button */}
                <button
                  type="button"
                  onClick={onRoll}
                  disabled={!canRoll}
                  className="flex h-10 min-w-[104px] items-center justify-center rounded-lg bg-amber-500 px-6 text-sm font-bold text-[#0b1924] shadow-md transition-all hover:bg-amber-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-amber-500/40 disabled:text-[#0b1924]/70 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-white"
                >
                  {isBusy ? 'Firing…' : 'Roll'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* End-of-Game Overlay Card */}
      {isGameOver && (
        <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-[#07131d]/62 px-4">
          <div className="w-full max-w-sm rounded-xl bg-[#0d1f2d] p-7 text-slate-100 shadow-2xl border border-white/12">
            <h2
              className="text-4xl font-bold tracking-tight text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {state.phase === 'victory' ? 'Fleet Destroyed' : 'Out of Missiles'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-300">
              {state.phase === 'victory'
                ? 'Every vessel on the board has been sunk.'
                : `${state.shipsSunk} of ${state.ships.length} ships sunk before supplies ran dry.`}
            </p>

            <div className="mt-6 grid grid-cols-2 gap-y-4 gap-x-6 border-t border-white/10 pt-5 tabular-nums">
              <div>
                <div className="text-xs text-slate-400">Shots Fired</div>
                <div className="mt-0.5 font-mono text-xl font-semibold text-white">
                  {state.shots.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Hits</div>
                <div className="mt-0.5 font-mono text-xl font-semibold text-amber-400">
                  {state.totalHits}/{state.totalShipCells}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Accuracy</div>
                <div className="mt-0.5 font-mono text-xl font-semibold text-white">
                  {accuracy}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Best Hits</div>
                <div className="mt-0.5 font-mono text-xl font-semibold text-white">
                  {state.bestStats.bestHits}/{state.totalShipCells}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onNewGame}
              className="mt-7 h-11 w-full rounded-lg bg-amber-500 text-sm font-bold text-[#0b1924] transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-white"
            >
              Play Again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
