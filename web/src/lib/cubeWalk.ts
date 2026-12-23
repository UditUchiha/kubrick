import { inverseMove } from './faceTurn';

export interface Turn {
  /** The turn to animate, or null to go straight to `then`. */
  move: string | null;
  /** The path from the start once it is done. */
  then: string[];
  /** Turns left to reach the target, this one included. */
  left: number;
}

// Further apart than this, turning through every step says less than a cut.
const MAX_TURNS = 4;

const quarters = (move: string) => (move.endsWith("'") ? 3 : move.endsWith('2') ? 2 : 1);

/** The next turn that takes a cube from one tree position to another through their shared parent. */
export function nextTurn(shown: string[], target: string[]): Turn | null {
  let same = 0;
  while (same < shown.length && shown[same] === target[same]) same++;
  const undo = shown.length - same;
  const left = undo + target.length - same;
  if (left === 0) return null;
  if (left > MAX_TURNS) return { move: null, then: target, left: 0 };
  const reached = target.slice(0, same + 1);
  if (undo === 0) return { move: target[same], then: reached, left };
  const last = shown[shown.length - 1];
  // Siblings on one face, such as U and U', are a single turn apart.
  if (undo === 1 && target[same]?.[0] === last[0]) {
    const suffix = ['', '', '2', "'"][(quarters(target[same]) - quarters(last) + 4) % 4];
    return { move: last[0] + suffix, then: reached, left: left - 1 };
  }
  return { move: inverseMove(last), then: shown.slice(0, -1), left };
}
