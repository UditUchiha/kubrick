import { cutoffDatabase, isCutoff, type SearchMethod, type SearchTrace } from './searchLab';
import { frontierAt, isFrontierMethod } from './searchLabReasoning';

export type PracticeQuestion =
  | { kind: 'next'; event: number; choices: number[] }
  | { kind: 'prune'; event: number };
export type PracticeAnswer = number | 'prune' | 'keep';

export function practiceAnswer(trace: SearchTrace, question: PracticeQuestion): PracticeAnswer {
  const event = trace.events[question.event];
  return question.kind === 'next' ? event.node : isCutoff(event.verdict) ? 'prune' : 'keep';
}

export function buildPractice(trace: SearchTrace, method: SearchMethod): PracticeQuestion[] {
  const questions: PracticeQuestion[] = [];
  if (isFrontierMethod(method)) {
    for (let event = 0; event < trace.events.length && questions.length < 6; event++) {
      const { verdict, node } = trace.events[event];
      if (verdict !== 'expanded' && verdict !== 'solved') continue;
      const { first } = frontierAt(trace, event);
      if (first.length < 2 || first[0].id !== node) continue;
      const choices = first.map(({ id }) => id);
      // Vary the displayed slot without changing the real queue order.
      const split = 1 + (questions.length % (choices.length - 1));
      questions.push({ kind: 'next', event, choices: [...choices.slice(split), ...choices.slice(0, split)] });
    }
    return questions;
  }

  const included = new Map<string, number>();
  for (let event = 0; event < trace.events.length && questions.length < 9; event++) {
    const { verdict, node, pass } = trace.events[event];
    const position = trace.nodes[node];
    if (position.parent === null || (verdict !== 'expanded' && !isCutoff(verdict))) continue;
    const database = verdict === 'estimate' ? cutoffDatabase(position, trace.passes[pass].bound) : -1;
    const key = database >= 0 ? `database-${database}` : verdict;
    const count = included.get(key) ?? 0;
    if (count >= (verdict === 'expanded' ? 3 : database >= 0 ? 1 : 2)) continue;
    questions.push({ kind: 'prune', event });
    included.set(key, count + 1);
  }
  return questions;
}
