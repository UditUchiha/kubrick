import { describe, expect, it } from 'vitest';
import { applyMove, createSolvedState, isSolved } from './cubeState';
import { cutoffDatabase, isCutoff, pathTo, traceSearch, type BrowserSearchMethod } from './searchLab';
import { decodeNativeTrace } from './searchLabNative';
import { explainDecision, frontierAt } from './searchLabReasoning';
import { buildPractice, practiceAnswer } from './searchLabPractice';

const METHODS: BrowserSearchMethod[] = ['ida', 'bfs', 'astar', 'iddfs'];

describe('Practice questions', () => {
  it.each(['bfs', 'astar'] as const)('asks %s choices using positions already queued at the frame before the answer', (method) => {
    const trace = traceSearch(['R', 'U'], method);
    const questions = buildPractice(trace, method);
    expect(questions.length).toBeGreaterThan(0);
    for (const question of questions) {
      if (question.kind !== 'next') throw new Error('Expected a next-position question');
      expect(question.choices).toContain(practiceAnswer(trace, question));
      expect(question.choices[0]).not.toBe(practiceAnswer(trace, question));
      expect(question.choices.every((id) => trace.nodes[id].openedAt < question.event)).toBe(true);
      expect(practiceAnswer(trace, question)).toBe(trace.events[question.event].node);
    }
  });

  it('includes both expanded and pruned branches in an IDA* lesson', () => {
    const trace = traceSearch(['F', 'R2', "U'"], 'ida');
    const questions = buildPractice(trace, 'ida');
    expect(new Set(questions.map((question) => practiceAnswer(trace, question)))).toEqual(new Set(['prune', 'keep']));
    expect(questions.map(({ event }) => event)).toEqual(questions.map(({ event }) => event).sort((a, b) => a - b));
  });
});

describe('Search Lab traces', () => {
  it.each(METHODS)('%s finds and records a shortest solution to a user scramble', (method) => {
    const trace = traceSearch(['L', 'F2', "D'"], method);
    expect(trace.limitReached).toBe(false);
    expect(trace.solution).toHaveLength(4);

    const solution = trace.solution!;
    const goal = solution.at(-1)!;
    expect(solution).toEqual(pathTo(trace.nodes, goal));
    const moves = solution.slice(1).map((id) => trace.nodes[id].move!);
    expect(isSolved(moves.reduce(applyMove, trace.initial))).toBe(true);
    expect(trace.events.at(-1)).toMatchObject({ node: goal, verdict: 'solved' });

    trace.events.forEach(({ node, verdict }, index) => {
      const current = trace.nodes[node];
      expect(current.openedAt).toBeLessThanOrEqual(index);
      if (verdict !== 'queued') expect(current.decidedAt).toBe(index);
      if (isCutoff(verdict)) expect(current.children).toHaveLength(0);
      if (current.parent !== null) {
        expect(trace.nodes[current.parent].children).toContain(node);
        expect(trace.nodes[current.parent].decidedAt!).toBeLessThan(current.openedAt);
      }
    });
  });

  it('records a real lower-bound cutoff for IDA*', () => {
    const trace = traceSearch(['F', 'R2', "U'"], 'ida');
    const cutoffs = trace.events.filter(({ verdict }) => verdict === 'estimate');
    expect(cutoffs.length).toBeGreaterThan(0);
    for (const { node, pass } of cutoffs) {
      const { depth, estimate } = trace.nodes[node];
      expect(depth + estimate!).toBeGreaterThan(trace.passes[pass].bound!);
    }
  });

  it('uses increasing depths in breadth-first order and links duplicate positions', () => {
    const trace = traceSearch(['F', 'R2', "U'"], 'bfs');
    const depths = trace.events.filter(({ verdict }) => verdict === 'expanded').map(({ node }) => trace.nodes[node].depth);
    expect(depths).toEqual([...depths].sort((a, b) => a - b));
    const duplicate = trace.events.find(({ verdict }) => verdict === 'duplicate');
    expect(duplicate).toBeDefined();
    const matching = trace.nodes[duplicate!.node].equivalent!;
    const stateAt = (id: number) => pathTo(trace.nodes, id).slice(1)
      .map((step) => trace.nodes[step].move!)
      .reduce(applyMove, trace.initial);
    expect(stateAt(duplicate!.node)).toEqual(stateAt(matching));
  });

  it.each(METHODS)('%s preserves an honest partial trace at the event limit', (method) => {
    const trace = traceSearch(['D2', 'F2', "U'", 'B2', 'L', 'F', 'R', 'B'], method, 25);
    expect(trace.events).toHaveLength(25);
    expect(trace.limitReached).toBe(true);
    expect(trace.solution).toBeNull();
    expect(trace.passes.at(-1)?.end).toBe(24);
  });

  it.each(METHODS)('%s handles a scramble whose turns already cancel', (method) => {
    const trace = traceSearch(['R', 'R2', 'R'], method);
    expect(trace.solution).toHaveLength(1);
    expect(trace.events.at(-1)?.verdict).toBe('solved');
  });
});

