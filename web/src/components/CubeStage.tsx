'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import RubiksCube3D from './RubiksCube3D';
import ThemeToggle from './ThemeToggle';
import { applyMove, createSolvedState, generateScramble, isSolved, type CubeState } from '@/lib/cubeState';
import { inverseMove } from '@/lib/faceTurn';
import { twoPhaseSolver } from '@/lib/twoPhaseSolver';
import { useReducedMotion } from '@/lib/useReducedMotion';

// Two-phase solves any depth in about the same time, so the scramble can be a real one.
const SCRAMBLE_LENGTH = 20;
const MOVE_MS = { scramble: 140, turn: 200, solution: 300 } as const;
const FIRST_SCRAMBLE_DELAY_MS = 600;
// Past this a notation row keeps only the latest moves, so it never pushes the buttons off screen.
const MAX_SHOWN = 24;

/** A move on its way onto the cube. `dir` -1 takes a move back off; `pop` also drops it from the scramble. */
interface Anim {
  move: string;
  dir: 1 | -1;
  pop?: boolean;
}

const FACES = [['U', 'Up'], ['D', 'Down'], ['L', 'Left'], ['R', 'Right'], ['F', 'Front'], ['B', 'Back']] as const;
// Row by row: clockwise, anticlockwise, half turn, so each column is one face.
const PAD = (['', "'", '2'] as const).flatMap((suffix) =>
  FACES.map(([f, name]) => ({
    move: f + suffix,
    title: `${name} face, ${suffix === '' ? 'clockwise' : suffix === "'" ? 'anticlockwise' : 'half turn'}`,
  }))
);

const ICON = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, 'aria-hidden': true } as const;

/** One line of notation, with the moves already on the cube dimmed and the next one marked. */
function Notation({ moves, at, active }: { moves: string[]; at: number; active: boolean }) {
  const from = Math.max(0, moves.length - MAX_SHOWN);
  return (
    <span className="flex flex-wrap gap-x-[0.55em] gap-y-0.5" aria-hidden>
      {from > 0 && <span style={{ color: 'var(--muted)' }}>…</span>}
      {moves.slice(from).map((m, i) => (
        <span
          key={from + i}
          className={clsx(
            'inline-block min-w-[2ch] px-[0.1em] rounded-[2px] transition-colors',
            active && from + i < at && 'opacity-45',
            active && from + i === at && 'key-down'
          )}
        >
          {m}
        </span>
      ))}
    </span>
  );
}

/**
 * The landing page: one full-bleed cube you can turn, a readout of what it is
 * doing, and two ways on: solve the cube on screen in place, or go and enter
 * your own.
 */
