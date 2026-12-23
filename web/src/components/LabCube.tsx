import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { applyMove, type CubeState } from '@/lib/cubeState';
import { nextTurn, type Turn } from '@/lib/cubeWalk';

// Three.js loads after the page, so the lab itself stays light.
const RubiksCube3D = dynamic(() => import('./RubiksCube3D'), { ssr: false });

interface Props {
  initial: CubeState;
  /** The turns from `initial` to the position to show. */
  moves: string[];
  /** Time the search spends on one step; the cube finishes turning within it. */
  stepMs: number;
}

/** The cube at the current tree position. It turns its way there from the last one. */
export default function LabCube({ initial, moves, stepMs }: Props) {
  const [shown, setShown] = useState(moves);
  const [turn, setTurn] = useState<Turn | null>(null);
  const cube = useMemo(() => shown.reduce(applyMove, initial), [shown, initial]);

  // `turn` drops to null between turns, so two identical turns in a row both animate.
  useEffect(() => {
    if (turn) return;
    const next = nextTurn(shown, moves);
    if (next?.move) setTurn(next);
    else if (next) setShown(next.then);
  }, [turn, shown, moves]);

  function onMoveComplete() {
    if (!turn) return;
    setShown(turn.then);
    setTurn(null);
  }

  return (
    <div className="lab-cube-canvas cube-grid cube-stage">
      <RubiksCube3D interactive state={cube} move={turn?.move ?? null}
        animDuration={turn ? stepMs * 0.8 / turn.left : 0} onMoveComplete={onMoveComplete}
        label={`Cube after ${moves.join(' ') || 'the scramble'}`} />
    </div>
  );
}