describe('C++ trace decoding', () => {
  it('preserves the lookup that cut each branch and leaves skipped databases empty', () => {
    const trace = decodeNativeTrace(createSolvedState(), {
      limit: 6, truncated: true, passes: [[3, 0], [4, 5]],
      nodes: [
        [-1, null, 0, 3, 2, 2],
        [0, 'L', 2, 3, -1, -1],
        [0, 'R', 2, 2, 3, -1],
        [0, 'U', 2, 2, 2, 3],
        [0, 'D', 0, 2, 1, 1],
        [-1, null, 0, 3, 2, 2],
      ],
    }, ["F'"]);
    expect(trace.nodes[1].patterns).toEqual([3, null, null]);
    expect(trace.nodes[2].patterns).toEqual([2, 3, null]);
    expect(trace.nodes[3].patterns).toEqual([2, 2, 3]);
    expect(trace.events.slice(1, 4).map(({ node }) => cutoffDatabase(trace.nodes[node], 3))).toEqual([0, 1, 2]);
    expect(trace.nodes[0].children).toEqual([1, 2, 3, 4]);
    expect(trace.events[5].pass).toBe(1);
    expect(trace.passes.map(({ start, end }) => [start, end])).toEqual([[0, 4], [5, 5]]);
    expect(trace.solution).toBeNull();
    expect(trace.native?.moves).toEqual(["F'"]);
  });
});

describe('Search Lab decision evidence', () => {
  it.each(['bfs', 'astar'] as const)('shows the actual queue head for each %s expansion', (method) => {
    const trace = traceSearch(['R', 'U'], method);
    const first = frontierAt(trace, 0);
    expect(first.count).toBe(1);
    const choices = trace.events.map((entry, index) => ({ ...entry, index }))
      .filter(({ verdict }) => verdict === 'expanded' || verdict === 'solved');
    for (const { index, node } of choices) {
      const frame = frontierAt(trace, index);
      expect(frame.first[0]?.id).toBe(node);
      expect(frame.currentRank).toBe(1);
      expect(frame.first.every(({ id }) => trace.nodes[id].openedAt <= index)).toBe(true);
    }
    if (method === 'bfs') {
      expect(choices.some(({ index }) =>
        explainDecision(trace, index, method, frontierAt(trace, index)).rule.includes('arrival time'))).toBe(true);
    }
  });

  it('links an IDA* bound increase to an actual cutoff in the previous pass', () => {
    const trace = traceSearch(['R', 'U', "R'", "U'"], 'ida');
    expect(trace.passes.length).toBeGreaterThan(1);
    const start = trace.passes[1].start;
    const reason = explainDecision(trace, start, 'ida');
    expect(reason.source).toBeLessThan(start);
    const event = trace.events[reason.source!];
    expect(event.verdict).toBe('estimate');
    expect(trace.nodes[event.node].depth + trace.nodes[event.node].estimate!).toBe(trace.passes[1].bound);
  });
});
