import { applyMove, CORNERS, createSolvedState, EDGES, serialize, type CubeState } from './cubeState';

export const LAB_METHODS = {
  cpp: { name: 'C++ shortest (IDA*)', description: 'Runs Kubrick’s C++ solver with its three pattern databases. A single search thread keeps the recorded order replayable.' },
  ida: { name: 'IDA*', description: 'Depth-first passes cut branches when turns used plus the lower bound exceed the current limit.' },
  bfs: { name: 'Breadth-first', description: 'Expands the oldest position at each depth before going deeper. Duplicate positions are skipped.' },
  astar: { name: 'A*', description: 'Expands the position with the lowest cost so far plus estimated turns remaining.' },
  iddfs: { name: 'Iterative deepening', description: 'Repeats depth-first search with a larger move limit each pass. It counts turns used.' },
};
export type SearchMethod = keyof typeof LAB_METHODS;
export type BrowserSearchMethod = Exclude<SearchMethod, 'cpp'>;
export const PATTERN_DATABASES = ['Corners', 'Edges 1–6', 'Edges 7–12'] as const;
export type PatternEstimates = [number | null, number | null, number | null];

export type Verdict =
  | 'queued' | 'expanded' | 'solved'
  | 'depth' | 'estimate' | 'repeat' | 'duplicate' | 'superseded' | 'opposite';

export interface SearchNode {
  move: string | null;
  parent: number | null;
  depth: number;
  estimate: number | null;
  children: number[];
  openedAt: number;
  decidedAt: number | null;
  equivalent?: number;
  patterns?: PatternEstimates;
}

export interface TraceEvent {
  node: number;
  verdict: Verdict;
  pass: number;
}

type PassCounts = Record<Exclude<Verdict, 'queued'>, number>;
export const emptyPassCounts = (): PassCounts =>
  ({ expanded: 0, solved: 0, depth: 0, estimate: 0, repeat: 0, duplicate: 0, superseded: 0, opposite: 0 });

export interface SearchPass {
  root: number;
  bound: number | null;
  start: number;
  end: number;
  counts: PassCounts;
}

export interface SearchTrace {
  initial: CubeState;
  nodes: SearchNode[];
  events: TraceEvent[];
  passes: SearchPass[];
  solution: number[] | null;
  limitReached: boolean;
  native?: { limit: number; moves?: string[]; error?: string };
}

export const EXAMPLES = [
  { label: '3 turns', moves: ['F', 'R2', "U'"] },
  { label: '4 turns', moves: ['R', 'U', "R'", "U'"] },
  { label: '5 turns', moves: ['U', 'D', 'F2', 'R', 'U2'] },
];

export const MAX_TRACE_EVENTS = 24000;
export const MAX_LAB_TURNS = 50;
export const FACE_ORDER = ['U', 'D', 'L', 'R', 'F', 'B'];
export const NATIVE_FACE_ORDER = ['L', 'R', 'U', 'D', 'F', 'B'];
export const moveOrder = (faces: string[]) => faces.flatMap((face) => [face, `${face}'`, `${face}2`]);
const MOVES = moveOrder(FACE_ORDER);
const SOLVED = createSolvedState();
const CUTOFFS = new Set<Verdict>(['depth', 'estimate', 'repeat', 'duplicate', 'superseded', 'opposite']);

export const isCutoff = (verdict: Verdict) => CUTOFFS.has(verdict);

export function cutoffDatabase(node: SearchNode, bound: number | null) {
  if (bound === null || !node.patterns) return -1;
  return node.patterns.findIndex((estimate) => estimate !== null && node.depth + estimate > bound);
}

export function estimateParts(state: CubeState, mismatched = countMisplacedStickers(state)) {
  const wrongPieces = (pieces: number[][]) =>
    pieces.filter((piece) => piece.some((i) => state[i] !== SOLVED[i])).length;
  // One turn can affect at most 20 stickers, four corners and four edges.
  return [
    { label: 'Stickers', misplaced: mismatched, perTurn: 20 },
    { label: 'Corners', misplaced: wrongPieces(CORNERS), perTurn: 4 },
    { label: 'Edges', misplaced: wrongPieces(EDGES), perTurn: 4 },
  ].map((part) => ({ ...part, turns: Math.ceil(part.misplaced / part.perTurn) }));
}

function countMisplacedStickers(state: CubeState) {
  return state.reduce<number>((sum, colour, i) => sum + Number(colour !== SOLVED[i]), 0);
}

export function pathTo(nodes: SearchNode[], id: number) {
  const path: number[] = [];
  for (let at: number | null = id; at !== null; at = nodes[at].parent) path.push(at);
  return path.reverse();
}

export interface FrontierRank {
  id: number;
  priority: number;
  estimate: number;
}

interface Candidate extends FrontierRank {
  key: string;
  state: CubeState;
  solved: boolean;
}

// The insertion ID preserves FIFO order among equal-priority positions.
export function compareFrontier(a: FrontierRank, b: FrontierRank) {
  return a.priority - b.priority || a.estimate - b.estimate || a.id - b.id;
}

export function frontierRank(id: number, depth: number, estimate: number | null): FrontierRank {
  const remaining = estimate ?? 0;
  return { id, priority: depth + remaining, estimate: remaining };
}

