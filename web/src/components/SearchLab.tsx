'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import SearchDecision from './SearchDecision';
import SearchPractice from './SearchPractice';
import SearchTree from './SearchTree';
import { applyMove, COLOR_HEX, parseAlgorithm, serialize } from '@/lib/cubeState';
import {
  cutoffDatabase, estimateParts, EXAMPLES, FACE_ORDER, isCutoff, LAB_METHODS, MAX_LAB_TURNS, MAX_TRACE_EVENTS, pathTo, PATTERN_DATABASES,
  type SearchMethod, type SearchTrace, type Verdict,
} from '@/lib/searchLab';
import { runNativeTrace } from '@/lib/searchLabNative';
import { buildPractice, type PracticeAnswer, type PracticeQuestion } from '@/lib/searchLabPractice';
import { frontierAt, isFrontierMethod } from '@/lib/searchLabReasoning';

const VERDICTS: Record<Verdict, string> = {
  queued: 'Queued',
  expanded: 'Expanded',
  solved: 'Solved',
  depth: 'Depth limit',
  estimate: 'Over bound',
  repeat: 'Same face',
  duplicate: 'Duplicate',
  superseded: 'Shorter path',
  opposite: 'Opposite order',
};

interface Run {
  moves: string[];
  method: SearchMethod;
  preview?: boolean;
}

const INITIAL_RUN: Run = { moves: EXAMPLES[0].moves, method: 'ida', preview: true };
const NATIVE_EXAMPLE = "L' R2 D L' R2 B' L' U".split(' ');
const LESSONS: { label: string; method: SearchMethod; moves: string[] }[] = [
  { label: 'Breadth-first layers', method: 'bfs', moves: ['R', 'U'] },
  { label: 'A* priorities', method: 'astar', moves: ['R', 'U'] },
  { label: 'IDA* bound changes', method: 'ida', moves: EXAMPLES[1].moves },
  { label: 'All three databases', method: 'cpp', moves: NATIVE_EXAMPLE },
];
const FACES = ['U', 'D', 'L', 'R', 'F', 'B'];
const TURN_SUFFIXES = ['', "'", '2'];

