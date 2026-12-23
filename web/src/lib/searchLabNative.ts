import { applyMove, createSolvedState, serialize, type CubeState } from './cubeState';
import {
  emptyPassCounts, pathTo, type PatternEstimates, type SearchNode, type SearchTrace,
} from './searchLab';

// Wire order matches IDAstarTrace::Decision and traceJson() in solver_api.cpp.
const DECISIONS = ['expanded', 'solved', 'estimate', 'repeat', 'opposite'] as const;

type NativeNode = [
  parent: number, move: string | null, decision: number, corner: number, edge1: number, edge2: number,
];
interface NativeTrace {
  limit: number;
  truncated: boolean;
  passes: [bound: number, start: number][];
  nodes: NativeNode[];
}
interface NativeResponse {
  trace?: NativeTrace | null;
  success?: boolean;
  moves?: string[];
  error?: string;
}

export function decodeNativeTrace(
  initial: CubeState, trace: NativeTrace, moves?: string[], error?: string,
): SearchTrace {
  const nodes: SearchNode[] = [];
  const passes = trace.passes.map(([bound, start], i) => ({
    root: start, bound, start, end: (trace.passes[i + 1]?.[1] ?? trace.nodes.length) - 1,
    counts: emptyPassCounts(),
  }));
  let solution: number[] | null = null;
  let pass = 0;
  const events = trace.nodes.map(([parent, move, decision, corner, edge1, edge2], id) => {
    if (id > passes[pass].end) pass++;
    const verdict = DECISIONS[decision];
    if (!verdict || parent >= id || parent < -1) throw new Error('The C++ backend returned an invalid trace.');
    const patterns = [corner, edge1, edge2].map((value) => value < 0 ? null : value) as PatternEstimates;
    const estimate = Math.max(corner, edge1, edge2);
    nodes.push({
      parent: parent < 0 ? null : parent, move,
      depth: parent < 0 ? 0 : nodes[parent].depth + 1,
      estimate: estimate < 0 ? null : estimate, patterns, children: [], openedAt: id, decidedAt: id,
    });
    if (parent >= 0) nodes[parent].children.push(id);
    passes[pass].counts[verdict]++;
    if (verdict === 'solved' && !error) solution = pathTo(nodes, id);
    return { node: id, verdict, pass };
  });
  return {
    initial, nodes, events, passes, solution, limitReached: trace.truncated,
    native: { limit: trace.limit, moves, error },
  };
}

export async function runNativeTrace(scramble: string[], signal: AbortSignal): Promise<SearchTrace> {
  const initial = scramble.reduce(applyMove, createSolvedState());
  const backend = process.env.NEXT_PUBLIC_SOLVER_API_URL || '';
  const response = await fetch(`${backend}/api/solve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cubeState: serialize(initial), mode: 'optimal', trace: true }),
    signal,
  });
  const data: NativeResponse | null = await response.json().catch(() => null);
  if (!data?.trace?.nodes?.length || !data.trace.passes?.length) {
    throw new Error(data?.error || 'No C++ trace was returned. Start a backend with Search Lab trace support.');
  }
  const moves = response.ok && data.success ? data.moves : undefined;
  const error = response.ok && data.success ? undefined : data.error || 'The C++ search ended before finding a solution.';
  return decodeNativeTrace(initial, data.trace, moves, error);
}
