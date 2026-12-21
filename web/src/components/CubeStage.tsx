'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import RubiksCube3D from './RubiksCube3D';
import { applyMove, createSolvedState, generateScramble, isSolved, type CubeState } from '@/lib/cubeState';
import { inverseMove } from '@/lib/faceTurn';
import { twoPhaseSolver } from '@/lib/twoPhaseSolver';
import { useReducedMotion } from '@/lib/useReducedMotion';

const SCRAMBLE_LENGTH = 20;
const DEMO_SCRAMBLE = "R U2 F' L D B2 U' R2 F D'".split(' ');
const MOVE_MS = { turn: 200, solution: 300 } as const;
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

export default function CubeStage() {
  const reduced = useReducedMotion();
  const [cube, setCube] = useState<CubeState>(() => DEMO_SCRAMBLE.reduce(applyMove, createSolvedState()));
  // The moves from solved to where the solution starts (or to the cube now, if there is no solution).
  const [scramble, setScramble] = useState<string[]>(DEMO_SCRAMBLE);
  const [solution, setSolution] = useState<string[] | null>(null);
  // How many moves of the playing line (the solution if there is one) are on the cube.
  const [cursor, setCursor] = useState(DEMO_SCRAMBLE.length);
  const [anim, setAnim] = useState<Anim | null>(null);
  const [playing, setPlaying] = useState(true);
  const [moveMs, setMoveMs] = useState<number>(MOVE_MS.turn);
  const [thinking, setThinking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The move pad: every face turn as a key, for anyone who would rather tap than drag.
  const [padOpen, setPadOpen] = useState(false);

  const line = solution ?? scramble;
  const pending = cursor < line.length;
  const busy = (playing && pending) || thinking || anim !== null;
  const solved = isSolved(cube);
  const canUndo = !solution && cursor > 0 && !busy;
  // The moves from solved to the cube as it is now.
  const history = solution ? [...scramble, ...solution.slice(0, cursor)] : scramble.slice(0, cursor);

  useEffect(() => {
    twoPhaseSolver.warmUp();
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

  async function solve() {
    if (busy || solved) return;
    setThinking(true);
    setNote(twoPhaseSolver.getStatus() === 'ready' ? 'Solving' : 'Building the solver tables, about two seconds');
    try {
      const { moves, solveMs } = await twoPhaseSolver.solve(cube);
      // The scramble row keeps how the cube got here, even from a paused solution.
      setScramble(history);
      setSolution(moves);
      setCursor(0);
      setMoveMs(MOVE_MS.solution);
      setPlaying(true);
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
    const { state, moves } = generateScramble(SCRAMBLE_LENGTH);
    setCube(state);
    setScramble(moves);
    setSolution(null);
    setCursor(moves.length);
  }

  const phase = solution
    ? (pending ? (playing ? 'Playing' : 'Paused') : 'Solved')
    : solved ? 'Solved' : 'Scrambled';

  return (
    <section className="demo-panel bezel" aria-labelledby="demo-title">
      <div className="demo-panel-top">
        <h2 id="demo-title">Interactive cube</h2>
        <span className="cube-status"><i aria-hidden />{thinking ? 'Finding a solution' : phase}</span>
      </div>
      <div className="demo-canvas cube-grid">
        <RubiksCube3D
          fill
          interactive
          zoom={0.98}
          state={cube}
          move={anim?.move ?? null}
          animDuration={moveMs}
          onMoveComplete={onMoveComplete}
          onFaceTurn={(move) => addMove(move, true)}
        />
      </div>
      <div className="demo-controls">
        <div className="flex flex-wrap items-center gap-2">
          {solution && solution.length > 0 ? (
            <>
              <button type="button" onClick={stepBack} disabled={busy || cursor === 0} aria-label="Previous move" className="key icon-key">
                <svg {...ICON}><path d="M15 6l-6 6 6 6" /></svg>
              </button>
              <button type="button" className="key key-primary action" disabled={!pending} onClick={() => setPlaying((p) => !p)}>
                {playing && pending ? 'Pause' : 'Play'}
              </button>
              <button type="button" onClick={stepForward} disabled={busy || !pending} aria-label="Next move" className="key icon-key">
                <svg {...ICON}><path d="M9 6l6 6-6 6" /></svg>
              </button>
            </>
          ) : (
            <button type="button" onClick={solve} disabled={busy || solved} aria-busy={thinking} className="key key-primary action">
              {thinking ? 'Solving…' : 'Solve demo'}
            </button>
          )}
          <button type="button" onClick={scrambleAgain} disabled={busy} className="key action">Scramble</button>
          <button type="button" onClick={() => setPadOpen((v) => !v)} aria-expanded={padOpen} className="key action ml-auto">Face turns</button>
        </div>
        <p className="demo-hint">Drag a sticker to turn · Drag the background to orbit</p>
        {padOpen && (
          <div className="demo-move-pad">
            <div role="group" aria-label="Face turns" className="grid grid-cols-6 gap-1">
              {PAD.map(({ move, title }) => (
                <button key={move} type="button" onClick={() => addMove(move, false)}
                  disabled={thinking || (!!solution && busy)} aria-label={title} title={title} className="key mono h-9 text-sm">
                  {move}
                </button>
              ))}
            </div>
            <button type="button" onClick={undo} disabled={!canUndo} className="key action self-end">Undo turn</button>
          </div>
        )}
        {solution && solution.length > 0 && (
          <div className="demo-notation">
            <span>Move {cursor} of {line.length}</span>
            <span className="mono text-fg" aria-label={solution.join(' ')}><Notation moves={solution} at={cursor} active /></span>
          </div>
        )}
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
      </div>
    </section>
  );
}