export default function SearchLab() {
  const [scramble, setScramble] = useState(INITIAL_RUN.moves.join(' '));
  const [method, setMethod] = useState<SearchMethod>(INITIAL_RUN.method);
  const [run, setRun] = useState<Run | null>(INITIAL_RUN);
  const [result, setResult] = useState<{ run: Run; trace: SearchTrace } | null>(null);
  const [inputError, setInputError] = useState('');
  const [runError, setRunError] = useState('');
  const active = run && result?.run === run ? result : null;
  const working = Boolean(run && !active && !runError);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const input = params.get('scramble');
    if (!input) return;
    const parsed = parseAlgorithm(input.toUpperCase());
    if ('error' in parsed || parsed.moves.length === 0 || parsed.moves.length > MAX_LAB_TURNS) {
      setInputError(`The shared scramble is invalid. Enter up to ${MAX_LAB_TURNS} turns.`);
      return;
    }
    const requested = params.get('method');
    const chosen = requested && Object.prototype.hasOwnProperty.call(LAB_METHODS, requested)
      ? requested as SearchMethod : INITIAL_RUN.method;
    setScramble(parsed.moves.join(' '));
    setMethod(chosen);
    setRun({ moves: parsed.moves, method: chosen });
  }, []);

  useEffect(() => {
    if (!run) return;
    if (run.method === 'cpp') {
      const controller = new AbortController();
      runNativeTrace(run.moves, controller.signal).then((trace) => {
        if (!controller.signal.aborted) setResult({ run, trace });
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRunError(error instanceof TypeError ? 'Could not reach the C++ solver server.' :
            error instanceof Error ? error.message : 'The C++ search could not start.');
        }
      });
      return () => controller.abort();
    }
    let worker: Worker;
    try {
      worker = new Worker(new URL('../lib/searchLab.worker.ts', import.meta.url));
    } catch {
      setRunError('The search worker could not start. Run the search again to retry.');
      return;
    }
    worker.onmessage = ({ data }: MessageEvent<SearchTrace>) => {
      setResult({ run, trace: data });
      worker.terminate();
    };
    worker.onerror = () => {
      setRunError('The search stopped unexpectedly. Run the search again to retry.');
      worker.terminate();
    };
    worker.postMessage(run);
    return () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
  }, [run]);

  function start(moves: string[], chosen: SearchMethod = method) {
    setInputError('');
    setRunError('');
    setResult(null);
    setScramble(moves.join(' '));
    setMethod(chosen);
    setRun({ moves, method: chosen });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!scramble.trim()) {
      setInputError('Enter at least one turn, such as R U F2.');
      return;
    }
    const parsed = parseAlgorithm(scramble.toUpperCase());
    if ('error' in parsed) {
      setInputError(parsed.error);
      return;
    }
    if (parsed.moves.length > MAX_LAB_TURNS) {
      setInputError(`Enter up to ${MAX_LAB_TURNS} turns.`);
      return;
    }
    start(parsed.moves);
  }

  return (
    <div className="lab">
      <form className="lab-config bezel" onSubmit={onSubmit}>
        <div className="lab-config-row">
          <div>
            <label className="field-label" htmlFor="lab-scramble">Scramble</label>
            <input id="lab-scramble" className="form-field mono" value={scramble} spellCheck={false}
              autoComplete="off" autoCapitalize="characters" placeholder="R U F2"
              aria-invalid={Boolean(inputError)} aria-describedby={inputError ? 'lab-error' : 'lab-scramble-help'}
              onChange={(event) => { setScramble(event.target.value); setInputError(''); }} />
          </div>
          <div>
            <label className="field-label" htmlFor="lab-method">Search method</label>
            <select id="lab-method" className="form-field" value={method} aria-describedby="lab-method-help"
              onChange={(event) => setMethod(event.target.value as SearchMethod)}>
              {Object.entries(LAB_METHODS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
          <button className="key key-primary action" type="submit">Run search</button>
        </div>
        {inputError && <p id="lab-error" role="alert" className="lab-error">{inputError}</p>}
        <div className="lab-examples">
          <p id="lab-scramble-help">Enter turns from a solved cube. R turns the right face, R&apos; reverses it, and R2 turns it halfway.</p>
        </div>
        <p id="lab-method-help" className="lab-method-note">{LAB_METHODS[method].description}</p>
        <details className="lab-builder">
          <summary>Build a scramble with buttons</summary>
          <div className="lab-turn-pad" role="group" aria-label="Append turns to your scramble">
            {FACES.map((face) => (
              <div key={face}>
                {TURN_SUFFIXES.map((suffix) => {
                  const move = face + suffix;
                  return (
                    <button type="button" key={move} className="key mono" aria-label={`Add ${move}`}
                      onClick={() => {
                        setScramble((text) => [text.trim(), move].filter(Boolean).join(' '));
                        setInputError('');
                      }}>
                      {move}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="lab-builder-actions">
            <button type="button" className="key action" disabled={!scramble.trim()}
              onClick={() => { setScramble((text) => text.trim().split(/\s+/).slice(0, -1).join(' ')); setInputError(''); }}>
              Undo last turn
            </button>
            <button type="button" className="key action" disabled={!scramble}
              onClick={() => { setScramble(''); setInputError(''); }}>Clear scramble</button>
          </div>
        </details>
        <div className="lab-presets lab-lessons" role="group" aria-label="Search lessons">
          <strong>Try a lesson</strong>
          {LESSONS.map((lesson) => (
            <button type="button" className="key" key={lesson.method}
              onClick={() => start(lesson.moves, lesson.method)}>{lesson.label}</button>
          ))}
        </div>
      </form>

      {active ? (
        <Traversal {...active} onCompare={(chosen) => start(active.run.moves, chosen)} />
      ) : (
        <div className="lab-placeholder bezel">
          {working ? (
            <>
              <p role="status">Recording the search for <span className="mono">{run?.moves.join(' ')}</span>…</p>
              <button type="button" className="key action" onClick={() => setRun(null)}>Cancel</button>
            </>
          ) : <p role={runError ? 'alert' : 'status'}>{runError || 'Run a search to see its traversal.'}</p>}
        </div>
      )}
    </div>
  );
}

function Traversal({ run, trace, onCompare }: { run: Run; trace: SearchTrace; onCompare: (method: SearchMethod) => void }) {
  const [cursor, setCursor] = useState(() => {
    if (!run.preview) return 0;
    const fork = trace.events.findIndex(({ node }, index) => {
      const { depth, parent } = trace.nodes[node];
      const sibling = parent === null ? undefined : trace.nodes[parent].children[1];
      return depth >= 2 && sibling !== undefined && trace.nodes[sibling].openedAt <= index;
    });
    if (fork >= 0) return fork;
    const pass = trace.passes.find(({ root }) => trace.nodes[root].children.length >= 3);
    return pass ? trace.nodes[trace.nodes[pass.root].children[2]].openedAt : 0;
  });
  const [mode, setMode] = useState<'search' | 'solution' | null>(null);
  const [speed, setSpeed] = useState(440);
  const [sharedLink, setSharedLink] = useState('');
  const [copied, setCopied] = useState(false);
  const decisionPanel = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState<'native' | 'expanded' | null>(null);
  const [practice, setPractice] = useState<{ questions: PracticeQuestion[]; index: number; answer: PracticeAnswer | null } | null>(null);
  const question = practice?.questions[practice.index];
  const awaitingPrediction = Boolean(practice && practice.answer === null);
  const { initial, nodes, events, passes, solution, limitReached, native } = trace;
  const event = events[cursor];
  const node = nodes[event.node];
  const pass = passes[event.pass];
  const cuttingDatabase = event.verdict === 'estimate' ? cutoffDatabase(node, pass.bound) : -1;
  const databaseCounts = useMemo(() => {
    if (!native) return [];
    const counts = passes.map(() => [0, 0, 0]);
    for (const entry of events) {
      if (entry.verdict !== 'estimate') continue;
      const database = cutoffDatabase(nodes[entry.node], passes[entry.pass].bound);
      if (database >= 0) counts[entry.pass][database]++;
    }
    return counts;
  }, [events, native, nodes, passes]);
  const path = pathTo(nodes, event.node);
  const nextCut = useMemo(() => events.findIndex((entry, index) => index > cursor && isCutoff(entry.verdict)), [events, cursor]);
  const nextChoice = events.findIndex((entry, index) => index > cursor &&
    (entry.verdict === 'expanded' || entry.verdict === 'solved'));
  const frontier = useMemo(() => isFrontierMethod(run.method) ? frontierAt(trace, cursor) : undefined,
    [trace, cursor, run.method]);
  const last = events.length - 1;
  const solutionStep = solution?.indexOf(event.node) ?? -1;
  // Terminal positions still show the siblings the solver considered from their parent.
  const showChildren = node.children.length > 0 && event.verdict === 'expanded';
  const branchRoot = showChildren || node.parent === null ? event.node : node.parent;
  const branchNode = nodes[branchRoot];
  const cube = path.reduce((state, id) => {
    const move = nodes[id].move;
    return move === null ? state : applyMove(state, move);
  }, initial);
  const nearby = Math.min(Math.max(0, cursor - 2), Math.max(0, last - 4));

  useEffect(() => {
    if (!mode) return;
    const timer = window.setTimeout(() => {
      if (mode === 'search') {
        if (cursor >= last) setMode(null);
        else setCursor(cursor + 1);
      } else if (!solution || solutionStep >= solution.length - 1) {
        setMode(null);
      } else {
        const next = nodes[solution[solutionStep + 1]];
        setCursor(next.decidedAt ?? next.openedAt);
      }
    }, mode === 'search' ? speed : 580);
    return () => window.clearTimeout(timer);
  }, [cursor, last, mode, nodes, solution, solutionStep, speed]);

  useEffect(() => {
    function onFullscreenChange() {
      setFullscreen((before) => document.fullscreenElement === stage.current ? 'native' :
        before === 'native' ? null : before);
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (fullscreen !== 'expanded') return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setFullscreen(null);
    }
    document.addEventListener('keydown', onEscape);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', onEscape);
    };
  }, [fullscreen]);

  async function toggleFullscreen() {
    const target = stage.current;
    if (!target) return;
    if (document.fullscreenElement === target) {
      await document.exitFullscreen();
    } else if (fullscreen === 'expanded') {
      setFullscreen(null);
    } else if (target.requestFullscreen) {
      try {
        await target.requestFullscreen();
      } catch {
        setFullscreen('expanded');
      }
    } else {
      setFullscreen('expanded');
    }
  }

  function jump(step: number) {
    setMode(null);
    setCursor(step);
  }

  function startPractice() {
    const questions = buildPractice(trace, run.method);
    setPractice({ questions, index: 0, answer: null });
    setMode(null);
    if (questions.length > 0) jump(Math.max(0, questions[0].event - 1));
  }

  function answerPractice(answer: PracticeAnswer) {
    if (!practice || !question || practice.answer !== null) return;
    setPractice({ ...practice, answer });
    jump(question.event);
  }

  function nextQuestion() {
    if (!practice || practice.answer === null) return;
    const index = practice.index + 1;
    const next = practice.questions[index];
    if (!next) return;
    setPractice({ ...practice, index, answer: null });
    jump(Math.max(0, next.event - 1));
  }

  function inspect(id: number) {
    const target = nodes[id];
    jump(target.decidedAt ?? target.openedAt);
  }

  function selectBranch(id: number) {
    if (practice) {
      if (awaitingPrediction && question?.kind === 'next' && question.choices.includes(id)) answerPractice(id);
      return;
    }
    const target = nodes[id];
    // Keep the active timeline frame when a queued or finished child is already visible.
    const decision = target.decidedAt;
    jump(decision !== null && decision <= cursor ? decision : target.openedAt);
    decisionPanel.current?.focus();
  }

  function inspectReason(reasons: Verdict[], database?: number) {
    const matches = (entry: (typeof events)[number]) => entry.pass === event.pass && reasons.includes(entry.verdict)
      && (database === undefined || database === cutoffDatabase(nodes[entry.node], pass.bound));
    const next = events.findIndex((entry, index) => index > cursor && matches(entry));
    const position = next >= 0 ? next : events.findIndex(matches);
    if (position >= 0) {
      jump(position);
      decisionPanel.current?.focus();
    }
  }

  const toggleSearch = useCallback(() => {
    if (last === 0) return;
    if (mode === 'search') {
      setMode(null);
    } else {
      if (cursor === last) setCursor(0);
      setMode('search');
    }
  }, [cursor, last, mode]);

  useEffect(() => {
    if (!fullscreen || practice) return;
    function onPlaybackKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const element = event.target instanceof Element ? event.target : null;
      const control = element?.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"])');
      // Arrow keys keep the slider's native behavior. Space controls playback even after scrubbing.
      if (control && !(event.key === ' ' && control.matches('input[type="range"]'))) return;
      if (event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) toggleSearch();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const delta = event.key === 'ArrowLeft' ? -1 : 1;
        event.preventDefault();
        event.stopPropagation();
        setMode(null);
        setCursor((at) => Math.min(last, Math.max(0, at + delta)));
      }
    }
    document.addEventListener('keydown', onPlaybackKey, true);
    return () => document.removeEventListener('keydown', onPlaybackKey, true);
  }, [fullscreen, last, practice, toggleSearch]);

  function toggleSolution() {
    if (!solution) return;
    if (mode === 'solution') {
      setMode(null);
      return;
    }
    const root = nodes[solution[0]];
    setCursor(root.decidedAt ?? root.openedAt);
    setMode('solution');
  }

  async function copySetup() {
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set('scramble', run.moves.join(' '));
    url.searchParams.set('method', run.method);
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(true);
    } catch {
      setSharedLink(url.href);
    }
  }

  return (
    <section className="lab-traversal bezel" aria-labelledby="tree-title">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="tree-title">Search traversal</h2>
          <p className="lab-run-caption">{LAB_METHODS[run.method].name} <span aria-hidden>·</span> <span className="mono">{run.moves.join(' ')}</span></p>
        </div>
        <div className="lab-run-actions">
          <label className="lab-compare">
            <span className="sr-only">Try the same scramble with another method</span>
            <select className="form-field" value="" onChange={(e) => onCompare(e.target.value as SearchMethod)}>
              <option value="" disabled>Try another method</option>
              {Object.entries(LAB_METHODS).filter(([id]) => id !== run.method).map(([id, { name }]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </label>
          <button type="button" className="key action" onClick={copySetup}>{copied ? 'Setup link copied' : 'Copy setup link'}</button>
          <Link className="key action" href={`/solve/3x3?s=${serialize(initial)}`}>Open in solver</Link>
        </div>
      </div>
      {sharedLink && (
        <label className="lab-shared-link">
          Copy this setup link
          <input className="form-field mono" value={sharedLink} readOnly onFocus={(event) => event.target.select()} />
        </label>
      )}


      {limitReached && (
        <p className="lab-limit" role="status">
          {native ? `Replay shows the first ${native.limit.toLocaleString()} decisions. The C++ solver continued past this recording limit.`
            : `The run reached the ${MAX_TRACE_EVENTS.toLocaleString()}-event limit. Replay the recorded search or try a shorter scramble to see a full solution.`}
        </p>
      )}
      {native?.error && <p className="lab-limit" role="status">{native.error} The recorded decisions are available below.</p>}

      <div className={clsx('lab-stage', { 'lab-stage-expanded': fullscreen === 'expanded' })} ref={stage}>
        <div className="lab-stage-main">
          <SearchTree trace={trace} cursor={cursor} solutionPlaying={mode === 'solution'} onSelect={selectBranch}
            selectable={practice ? (awaitingPrediction && question?.kind === 'next' ? question.choices : []) : undefined}
            fullscreen={fullscreen !== null} onToggleFullscreen={toggleFullscreen} />
      <div className="lab-transport lab-tree-transport">
        {practice && (
          <div className="lab-practice-toggle">
            <button type="button" className="key action key-down" aria-pressed="true" onClick={() => setPractice(null)}>
              Exit practice
            </button>
            <span>Answer in the practice panel to reveal the next decision.</span>
          </div>
        )}
        {!practice && <>
        <div className="lab-transport-controls">
          <div className="lab-play-buttons" role="group" aria-label="Search playback">
            <button type="button" className="key action" disabled={cursor === 0} onClick={() => jump(0)}>Rewind</button>
            <button type="button" className="key icon-key" disabled={cursor === 0} onClick={() => jump(cursor - 1)}
              aria-label="Previous step" aria-keyshortcuts={fullscreen ? 'ArrowLeft' : undefined}>‹</button>
            <button type="button" className="key key-primary action" onClick={toggleSearch} disabled={events.length === 1}
              aria-keyshortcuts={fullscreen ? 'Space' : undefined}>
              {mode === 'search' ? 'Pause search' : cursor === last ? 'Replay search' : 'Play search'}
            </button>
            <button type="button" className="key icon-key" disabled={cursor === last} onClick={() => jump(cursor + 1)}
              aria-label="Next step" aria-keyshortcuts={fullscreen ? 'ArrowRight' : undefined}>›</button>
          </div>
          <button type="button" className="key action" title="Jump to the next position the search selects"
            disabled={nextChoice < 0} onClick={() => jump(nextChoice)}>Next choice</button>
          <button type="button" className="key action" title="Jump to the next discarded branch"
            disabled={nextCut < 0} onClick={() => jump(nextCut)}>Next prune</button>
          <button type="button" className="key action lab-practice-entry" aria-pressed="false"
            title="Predict what the solver will do next" onClick={startPractice}>Practice mode</button>
          <label className="lab-speed">Speed
            <select className="form-field" value={speed} onChange={(entry) => setSpeed(Number(entry.target.value))}>
              <option value={850}>Slow</option>
              <option value={440}>Normal</option>
              <option value={160}>Fast</option>
            </select>
          </label>
        </div>
        <label className="lab-timeline">
          <span className="sr-only">Traversal event</span>
          <input type="range" className="playback-range" min={0} max={last} value={cursor} disabled={last === 0}
            onChange={(entry) => jump(Number(entry.target.value))}
            aria-valuetext={`Event ${cursor + 1} of ${events.length}`} />
          <span className="mono">{(cursor + 1).toLocaleString()} / {events.length.toLocaleString()}</span>
        </label>
        {fullscreen && <p className="lab-shortcuts"><kbd>←</kbd> <kbd>→</kbd> Step <span aria-hidden>·</span> <kbd>Space</kbd> Play or pause</p>}
        </>}
      </div>
        </div>
        <aside className="lab-stage-inspector" aria-label="Current search step">
          {practice && (
            <SearchPractice trace={trace} method={run.method} question={question} index={practice.index}
              total={practice.questions.length} answer={practice.answer} onAnswer={answerPractice} onNext={nextQuestion} />
          )}
          {!awaitingPrediction && <SearchDecision trace={trace} index={cursor} method={run.method} frontier={frontier}
            playing={mode !== null} focusRef={decisionPanel} onJump={(step) => { setPractice(null); jump(step); }} />}
          {!awaitingPrediction && <details className="lab-tree-extra" open={cuttingDatabase >= 0 || undefined}>
            <summary>Cube and estimates</summary>
          <div className="lab-position cube-grid lab-tree-position">
            <div className="lab-cube-net" role="img" aria-label={`Cube after ${path.slice(1).map((id) => nodes[id].move).join(' ') || 'the initial scramble'}`}>
              {FACE_ORDER.map((_, face) => (
                <div className={`net-face-${face}`} key={face}>
                  {cube.slice(face * 9, face * 9 + 9).map((colour, index) => (
                    <i key={index} style={{ backgroundColor: COLOR_HEX[colour] }} />
                  ))}
                </div>
              ))}
            </div>
            <div className="lab-position-note">
              <span key={cursor} className={clsx('lab-verdict', { 'is-cut': isCutoff(event.verdict), 'is-solved': event.verdict === 'solved' })}>
                {VERDICTS[event.verdict]}
              </span>
              {node.patterns && (
                <dl className="lab-patterns" aria-label="Pattern database lookups">
                  {PATTERN_DATABASES.map((label, i) => (
                    <div key={label} className={clsx({ 'pattern-cut': i === cuttingDatabase })}>
                      <dt>{label}</dt>
                      <dd>{node.patterns![i] ?? 'Not checked'}{i === cuttingDatabase && ' · Cutoff'}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {!node.patterns && node.estimate !== null && (
                <details className="lab-estimate-details">
                  <summary>How is the estimate calculated?</summary>
                  <p>Count misplaced pieces, divide by the most a turn can affect, and round up. The largest result is the lower bound.</p>
                  <dl className="lab-patterns">
                    {estimateParts(cube).map(({ label, misplaced, perTurn, turns }) => (
                      <div key={label}><dt>{label}</dt><dd>⌈{misplaced} / {perTurn}⌉ = {turns}</dd></div>
                    ))}
                  </dl>
                </details>
              )}
            </div>
          </div>
          </details>}
        </aside>
      </div>

      {!practice && <details className="lab-run-details">
        <summary>Solution, passes and event log</summary>
        {branchNode.children.length > 0 && (
          <details className="lab-tree-extra lab-all-turns">
            <summary>All recorded turns from this branch</summary>
            <div role="group" aria-label="Recorded turns">
              {branchNode.children.map((id) => {
                const child = nodes[id];
                const decision = child.decidedAt;
                const verdict = decision !== null && decision <= cursor ? VERDICTS[events[decision].verdict] :
                  child.openedAt <= cursor ? 'Queued' : 'Later';
                return (
                  <button type="button" key={id} className="key action" aria-current={id === event.node ? 'step' : undefined}
                    onClick={() => selectBranch(id)}>
                    <strong className="mono">{child.move}</strong><span>{verdict}</span>
                  </button>
                );
              })}
            </div>
          </details>
        )}
        <aside className="lab-readouts" aria-label="Search details">
          <section className="lab-results">
            <h3>Solution path</h3>
            {solution ? (
              <>
                <div className="lab-solution" role="group" aria-label="Solution positions">
                  {solution.map((id, index) => (
                    <button type="button" key={id} className="key mono" aria-pressed={id === event.node}
                      aria-label={index === 0 ? 'Solution start' : `Solution move ${index}, ${nodes[id].move}`}
                      onClick={() => inspect(id)}>{nodes[id].move || 'Start'}</button>
                  ))}
                </div>
                <button type="button" className="key action" onClick={toggleSolution} disabled={solution.length === 1}>
                  {mode === 'solution' ? 'Pause solution' : 'Play solution'}
                </button>
              </>
            ) : native?.moves ? (
              <div>
                <p className="text-muted">Shortest solution found after the recorded events.</p>
                <p className="mono mt-1">{native.moves.join(' ')}</p>
              </div>
            ) : <p className="text-muted">No solution reached in this trace.</p>}
          </section>

          <section className="lab-pass">
            <h3>{pass.bound === null ? 'Run totals' : 'Search passes'}</h3>
            {pass.bound !== null && (
              <label>
                <span className="sr-only">Move bound</span>
                <select className="form-field" value={event.pass} onChange={(entry) => jump(passes[Number(entry.target.value)].start)}>
                  {passes.map((round, index) => <option key={round.bound} value={index}>Bound {round.bound} · {round.counts.expanded.toLocaleString()} expanded</option>)}
                </select>
              </label>
            )}
            <dl>
              <div><dt>{native && limitReached ? 'Recorded expansions' : 'Expanded'}</dt><dd>{pass.counts.expanded.toLocaleString()}</dd></div>
              {pass.bound !== null && (
                <div><dt><button type="button" className="lab-reason-check" disabled={pass.counts.depth + pass.counts.estimate === 0}
                  onClick={() => inspectReason(['depth', 'estimate'])}>Cut by bound</button></dt>
                  <dd>{(pass.counts.depth + pass.counts.estimate).toLocaleString()}</dd></div>
              )}
              {native && PATTERN_DATABASES.map((label, i) => (
                <div key={label} className="lab-cut-count">
                  <dt><button type="button" className="lab-reason-check" disabled={databaseCounts[event.pass][i] === 0}
                    onClick={() => inspectReason(['estimate'], i)}>{label}</button></dt>
                  <dd>{databaseCounts[event.pass][i].toLocaleString()}</dd>
                </div>
              ))}
              <div><dt><button type="button" className="lab-reason-check"
                disabled={pass.bound === null ? pass.counts.duplicate + pass.counts.superseded === 0 : pass.counts.repeat === 0}
                onClick={() => inspectReason(pass.bound === null ? ['duplicate', 'superseded'] : ['repeat'])}>
                {pass.bound === null ? 'Duplicate positions' : 'Same-face turns skipped'}
              </button></dt>
                <dd>{(pass.bound === null ? pass.counts.duplicate + pass.counts.superseded : pass.counts.repeat).toLocaleString()}</dd></div>
              {native && (
                <div><dt><button type="button" className="lab-reason-check" disabled={pass.counts.opposite === 0}
                  onClick={() => inspectReason(['opposite'])}>Opposite order skipped</button></dt>
                  <dd>{pass.counts.opposite.toLocaleString()}</dd></div>
              )}
            </dl>
          </section>

          <section className="lab-event-log">
            <h3>Event log</h3>
            <ol>
              {events.slice(nearby, nearby + 5).map((entry, index) => {
                const position = nearby + index;
                return (
                  <li key={position}>
                    <button type="button" className="key" aria-current={position === cursor ? 'step' : undefined}
                      onClick={() => jump(position)}>
                      <span className="mono">{position + 1}</span>
                      <strong className="mono">{nodes[entry.node].move || 'Start'}</strong>
                      <span>{VERDICTS[entry.verdict]}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        </aside>
      </details>}
    </section>
  );
}
