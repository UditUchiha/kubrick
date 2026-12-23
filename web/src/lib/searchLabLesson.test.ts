import { expect, it } from 'vitest';
import { buildLesson } from './searchLabLesson';

it('points every lesson step at the recorded event it describes', () => {
  const steps = buildLesson();
  expect(steps.map(({ trace, event }) => trace.events[event].verdict))
    .toEqual(['queued', 'queued', 'expanded', 'duplicate', 'solved', 'expanded', 'estimate', 'solved']);
  expect(steps[1].trace.nodes.filter(({ depth, openedAt }) => depth === 1 && openedAt <= steps[1].event)).toHaveLength(18);
  // The lesson's point: the guided search reaches an equally short answer in fewer tries.
  const [bfs, ida] = [steps[0].trace, steps[7].trace];
  expect(ida.solution).toHaveLength(bfs.solution!.length);
  expect(ida.nodes.length).toBeLessThan(bfs.nodes.length / 10);
  for (const { text } of steps) expect(text).not.toMatch(/undefined|null|NaN/);
});
