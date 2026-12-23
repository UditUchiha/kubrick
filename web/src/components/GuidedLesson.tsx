import { useMemo, useState } from 'react';
import LabCube from './LabCube';
import SearchTree from './SearchTree';
import { pathTo } from '@/lib/searchLab';
import { buildLesson } from '@/lib/searchLabLesson';

const NO_CHOICES: number[] = [];

export default function GuidedLesson({ onFinish }: { onFinish: () => void }) {
  const steps = useMemo(buildLesson, []);
  const [at, setAt] = useState(0);
  const { trace, event, title, text } = steps[at];
  const moves = pathTo(trace.nodes, trace.events[event].node).slice(1).map((id) => trace.nodes[id].move!);
  const last = at === steps.length - 1;

  return (
    <section className="lab-guide bezel" aria-labelledby="lab-guide-title">
      <div className="lab-guide-side">
        <LabCube initial={trace.initial} moves={moves} stepMs={900} />
        <div className="lab-guide-copy" aria-live="polite">
          <p className="lab-practice-progress">Step {at + 1} of {steps.length}</p>
          <h2 id="lab-guide-title">{title}</h2>
          <p>{text}</p>
        </div>
        <div className="lab-guide-nav">
          <button type="button" className="key action" disabled={at === 0} onClick={() => setAt(at - 1)}>Back</button>
          <button type="button" className="key key-primary action" onClick={() => (last ? onFinish() : setAt(at + 1))}>
            {last ? 'Open the lab' : 'Next'}
          </button>
        </div>
      </div>
      <SearchTree key={trace.passes[0].bound} simple trace={trace} cursor={event}
        solutionPlaying={trace.events[event].verdict === 'solved'} onSelect={() => {}} selectable={NO_CHOICES} />
    </section>
  );
}
