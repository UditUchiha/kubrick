import clsx from 'clsx';
import type { Ref } from 'react';
import { FACE_ORDER, NATIVE_FACE_ORDER, type SearchMethod, type SearchTrace } from '@/lib/searchLab';
import {
  explainDecision, movePath, searchMoveOrder, stackBefore, usesEstimate, type FrontierFrame,
} from '@/lib/searchLabReasoning';

interface Props {
  trace: SearchTrace;
  index: number;
  method: SearchMethod;
  frontier?: FrontierFrame;
  playing: boolean;
  focusRef: Ref<HTMLElement>;
  onJump: (event: number) => void;
}

export default function SearchDecision({ trace, index, method, frontier, playing, focusRef, onJump }: Props) {
  const event = trace.events[index];
  const node = trace.nodes[event.node];
  const bound = trace.passes[event.pass].bound;
  const reason = explainDecision(trace, index, method, frontier);
  const guided = usesEstimate(method);
  const score = node.estimate === null ? node.depth : node.depth + node.estimate;
  const faces = method === 'cpp' ? NATIVE_FACE_ORDER : FACE_ORDER;
  const candidateNumber = node.move ? searchMoveOrder(method).indexOf(node.move) + 1 : 0;
  const stack = frontier ? [] : stackBefore(trace, index);
  const hasScore = node.estimate !== null || !guided;

  return (
    <section className="lab-decision" aria-labelledby="lab-decision-title" ref={focusRef} tabIndex={-1}>
      <div className="lab-decision-copy" aria-live={playing ? 'off' : 'polite'}>
        <h3 id="lab-decision-title">Why this step?</h3>
        <strong key={reason.rule} className="lab-decision-rule">{reason.rule}</strong>
        <p>{reason.detail}</p>
        {reason.context && <p className="lab-decision-context">{reason.context}</p>}
        {reason.source !== undefined && (
          <button type="button" className="text-link lab-evidence-link"
            onClick={() => onJump(reason.source!)}>
            {node.equivalent !== undefined ? 'See the earlier route' : 'See the cutoff that set this bound'}
          </button>
        )}
        <dl className="lab-move-math">
          <div><dt>Turns used <span>g</span></dt><dd>{node.depth}</dd></div>
          {guided && <div><dt>Remaining estimate <span>h</span></dt><dd>{node.estimate ?? 'Not checked'}</dd></div>}
          {guided && hasScore && <div><dt>Total score <span>f = g + h</span></dt><dd>{score}</dd></div>}
          {bound !== null && <div><dt>Move bound</dt><dd>{bound}</dd></div>}
        </dl>
      </div>

      {frontier ? (
        <div className="lab-decision-evidence">
          <div className="lab-evidence-heading">
            <h3>Frontier</h3>
            <span className="mono">{frontier.count.toLocaleString()} waiting</span>
          </div>
          <p className="text-muted">
            {method === 'bfs' ? 'Shallowest depth first, then arrival order.' : 'Lowest total score first, then lower estimate, then arrival order.'}
          </p>
          <ol className="lab-frontier-list" aria-label="Waiting positions in the order they would be taken">
            {frontier.first.map((candidate, i) => {
              const current = candidate.id === event.node;
              return (
                <li key={candidate.id}>
                  <button type="button" className={clsx('key lab-frontier-row', { 'at-current': current })}
                    onClick={() => onJump(trace.nodes[candidate.id].openedAt)}>
                    <span className="mono lab-frontier-rank">{i + 1}</span>
                    <span className="mono lab-frontier-path">{movePath(trace, candidate.id)}</span>
                    {current && <span className="sr-only">Current event</span>}
                    <span className="mono lab-frontier-score">
                      {method === 'bfs' ? `Depth ${candidate.priority}` :
                        `${trace.nodes[candidate.id].depth} + ${candidate.estimate} = ${candidate.priority}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {frontier.currentRank !== null && frontier.currentRank > frontier.first.length && (
            <p className="text-muted">The current position is number {frontier.currentRank.toLocaleString()} in this queue.</p>
          )}
          {frontier.count > frontier.first.length && (
            <p className="text-muted">{(frontier.count - frontier.first.length).toLocaleString()} more positions waiting.</p>
          )}
        </div>
      ) : (
        <div className="lab-decision-evidence">
          <div className="lab-evidence-heading">
            <h3>Depth-first order</h3>
            <span className="mono">Pass {event.pass + 1}</span>
          </div>
          <p className="text-muted">At each parent, try the three turns of each face in this order.</p>
          <ol className="lab-face-order" aria-label="Face order">
            {faces.map((face) => <li key={face} aria-current={node.move?.[0] === face ? 'step' : undefined}>{face}</li>)}
          </ol>
          {candidateNumber > 0 && <p className="text-muted"><span className="mono">{node.move}</span> is candidate {candidateNumber} of 18 at this parent.</p>}
          <p className="lab-stack-label">Positions on the stack</p>
          {stack.length > 0 ? (
            <ol className="lab-stack" aria-label="Stack from the starting position to the parent">
              {stack.map((id) => (
                <li key={id}>
                  <button type="button" className="key mono" onClick={() => onJump(trace.nodes[id].openedAt)}>
                    {trace.nodes[id].move ?? 'Start'}
                  </button>
                </li>
              ))}
            </ol>
          ) : <p className="text-muted">The pass starts from the original scramble.</p>}
        </div>
      )}
    </section>
  );
}
