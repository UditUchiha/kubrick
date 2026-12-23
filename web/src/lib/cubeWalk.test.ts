import { describe, expect, it } from 'vitest';
import { applyMove, createSolvedState } from './cubeState';
import { nextTurn } from './cubeWalk';

const stateAt = (path: string[]) => path.reduce(applyMove, createSolvedState());

function walk(from: string[], to: string[]) {
  let path = from;
  const turns: string[] = [];
  for (let turn = nextTurn(path, to); turn; turn = nextTurn(path, to)) {
    // Every animated turn must land on exactly the cube shown next.
    if (turn.move) expect(applyMove(stateAt(path), turn.move)).toEqual(stateAt(turn.then));
    turns.push(turn.move ?? 'jump');
    path = turn.then;
  }
  expect(path).toEqual(to);
  return turns;
}

describe('nextTurn', () => {
  it('steps down, back up, and across to a sibling', () => {
    expect(walk([], ['R'])).toEqual(['R']);
    expect(walk(['R', "U'"], ['R'])).toEqual(['U']);
    expect(walk(['R', 'U'], ['R', 'F2'])).toEqual(["U'", 'F2']);
    expect(walk(['R'], ['R'])).toEqual([]);
  });

  it('joins same-face siblings into one turn', () => {
    for (const a of ['U', "U'", 'U2']) {
      for (const b of ['U', "U'", 'U2']) expect(walk(['R', a], ['R', b])).toHaveLength(a === b ? 0 : 1);
    }
    expect(walk(['U'], ["U'", 'R'])).toEqual(['U2', 'R']);
  });

  it('jumps between distant positions', () => {
    expect(walk(['R', 'U', 'F'], ['L', 'D', 'B'])).toEqual(['jump']);
  });
});
