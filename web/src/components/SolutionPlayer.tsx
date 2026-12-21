'use client';

import { CubeState, computeCubeStates } from '@/lib/cubeState';
import { Fragment, useEffect, useState, useRef, useCallback, useMemo } from 'react';
import clsx from 'clsx';
import RubiksCube3D from './RubiksCube3D';
import { useReducedMotion } from '@/lib/useReducedMotion';

const FACE_LABELS: Record<string, string> = {
  U: 'top', D: 'bottom', L: 'left', R: 'right', F: 'front', B: 'back',
};

function describeMove(move: string) {
  const face = FACE_LABELS[move[0]];
  if (move.endsWith('2')) return `Turn the ${face} face 180°`;
  return `Turn the ${face} face ${move.endsWith("'") ? 'counterclockwise' : 'clockwise'}`;
}

interface Props {
  initialState: CubeState;
  moves: string[];
  /** Named chapters covering `moves` in order, e.g. the beginner method's stages. */
  stages?: { name: string; moves: string[] }[];
}

const SPEEDS = [
  { label: 'Slow',   ms: 800 },
  { label: 'Normal', ms: 400 },
  { label: 'Fast',   ms: 180 },
];

const ICON = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, 'aria-hidden': true } as const;

export default function SolutionPlayer({ initialState, moves, stages }: Props) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [animatingMove, setAnimatingMove] = useState<string | null>(null);
  const [speed, setSpeed] = useState(400);
  const reduced = useReducedMotion();

  // Memoised: this walks the whole solution and copies 54 cells per move, and
  // it used to re-run on every render - including the ones the animation frame
  // loop triggers for each move.
  const cubeStates = useMemo(
    () => computeCubeStates(initialState, moves),
    [initialState, moves]
  );

  // Reset when a new solution arrives
  useEffect(() => {
    setStep(0);
    setPlaying(false);
    setAnimatingMove(null);
  }, [moves]);

  // Auto-advance
  useEffect(() => {
    if (!playing || animatingMove !== null) return;
    if (step >= moves.length) { setPlaying(false); return; }
    const t = setTimeout(() => {
      if (reduced) setStep((current) => current + 1);
      else setAnimatingMove(moves[step]);
    }, reduced ? speed + 80 : 80);
    return () => clearTimeout(t);
  }, [playing, animatingMove, step, moves, reduced, speed]);

  const jumpTo = useCallback((target: number) => {
    setAnimatingMove(null);
    setPlaying(false);
    setStep(Math.max(0, Math.min(moves.length, target)));
  }, [moves.length]);

  function nextMove() {
    if (step >= moves.length || animatingMove || playing) return;
    if (reduced) jumpTo(step + 1);
    else setAnimatingMove(moves[step]);
  }

  function togglePlayback() {
    if (step === moves.length) setStep(0);
    setPlaying((current) => !current);
  }

  function onPlayerKey(event: React.KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, select')) return;
    if (event.key === 'ArrowLeft') jumpTo(step - 1);
    else if (event.key === 'ArrowRight') nextMove();
    else if (event.key === 'Home') jumpTo(0);
    else if (event.key === 'End') jumpTo(moves.length);
    else if (event.key === ' ' && !target?.closest('button')) togglePlayback();
    else return;
    event.preventDefault();
  }

  function handleMoveComplete() {
    setAnimatingMove(null);
    setStep((s) => s + 1);
  }


  const currentState = cubeStates[step];
  const isSolved = step === moves.length && moves.length > 0;

  // First move index of each stage, for chapter headings in the move list.
  const chapterStarts = useMemo(() => {
    let at = 0;
    return (stages ?? []).map((stage) => {
      const start = at;
      at += stage.moves.length;
      return start;
    });
  }, [stages]);
  // Keep the current move in view inside the move list. Scrolls only the list:
  // scrollIntoView would also scroll the page on every move of playback.
  const movesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = movesRef.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !current) return;
    if (current.offsetTop < list.scrollTop || current.offsetTop + current.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = current.offsetTop - list.clientHeight / 2;
    }
  }, [step]);

  // The stage the next move belongs to (the last one once solved).
  const stageIndex = chapterStarts.filter((start) => start <= Math.min(step, moves.length - 1)).length - 1;

  return (
    <section className="solution-player" aria-label="Solution playback" onKeyDown={onPlayerKey}>
      <div className="solution-canvas cube-grid">
        <RubiksCube3D fill interactive state={currentState} move={animatingMove}
          animDuration={speed} onMoveComplete={handleMoveComplete} />
      </div>
      <div className="playback-body">
        {stages && stageIndex >= 0 && (
          <p className="text-sm text-muted">Stage {stageIndex + 1} of {stages.length} · {stages[stageIndex].name}</p>
        )}
        <div className="next-move" aria-live={playing ? 'off' : 'polite'}>
          {isSolved ? <strong>Cube solved</strong> : <>
            <span className="mono move-token">{moves[step]}</span>
            <span>{describeMove(moves[step])}</span>
          </>}
          <span className="mono text-muted ml-auto">{step} / {moves.length}</span>
        </div>
        <input type="range" className="playback-range" min={0} max={moves.length} value={step}
          onChange={(event) => jumpTo(Number(event.target.value))} aria-label="Solution step"
          aria-valuetext={`Move ${step} of ${moves.length}`} />

        <div className="playback-toolbar">
          <div className="flex items-center gap-1.5" role="group" aria-label="Playback controls">
            <button type="button" onClick={() => jumpTo(0)} disabled={step === 0} className="key icon-key" title="Back to start" aria-label="Back to start">
              <svg {...ICON}><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>
            </button>
            <button type="button" onClick={() => jumpTo(step - 1)} disabled={step === 0} className="key icon-key" title="Previous move" aria-label="Previous move">
              <svg {...ICON}><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <button type="button" onClick={togglePlayback} className="key key-primary action">
              {playing ? 'Pause' : isSolved ? 'Replay' : 'Play'}
            </button>
            <button type="button" onClick={nextMove} disabled={isSolved || !!animatingMove || playing}
              className="key icon-key" title="Next move" aria-label="Next move">
              <svg {...ICON}><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>
          <label className="playback-speed">
            <span>Speed</span>
            <select className="form-field" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
              {SPEEDS.map(({ label, ms }) => <option key={ms} value={ms}>{label}</option>)}
            </select>
          </label>
        </div>

        <div ref={movesRef} className="move-list" role="group" aria-label="Solution moves">
          {moves.map((move, i) => (
            <Fragment key={i}>
              {stages && chapterStarts.indexOf(i) >= 0 && (
                <div className="basis-full text-muted text-xs pt-1">{stages[chapterStarts.indexOf(i)].name}</div>
              )}
              <button type="button" onClick={() => jumpTo(i + 1)} aria-label={`Move ${i + 1}, ${move}`}
                aria-current={i === step ? 'step' : undefined}
                className={clsx('key mono px-2 py-1.5 text-sm min-w-[3ch]', i < step && 'completed-move', i === step && 'key-down')}>
                {move}
              </button>
            </Fragment>
          ))}
        </div>
      </div>
    </section>
  );
}
