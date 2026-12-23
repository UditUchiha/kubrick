import { useEffect, useRef } from 'react';
import type { SearchMethod, SearchTrace } from '@/lib/searchLab';
import { practiceAnswer, type PracticeAnswer, type PracticeQuestion } from '@/lib/searchLabPractice';
import { movePath } from '@/lib/searchLabReasoning';

interface Props {
  trace: SearchTrace;
  method: SearchMethod;
  question?: PracticeQuestion;
  index: number;
  total: number;
  answer: PracticeAnswer | null;
  onAnswer: (answer: PracticeAnswer) => void;
  onNext: () => void;
}

export default function SearchPractice({ trace, method, question, index, total, answer, onAnswer, onNext }: Props) {
  const prompt = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (answer === null) prompt.current?.focus();
    else feedback.current?.focus();
  }, [question?.event, answer]);

  if (!question) return (
    <section className="lab-practice">
      <h3>Practice</h3>
      <p>This recording has no suitable decisions to predict. Try a scramble with a few more moves.</p>
    </section>
  );

  const { node, pass } = trace.events[question.event];
  const position = trace.nodes[node];
  const revealed = answer !== null;
  const bound = trace.passes[pass].bound;
  const correct = revealed ? practiceAnswer(trace, question) : null;
  const parent = position.parent === null ? undefined : trace.nodes[position.parent];

  return (
    <section className="lab-practice" aria-labelledby="lab-practice-title">
      <p className="lab-practice-progress">Question {index + 1} of {total}</p>
      <h3 id="lab-practice-title" ref={prompt} tabIndex={-1}>
        {question.kind === 'next' ? 'Which position comes off the queue next?' : 'Will the solver prune this branch?'}
      </h3>
      {question.kind === 'next' ? (
        <>
          <p>{method === 'bfs' ? 'Compare move depth and arrival order.' : 'Compare total score, then remaining estimate and arrival order.'}</p>
          <div className="lab-practice-options" role="group" aria-label="Candidate positions">
            {question.choices.map((id) => {
              const candidate = trace.nodes[id];
              return (
                <button type="button" key={id} className="key lab-practice-option" disabled={revealed}
                  data-correct={revealed && correct === id ? true : undefined}
                  data-incorrect={revealed && answer === id && correct !== id ? true : undefined}
                  onClick={() => onAnswer(id)}>
                  <strong className="mono">{movePath(trace, id)}</strong>
                  <span>
                    {method === 'astar' ? `Score ${candidate.depth} + ${candidate.estimate ?? 0} = ${candidate.depth + (candidate.estimate ?? 0)}`
                      : `Depth ${candidate.depth}`} · Joined at step {candidate.openedAt + 1}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <p>Consider <strong className="mono">{position.move}</strong> from <strong className="mono">{movePath(trace, position.parent!)}</strong>. Use the move rules and the bound for this pass.</p>
          <dl className="lab-move-math">
            <div><dt>Depth after turn</dt><dd>{position.depth}</dd></div>
            {bound !== null && <div><dt>Move bound</dt><dd>{bound}</dd></div>}
            {position.estimate !== null && <div><dt>Minimum turns left</dt><dd>{position.estimate}</dd></div>}
            {parent?.move && <div><dt>Previous turn</dt><dd>{parent.move}</dd></div>}
          </dl>
          <div className="lab-practice-options lab-practice-binary" role="group" aria-label="Predict whether the branch is pruned">
            {(['prune', 'keep'] as const).map((choice) => (
              <button type="button" key={choice} className="key action" disabled={revealed}
                data-correct={revealed && correct === choice ? true : undefined}
                data-incorrect={revealed && answer === choice && correct !== choice ? true : undefined}
                onClick={() => onAnswer(choice)}>
                {choice === 'prune' ? 'Prune it' : 'Keep exploring'}
              </button>
            ))}
          </div>
        </>
      )}
      {revealed && (
        <div className="lab-practice-feedback" ref={feedback} tabIndex={-1} role="status">
          <strong>{answer === correct ? 'Correct.' : 'The solver chose differently.'}</strong>{' '}
          {question.kind === 'next' ? `It selected ${movePath(trace, node)}.`
            : correct === 'prune' ? 'It pruned this branch.' : 'It kept exploring this branch.'}
          {index + 1 < total ? <button type="button" className="key action" onClick={onNext}>Next question</button>
            : <p>Practice complete. Exit practice to return to playback.</p>}
        </div>
      )}
    </section>
  );
}