class Frontier {
  private readonly heap: Candidate[] = [];

  push(candidate: Candidate) {
    const heap = this.heap;
    let index = heap.length;
    heap.push(candidate);
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (compareFrontier(candidate, heap[parent]) >= 0) break;
      heap[index] = heap[parent];
      index = parent;
    }
    heap[index] = candidate;
  }

  pop() {
    const heap = this.heap;
    const head = heap[0];
    const tail = heap.pop();
    if (!tail || heap.length === 0) return head;
    let index = 0;
    while (index * 2 + 1 < heap.length) {
      const left = index * 2 + 1;
      const right = left + 1;
      const child = right < heap.length && compareFrontier(heap[right], heap[left]) < 0 ? right : left;
      if (compareFrontier(heap[child], tail) >= 0) break;
      heap[index] = heap[child];
      index = child;
    }
    heap[index] = tail;
    return head;
  }
}

export function traceSearch(scramble: string[], method: BrowserSearchMethod, eventLimit = MAX_TRACE_EVENTS): SearchTrace {
  const initial = scramble.reduce(applyMove, SOLVED);
  const nodes: SearchNode[] = [];
  const events: TraceEvent[] = [];
  const passes: SearchPass[] = [];
  let solution: number[] | null = null;
  const guided = method === 'ida' || method === 'astar';
  const full = () => events.length >= eventLimit;

  function startPass(bound: number | null) {
    const pass: SearchPass = {
      root: nodes.length, bound, start: events.length, end: events.length,
      counts: emptyPassCounts(),
    };
    passes.push(pass);
    return pass;
  }

  function record(id: number, verdict: Verdict) {
    const pass = passes[passes.length - 1];
    const eventIndex = events.length;
    events.push({ node: id, verdict, pass: passes.length - 1 });
    pass.end = eventIndex;
    if (verdict !== 'queued') {
      nodes[id].decidedAt = eventIndex;
      pass.counts[verdict]++;
    }
    if (verdict === 'solved') solution = pathTo(nodes, id);
  }

  function createNode(parent: number | null, move: string | null, estimate: number | null, equivalent?: number) {
    const id = nodes.length;
    const depth = parent === null ? 0 : nodes[parent].depth + 1;
    nodes.push({ move, parent, depth, estimate, equivalent, children: [], openedAt: events.length, decidedAt: null });
    if (parent !== null) nodes[parent].children.push(id);
    return id;
  }

  function evaluate(state: CubeState) {
    const mismatched = countMisplacedStickers(state);
    const estimate = guided ? Math.max(...estimateParts(state, mismatched).map((part) => part.turns)) : null;
    return { estimate, solved: mismatched === 0 };
  }

  if (method === 'bfs' || method === 'astar') {
    startPass(null);
    const frontier = new Frontier();
    const best = new Map<string, number>();

    const discover = (state: CubeState, parent: number | null, move: string | null) => {
      const key = serialize(state);
      const previous = best.get(key);
      const depth = parent === null ? 0 : nodes[parent].depth + 1;
      if (previous !== undefined && nodes[previous].depth <= depth) {
        record(createNode(parent, move, null, previous), 'duplicate');
        return;
      }

      const { estimate, solved } = evaluate(state);
      const id = createNode(parent, move, estimate);
      best.set(key, id);
      record(id, 'queued');
      frontier.push({ ...frontierRank(id, depth, estimate), key, state, solved });
    };

    discover(initial, null, null);
    while (!full()) {
      const candidate = frontier.pop();
      if (!candidate) break;
      const better = best.get(candidate.key);
      if (better !== candidate.id) {
        nodes[candidate.id].equivalent = better;
        record(candidate.id, 'superseded');
      } else if (candidate.solved) {
        record(candidate.id, 'solved');
        break;
      } else {
        record(candidate.id, 'expanded');
        for (const move of MOVES) {
          if (full()) break;
          discover(applyMove(candidate.state, move), candidate.id, move);
        }
      }
    }
  } else {
    const firstBound = evaluate(initial).estimate ?? 0;
    for (let bound = firstBound; bound <= scramble.length && !full() && !solution;) {
      startPass(bound);
      let nextBound = bound + 1;
      if (method === 'ida') nextBound = Infinity;
      const visit = (state: CubeState, parent: number | null, move: string | null) => {
        const { estimate, solved } = evaluate(state);
        const id = createNode(parent, move, estimate);
        const depth = nodes[id].depth;
        if (estimate !== null && depth + estimate > bound) {
          nextBound = Math.min(nextBound, depth + estimate);
          record(id, 'estimate');
        } else if (solved) {
          record(id, 'solved');
        } else if (depth === bound) {
          record(id, 'depth');
        } else {
          record(id, 'expanded');
          for (const next of MOVES) {
            if (full() || solution) break;
            if (next[0] === move?.[0]) {
              record(createNode(id, next, null), 'repeat');
            } else {
              visit(applyMove(state, next), id, next);
            }
          }
        }
      };
      visit(initial, null, null);
      bound = nextBound;
    }
  }

  return { initial, nodes, events, passes, solution, limitReached: !solution && full() };
}