export default function CubeStage() {
  const reduced = useReducedMotion();
  const [cube, setCube] = useState<CubeState>(createSolvedState);
  // The moves from solved to where the solution starts (or to the cube now, if there is no solution).
  const [scramble, setScramble] = useState<string[]>([]);
  const [solution, setSolution] = useState<string[] | null>(null);
  // How many moves of the playing line (the solution if there is one) are on the cube.
  const [cursor, setCursor] = useState(0);
  const [anim, setAnim] = useState<Anim | null>(null);
  const [playing, setPlaying] = useState(true);
  const [moveMs, setMoveMs] = useState<number>(MOVE_MS.scramble);
  const [thinking, setThinking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  // Once a sticker drag has worked, the hint has done its job.
  const [turned, setTurned] = useState(false);
  // The move pad: every face turn as a key, for anyone who would rather tap than drag.
  const [padOpen, setPadOpen] = useState(false);

  const line = solution ?? scramble;
  const pending = cursor < line.length;
  const busy = (playing && pending) || thinking || anim !== null;
  const solved = isSolved(cube);
  const canUndo = !solution && cursor > 0 && !busy;
  // The moves from solved to the cube as it is now.
  const history = solution ? [...scramble, ...solution.slice(0, cursor)] : scramble.slice(0, cursor);

  function play(moves: string[], ms: number, asSolution: boolean) {
    if (asSolution) setSolution(moves);
    else { setScramble(moves); setSolution(null); }
    setCursor(0);
    setMoveMs(ms);
    setPlaying(true);
  }

  // Start the table build now so it is done by the time anyone presses Solve,
  // and scramble on arrival: the page's one unprompted motion.
  useEffect(() => {
    twoPhaseSolver.warmUp();
    const t = setTimeout(() => play(generateScramble(SCRAMBLE_LENGTH).moves, MOVE_MS.scramble, false), FIRST_SCRAMBLE_DELAY_MS);
    return () => clearTimeout(t);
  }, []);

  // Put `next` on the cube: animated, or at once when the OS asks for less motion.
  const run = useCallback((next: Anim) => {
    if (!reduced) { setAnim(next); return; }
    setCube((c) => applyMove(c, next.move));
    setCursor((i) => i + next.dir);
    if (next.pop) setScramble((s) => s.slice(0, -1));
  }, [reduced]);

  // Feed queued moves to the cube one at a time. `anim` drops to null between
  // turns so two identical moves in a row still each animate.
  useEffect(() => {
    if (!playing || !pending || anim) return;
    if (reduced) {
      setCube((c) => line.slice(cursor).reduce(applyMove, c));
      setCursor(line.length);
      return;
    }
    const t = setTimeout(() => setAnim({ move: line[cursor], dir: 1 }), 30);
    return () => clearTimeout(t);
  }, [playing, pending, anim, reduced, line, cursor]);

  function onMoveComplete() {
    if (!anim) return;
    setCube((c) => applyMove(c, anim.move));
    setCursor((i) => i + anim.dir);
    if (anim.pop) setScramble((s) => s.slice(0, -1));
    setAnim(null);
  }

  const stepBack = useCallback(() => {
    if (anim || thinking || cursor === 0) return;
    setPlaying(false);
    setMoveMs(MOVE_MS.turn);
    run({ move: inverseMove(line[cursor - 1]), dir: -1 });
  }, [anim, thinking, cursor, line, run]);

  const stepForward = useCallback(() => {
    if (anim || thinking || !pending) return;
    setPlaying(false);
    setMoveMs(MOVE_MS.turn);
    run({ move: line[cursor], dir: 1 });
  }, [anim, thinking, pending, line, cursor, run]);

  const undo = useCallback(() => {
    if (!canUndo) return;
    setMoveMs(MOVE_MS.turn);
    run({ move: inverseMove(scramble[cursor - 1]), dir: -1, pop: true });
  }, [canUndo, scramble, cursor, run]);

  // Arrow keys step through a solution, Space plays or pauses it, Ctrl+Z takes back a turn.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { undo(); e.preventDefault(); return; }
      if (!solution || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === ' ' && target?.closest('button, a')) return;
      if (e.key === 'ArrowLeft') stepBack();
      else if (e.key === 'ArrowRight') stepForward();
      else if (e.key === ' ') { if (pending) setPlaying((p) => !p); }
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [solution, pending, undo, stepBack, stepForward]);

  /**
   * Add a move the visitor made. Idle, it starts at once: a drag's layer is
   * already part-turned and must carry straight on. While moves are playing, a
   * key press queues behind them, but a drag is refused (false) and springs back.
   */
  function addMove(move: string, fromDrag: boolean): boolean {
    if (thinking || (solution && busy) || (fromDrag && busy)) return false;
    setNote(null);
    setMoveMs(MOVE_MS.turn);
    setPlaying(true);
    if (!solution) {
      setScramble((s) => [...s, move]);
    } else {
      // Turning mid-solution: the readout should still say how the cube got here.
      // From solved, the history cancels out, so a turn starts a fresh scramble.
      const before = solved ? [] : history;
      setScramble([...before, move]);
      setSolution(null);
      setCursor(before.length);
    }
    if (!busy) run({ move, dir: 1 });
    return true;
  }

  function onFaceTurn(move: string) {
    const took = addMove(move, true);
    if (took) setTurned(true);
    return took;
  }

  async function solve() {
    if (busy || solved) return;
    setThinking(true);
    setNote(twoPhaseSolver.getStatus() === 'ready' ? 'Solving' : 'Building the solver tables, about two seconds');
    try {
      const { moves, solveMs } = await twoPhaseSolver.solve(cube);
      // The scramble row keeps how the cube got here, even from a paused solution.
      setScramble(history);
      play(moves, MOVE_MS.solution, true);
      setNote(`${moves.length} moves, found in ${Math.round(solveMs)} ms`);
    } catch (e) {
      setNote(e instanceof Error ? `${e.message}. Reload the page to try again.` : 'The solver stopped. Reload the page to try again.');
    } finally {
      setThinking(false);
    }
  }

  function scrambleAgain() {
    if (busy) return;
    setNote(null);
    play(generateScramble(SCRAMBLE_LENGTH).moves, MOVE_MS.scramble, false);
  }

  const offerScramble = solved && !pending;
  const pad = (i: number) => String(i).padStart(2, '0');
  const phase = solution
    ? (pending ? (playing ? 'solving' : 'paused') : 'solved')
    : pending ? 'scrambling' : solved ? 'solved' : 'scrambled';

  return (
    <main className="relative h-[100svh] min-h-[560px] overflow-hidden" onPointerDown={() => setTouched(true)}>
      {/* Text never catches drags; only the cube, links and buttons take the pointer. */}
      <div className="pointer-events-none absolute inset-0 flex flex-col px-4 py-4 sm:px-8 sm:py-6 lg:px-12">
        {/* Above the canvas, which in landscape spans the full height behind the nav. */}
        <header className="relative z-10 flex items-center gap-4">
          <Link href="/" className="pointer-events-auto flex items-center gap-3">
            <span aria-hidden className="colorbar h-3 w-9 rounded-[2px]" style={{ boxShadow: 'inset 0 0 0 1px var(--rule-strong)' }} />
            <span className="mono font-bold text-base sm:text-lg text-fg">Kubrick</span>
          </Link>
          <nav className="ml-auto flex items-center gap-4 sm:gap-7 mono text-sm">
            <a
              href="https://github.com/UditUchiha/Rubic_Cube_Solver"
              className="pointer-events-auto underline-offset-4 hover:underline hover:text-fg"
              style={{ color: 'var(--muted)' }}
            >
              Source
            </a>
            <span className="pointer-events-auto"><ThemeToggle /></span>
          </nav>
        </header>

        <div className="stage-intro">
          <h1 className="stage-headline mono font-bold text-fg">Turn it. Kubrick will turn it back.</h1>
          <p
            className={clsx('mt-3 sm:mt-4 max-w-[34ch] text-sm sm:text-base leading-relaxed transition-opacity duration-500', turned && 'opacity-0', padOpen && 'hidden')}
            style={{ color: 'var(--muted)' }}
          >
            Drag a sticker to turn its face. Drag anywhere else to spin the cube.
          </p>
        </div>

        <div
          className="stage-canvas pointer-events-auto"
          // A mouse heading for the cube means someone is about to aim at a sticker: stop the spin.
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setTouched(true); }}
        >
          <RubiksCube3D
            fill
            interactive
            zoom={0.95}
            autoRotate={!reduced && !touched}
            autoRotateSpeed={9}
            state={cube}
            move={anim?.move ?? null}
            animDuration={moveMs}
            onMoveComplete={onMoveComplete}
            onFaceTurn={onFaceTurn}
          />
        </div>

        <div className="relative z-10 stage-readout">
          {padOpen && (
            <div role="group" aria-label="Face turns" className="pointer-events-auto mb-2 grid grid-cols-6 gap-1">
              {PAD.map(({ move, title }) => (
                <button
                  key={move}
                  type="button"
                  onClick={() => addMove(move, false)}
                  disabled={thinking || (!!solution && busy)}
                  title={title}
                  aria-label={title}
                  className="key mono h-8 sm:h-9 text-xs sm:text-sm"
                >
                  {move}
                </button>
              ))}
            </div>
          )}
          <dl className="mono text-xs sm:text-sm leading-relaxed">
            <div className="rule-b py-2 grid grid-cols-[8ch_1fr] gap-3">
              <dt style={{ color: 'var(--muted)' }}>scramble</dt>
              <dd className="text-fg" aria-label={scramble.join(' ') || 'none'}>
                {solution
                  ? <span style={{ color: 'var(--muted)' }}>{scramble.length} moves</span>
                  : scramble.length > 0 ? <Notation moves={scramble} at={cursor} active={pending} /> : <span style={{ color: 'var(--muted)' }}>—</span>}
              </dd>
            </div>
            <div className="rule-b py-2 grid grid-cols-[8ch_1fr] gap-3">
              <dt style={{ color: 'var(--muted)' }}>solution</dt>
              <dd className="text-fg" aria-label={solution?.join(' ') || 'none yet'}>
                {solution
                  ? (solution.length ? <Notation moves={solution} at={cursor} active /> : 'already solved')
                  : <span style={{ color: 'var(--muted)' }}>—</span>}
              </dd>
            </div>
            <div className="py-2 grid grid-cols-[8ch_1fr] gap-3 items-center">
              <dt style={{ color: 'var(--muted)' }}>step</dt>
              <dd className="flex items-center gap-4 min-h-8">
                <span className="text-fg tabular-nums">{pad(cursor)} / {pad(line.length)}</span>
                <span role="status" style={{ color: 'var(--muted)' }}>{phase}</span>
                <span className="ml-auto flex gap-1 pointer-events-auto">
                  <button
                    type="button"
                    onClick={() => setPadOpen((v) => !v)}
                    aria-pressed={padOpen}
                    title="Show a key for every face turn"
                    className={clsx('key px-3 h-8 text-xs', padOpen && 'key-down')}
                  >
                    Moves
                  </button>
                  {solution && solution.length > 0 && (
                    <>
                      <button type="button" onClick={stepBack} disabled={busy || cursor === 0} aria-label="Previous move" className="key w-8 h-8 inline-flex items-center justify-center">
                        <svg {...ICON}><path d="M15 6l-6 6 6 6" /></svg>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlaying((p) => !p)}
                        disabled={!pending || thinking}
                        className="key px-3 h-8 text-xs"
                      >
                        {playing && pending ? 'Pause' : 'Play'}
                      </button>
                      <button type="button" onClick={stepForward} disabled={busy || !pending} aria-label="Next move" className="key w-8 h-8 inline-flex items-center justify-center">
                        <svg {...ICON}><path d="M9 6l6 6-6 6" /></svg>
                      </button>
                    </>
                  )}
                  {!solution && (
                    <button type="button" onClick={undo} disabled={!canUndo} title="Undo the last turn (Ctrl+Z)" className="key px-3 h-8 text-xs">
                      Undo
                    </button>
                  )}
                </span>
              </dd>
            </div>
          </dl>

          <div className="mt-3 sm:mt-5 flex flex-wrap items-center gap-x-3 gap-y-3">
            <Link href="/solve" className="pointer-events-auto key key-primary px-5 sm:px-6 py-3 sm:py-3.5 text-sm sm:text-base">
              Solve my cube
            </Link>
            <button
              type="button"
              onClick={offerScramble ? scrambleAgain : solve}
              disabled={busy}
              aria-busy={thinking}
              className="pointer-events-auto key px-5 sm:px-6 py-3 sm:py-3.5 text-sm sm:text-base"
            >
              {offerScramble ? 'Scramble' : 'Solve this one'}
            </button>
            <p aria-live="polite" className="mono text-xs sm:text-sm basis-full sm:basis-auto" style={{ color: 'var(--muted)' }}>{note}</p>
          </div>
        </div>
      </div>
    </main>
  );
}
