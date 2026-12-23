'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import Header from '@/components/Header';
import SegmentedControl from '@/components/SegmentedControl';
import ManualColorPicker from '@/components/ManualColorPicker';
import SolutionPlayer from '@/components/SolutionPlayer';
import WebcamScanner from '@/components/WebcamScanner';
import ImageUpload from '@/components/ImageUpload';
import { Color, CubeState, serialize, deserialize, parseAlgorithm } from '@/lib/cubeState';
import { solveBeginner, Stage } from '@/lib/beginnerSolver';
import RubiksCube3D from '@/components/RubiksCube3D';
import type { SolverStatus } from '@/lib/browserSolver';
import { PUZZLES, getPuzzle } from '@/lib/puzzles';
import { useReducedMotion } from '@/lib/useReducedMotion';

type SolveStatus = 'idle' | 'loading' | 'solved' | 'error';
type InputTab = 'manual' | 'notation' | 'camera' | 'upload';
// 'fast' is Instant (cubejs in the browser); 'fast-cpp' is this project's own
// two-phase in C++ on the backend.
type SolveMode = 'fast' | 'fast-cpp' | 'optimal' | 'beginner';
const usesBackend = (m: SolveMode) => m === 'optimal' || m === 'fast-cpp';

const SOLVERS: Record<SolveMode, { label: string; blurb: string }> = {
  fast: { label: 'Instant', blurb: 'A short solution in your browser using two-phase search.' },
  'fast-cpp': { label: 'Two-phase (server)', blurb: 'Run Kubrick’s C++ two-phase solver on the server.' },
  optimal: { label: 'Shortest solution', blurb: 'Find the fewest possible moves. Deep scrambles can exceed the server’s time limit.' },
  beginner: { label: 'Beginner', blurb: 'Follow seven named stages to solve the cube layer by layer.' },
};
const MODES: SolveMode[] = ['fast', 'beginner', 'optimal', 'fast-cpp'];
const INPUTS: { value: InputTab; label: string }[] = [
  { value: 'manual', label: 'Paint' },
  { value: 'notation', label: 'Notation' },
  { value: 'camera', label: 'Camera' },
  { value: 'upload', label: 'Photos' },
];

// What the IDA* backend reports about its search (see solver_api.cpp).
type SearchStats = {
  h: { corner: number; edge1: number; edge2: number };
  iterations: [bound: number, nodes: number][];
  nodes: number;
};
type SolveResult =
  | { moves: string[]; ms: number | null; stats?: SearchStats | null; stages?: Stage[] }
  | { error: string; stats?: SearchStats | null };

const formatMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

const MAX_SHUFFLE_DEPTH = 25;

export default function SolvePage({ puzzleId }: { puzzleId: string }) {
  const puzzle = getPuzzle(puzzleId)!;
  const [cubeState, setCubeState] = useState<CubeState>(puzzle.createSolvedState);
  const [activeColor, setActiveColor] = useState<Color>(2); // Red
  const [inputTab, setInputTab] = useState<InputTab>('manual');
  const [solveStatus, setSolveStatus] = useState<SolveStatus>('idle');
  const [results, setResults] = useState<Partial<Record<SolveMode, SolveResult>>>({});
  // Which solver's result the player shows, once both have run.
  const [shown, setShown] = useState<SolveMode>('fast');
  const [comparing, setComparing] = useState(false);
  const [compareMode, setCompareMode] = useState<SolveMode>('beginner');
  const cubeGenRef = useRef(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [slowLoad, setSlowLoad] = useState(false);
  // Defaults to 12 so Optimal mode (cost ~5-8x per extra move) still returns;
  // Fast mode handles any depth.
  const [shuffleDepth, setShuffleDepth] = useState(puzzle.defaultScrambleDepth);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [mode, setMode] = useState<SolveMode>('fast');
  const [solverStatus, setSolverStatus] = useState<SolverStatus>('loading');
  // What a scan corrected on its own. Kept until the next shuffle or solve
  // rather than cleared on edit, so painting a cell does not hide it.
  const [scanNotes, setScanNotes] = useState<string[]>([]);
  const [notation, setNotation] = useState('');
  const [notationError, setNotationError] = useState('');
  const [copied, setCopied] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  // A layer being turned by dragging a sticker on the 3D preview; applied to
  // the state once the animation finishes.
  const [movesCopied, setMovesCopied] = useState(false);
  const [showMoves, setShowMoves] = useState(false);
  const [turning, setTurning] = useState<string | null>(null);
  const resultRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();

  const n = puzzle.layers;
  const shownResult = results[shown];
  const solution = shownResult && 'moves' in shownResult ? shownResult.moves : [];
  const lastSolveMs = shownResult && 'moves' in shownResult ? shownResult.ms : null;

  // Build the in-browser solver's tables straight away. It takes a couple of
  // seconds in a worker, and starting now means it finishes long before the
  // user has finished entering their cube.
  useEffect(() => {
    const { solver } = puzzle;
    setSolverStatus(solver.getStatus());
    const unsubscribe = solver.onStatusChange(setSolverStatus);
    solver.warmUp();
    return unsubscribe;
  }, [puzzle]);

  // Load a shared cube from ?s=<54 colour letters>. Read from window.location
  // rather than useSearchParams, which would need a Suspense boundary.
  useEffect(() => {
    const shared = new URLSearchParams(window.location.search).get('s');
    if (!shared) return;
    const state = deserialize(shared);
    if (!state) {
      setValidationErrors(['The shared link does not contain a valid cube.']);
      return;
    }
    if (state.length !== 6 * puzzle.layers * puzzle.layers) {
      setValidationErrors([`The shared link is not a ${puzzle.name} cube.`]);
      return;
    }
    setCubeState(state);
    const { valid, errors } = puzzle.validate(state);
    if (!valid) setValidationErrors(errors);
  }, [puzzle]);

  // In one column the result lands below the Solve button, off screen: bring it up.
  // Side by side (desktop) it is already in view and nothing moves.
  useEffect(() => {
    const el = resultRef.current;
    if (solveStatus !== 'solved' || !el) return;
    if (el.getBoundingClientRect().top > window.innerHeight * 0.5) {
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  }, [solveStatus, reduced]);

  // Only wake the optimal backend if the user actually wants it - on a free
  // tier it sleeps after 15 minutes and takes about a minute to come back.
  useEffect(() => {
    if (!usesBackend(mode)) return;
    const backendUrl = process.env.NEXT_PUBLIC_SOLVER_API_URL || '';
    fetch(`${backendUrl}/health`).catch(() => {});
  }, [mode]);

  useEffect(() => {
    if (solveStatus !== 'loading') return;
    const timer = setTimeout(() => setSlowLoad(true), 8000);
    return () => clearTimeout(timer);
  }, [solveStatus]);

  useEffect(() => () => abortRef.current?.abort(), []);

  function finishTurn() {
    if (!turning) return;
    const next = puzzle.applyMove(cubeState, turning);
    setTurning(null);
    handleStateChange(next);
  }

  // Painting on the 3D preview; same rules as the flat net (3x3 centres are fixed).
  function paintSticker(index: number) {
    if (n === 3 && index % 9 === 4) return;
    const next = [...cubeState];
    next[index] = activeColor;
    handleStateChange(next);
  }

  // The notation box describes the current cube only when the cube came from
  // notation or a shuffle; any other change clears it so it never goes stale.
  function handleStateChange(next: CubeState, nextNotation = '') {
    setCubeState(next);
    setNotation(nextNotation);
    setNotationError('');
    setValidationErrors([]);
    setScanNotes([]);
    // Results belong to one cube. Bumping the generation also drops any solve
    // still in flight for the previous cube when it lands.
    cubeGenRef.current++;
    abortRef.current?.abort();
    setResults({});
    setCopied(false);
    setShareUrl('');
    setComparing(false);
    setSolveStatus('idle');
  }

  // A scan that failed validation still lands here, so it can be fixed by hand.
  function handleScanned(state: CubeState, notes: string[]) {
    handleStateChange(state);
    setValidationErrors(puzzle.validate(state).errors);
    setScanNotes(notes);
    setInputTab('manual');
  }

  function handleShuffle() {
    setInputTab('manual');
    const { state, moves } = puzzle.generateScramble(shuffleDepth);
    handleStateChange(state, moves.join(' '));
    setScanNotes([]);
  }

  function handleApplyNotation() {
    const parsed = parseAlgorithm(notation);
    if ('error' in parsed) {
      setNotationError(parsed.error);
      return;
    }
    handleStateChange(parsed.moves.reduce(puzzle.applyMove, puzzle.createSolvedState()), notation);
    setInputTab('manual');
  }

  async function handleCopyLink() {
    const url = `${location.origin}/solve/${puzzle.id}?s=${serialize(cubeState)}`;
    const gen = cubeGenRef.current;
    try {
      await navigator.clipboard.writeText(url);
      if (gen === cubeGenRef.current) setCopied(true);
    } catch {
      if (gen === cubeGenRef.current) setShareUrl(url);
    }
  }

  async function handleCopyMoves() {
    try {
      await navigator.clipboard.writeText(solution.join(' '));
      setMovesCopied(true);
    } catch {
      setShowMoves(true);
    }
  }

  function handleCancel() {
    cubeGenRef.current++;
    abortRef.current?.abort();
    setSolveStatus('idle');
    setComparing(false);
  }

  function cancelComparison() {
    cubeGenRef.current++;
    abortRef.current?.abort();
    setComparing(false);
  }

  // Never throws. Returns null only when the request was cancelled.
  async function solveWith(which: SolveMode): Promise<SolveResult | null> {
    if (which === 'beginner') {
      try {
        const started = performance.now();
        const stages = solveBeginner(cubeState);
        return { moves: stages.flatMap((st) => st.moves), ms: performance.now() - started, stages };
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'Solver failed' };
      }
    }

    if (which === 'fast') {
      try {
        const { moves, solveMs } = await puzzle.solver.solve(cubeState);
        return { moves, ms: solveMs };
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'Solver failed' };
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const backendUrl = process.env.NEXT_PUBLIC_SOLVER_API_URL || '';
      const res = await fetch(`${backendUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cubeState: serialize(cubeState), mode: which === 'fast-cpp' ? 'fast' : 'optimal' }),
        signal: controller.signal,
      });
      const data = await res.json();
      // An older backend sends no stats; the report panel just stays hidden.
      const stats = (data.stats ?? null) as SearchStats | null;
      if (data.success) {
        return {
          moves: data.moves as string[],
          ms: typeof data.elapsedMs === 'number' ? data.elapsedMs : null,
          stats,
        };
      }
      return { error: data.error ?? 'Solver returned an error', stats };
    } catch (err) {
      if ((err as Error).name === 'AbortError') return null;
      return {
        error: navigator.onLine
          ? 'Network error — cannot reach the solver server.'
          : "You're offline. Instant and Beginner still work without a connection.",
      };
    }
  }

  async function handleSolve() {
    setScanNotes([]);
    const { valid, errors } = puzzle.validate(cubeState);
    if (!valid) {
      setInputTab('manual');
      setValidationErrors(errors);
      return;
    }
    setValidationErrors([]);
    setSolveStatus('loading');
    setSlowLoad(false);
    setMovesCopied(false);
    setShowMoves(false);
    setResults({});

    const gen = cubeGenRef.current;
    const result = await solveWith(mode);
    if (!result || gen !== cubeGenRef.current) return;

    setResults({ [mode]: result });
    setShown(mode);
    setCompareMode(mode === 'beginner' ? 'fast' : 'beginner');
    if ('error' in result) {
      setErrorMsg(result.error);
      setSolveStatus('error');
    } else {
      setSolveStatus('solved');
    }
  }

  async function handleCompare() {
    const gen = cubeGenRef.current;
    setComparing(true);
    const result = await solveWith(nextComparison);
    if (gen !== cubeGenRef.current) return;
    setComparing(false);
    if (!result) return;
    setResults((prev) => ({ ...prev, [nextComparison]: result }));
  }

  const busy = solveStatus === 'loading';
  const locked = busy || comparing || turning !== null;
  const canEdit = inputTab === 'manual' && !locked;
  const inputOptions = puzzle.scan ? INPUTS : INPUTS.slice(0, 2);
  // 'idle' after mount means the worker crashed; the next solve starts a fresh one.
  const instantReady = solverStatus === 'ready' || solverStatus === 'idle';
  const ready = mode !== 'fast' || instantReady;
  const availableComparisons = MODES.filter((method) => method !== shown);
  const nextComparison = compareMode === shown ? availableComparisons.find((method) => !results[method]) ?? availableComparisons[0] : compareMode;
  const comparisonResult = results[nextComparison];

  function selectResult(method: SolveMode) {
    setShown(method);
    setMovesCopied(false);
    setShowMoves(false);
  }

  return (
    <>
      <Header />
      <main className="page-width workspace-page">
        <div className="page-heading">
          <div>
            <h1>Solve your cube</h1>
            <p>Enter your stickers or scramble, then follow the solution one turn at a time.</p>
          </div>
          <nav aria-label="Cube size" className="puzzle-switch">
            {PUZZLES.map((p) => (
              <Link key={p.id} href={`/solve/${p.id}`} aria-current={p.id === puzzle.id ? 'page' : undefined}
                className={clsx('key action', p.id === puzzle.id && 'key-down')}>
                {p.layers}×{p.layers}
              </Link>
            ))}
          </nav>
        </div>

        <div className="workspace-grid">
          <section className="bezel input-panel" aria-labelledby="input-title">
            <div className="workspace-panel-heading">
              <h2 id="input-title">Cube input</h2>
              <button type="button" onClick={handleShuffle} disabled={locked} className="key action">Random scramble</button>
            </div>
            <fieldset disabled={locked} className="input-fields">
              <SegmentedControl label="Input method" value={inputTab} onChange={setInputTab} options={inputOptions} stretch />
              <div className="input-body">
                {inputTab === 'manual' && (
                  <ManualColorPicker state={cubeState} onChange={handleStateChange}
                    activeColor={activeColor} onActiveColorChange={setActiveColor} />
                )}
                {inputTab === 'notation' && (
                  <div className="flex flex-col gap-3">
                    <label htmlFor="notation" className="text-sm text-muted">
                      Enter turns starting from a solved cube. Use U, L, F, R, B or D, with &apos; for a counterclockwise turn or 2 for a half turn.
                    </label>
                    <textarea id="notation" value={notation}
                      onChange={(event) => { setNotation(event.target.value); setNotationError(''); }}
                      placeholder="R U R' U' F2" rows={4} spellCheck={false} className="form-field mono w-full" />
                    {notationError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{notationError}</p>}
                    <button type="button" onClick={handleApplyNotation} className="key self-start action">Apply scramble</button>
                  </div>
                )}
                {inputTab === 'camera' && <WebcamScanner onComplete={handleScanned} onCancel={() => setInputTab('manual')} />}
                {inputTab === 'upload' && <ImageUpload onComplete={handleScanned} />}
              </div>
              {scanNotes.length > 0 && inputTab === 'manual' && (
                <div className="feedback-box text-amber-800 dark:text-amber-300" role="status">
                  <strong>Check the scan adjustments</strong>
                  <ul>{scanNotes.map((note) => <li key={note}>{note}</li>)}</ul>
                </div>
              )}
            </fieldset>
            {validationErrors.length > 0 && (
              <div className="feedback-box workspace-feedback text-red-700 dark:text-red-300" role="alert">
                <strong>Check your cube</strong>
                <ul>{validationErrors.map((error, i) => <li key={i}>{error}</li>)}</ul>
              </div>
            )}
            {inputTab === 'manual' && <div className="solver-options">
              <div className="solve-method-row">
                {puzzle.optimalBackend && <div>
                  <label className="field-label" htmlFor="solver-method">Solving method</label>
                  <select id="solver-method" className="form-field" value={mode} disabled={locked}
                    onChange={(event) => setMode(event.target.value as SolveMode)} aria-describedby="method-description">
                    {MODES.map((method) => <option key={method} value={method}>{SOLVERS[method].label}</option>)}
                  </select>
                </div>}
                <button type="button" onClick={handleSolve} disabled={locked || !ready} className="key key-primary action">
                  {busy ? 'Finding solution…' : !ready ? (solverStatus === 'unavailable' ? 'Solver unavailable' : 'Preparing solver…') : 'Find solution'}
                </button>
              </div>
              <p id="method-description" className="text-sm text-muted">
                {puzzle.optimalBackend ? SOLVERS[mode].blurb : 'The 2×2 solver finds the shortest sequence in your browser.'}
              </p>
              <details className="scramble-settings">
                <summary>Scramble settings</summary>
                <label htmlFor="shuffle-depth">Random turns</label>
                <input id="shuffle-depth" type="number" min={1} max={MAX_SHUFFLE_DEPTH} value={shuffleDepth}
                  disabled={locked} className="form-field"
                  onChange={(event) => setShuffleDepth(Math.max(1, Math.min(MAX_SHUFFLE_DEPTH, Math.trunc(Number(event.target.value)) || 1)))} />
              </details>
              {busy && usesBackend(mode) && <button type="button" onClick={handleCancel} className="key action justify-self-start">Cancel</button>}
              {!ready && solverStatus === 'unavailable' && (
                <p className="text-sm text-amber-800 dark:text-amber-300" role="status">
                  {puzzle.optimalBackend ? 'The browser solver could not start. Try Beginner or a server method.' : 'Refresh the page to try starting the 2×2 solver again.'}
                </p>
              )}
              {busy && slowLoad && usesBackend(mode) && (
                <p className="text-sm text-muted" role="status">The server is taking longer than usual. It may be starting up or working through a deep search.</p>
              )}
              {solveStatus === 'error' && <p className="feedback-box text-red-700 dark:text-red-300" role="alert">{errorMsg}</p>}
              {solveStatus === 'error' && shownResult?.stats && <SearchReport stats={shownResult.stats} />}
            </div>}
          </section>

          <section ref={resultRef} className="bezel preview-panel" aria-labelledby="preview-title">
            <div className="workspace-panel-heading">
              <h2 id="preview-title">{solveStatus === 'solved' ? 'Your solution' : 'Cube preview'}</h2>
              <button type="button" onClick={handleCopyLink} className="key action">{copied ? 'Link copied' : 'Copy link'}</button>
            </div>
            {shareUrl && (
              <div className="p-4">
                <label htmlFor="cube-link" className="field-label">Share this cube</label>
                <input id="cube-link" className="form-field w-full" value={shareUrl} readOnly onFocus={(event) => event.target.select()} />
              </div>
            )}
            {solveStatus === 'solved' && solution.length > 0 ? (
              <>
                <div className="result-meta">
                  <div><strong>{solution.length}</strong><span>moves</span></div>
                  {lastSolveMs !== null && <div><strong>{formatMs(lastSolveMs)}</strong><span>search time</span></div>}
                  {puzzle.optimalBackend && <span>{SOLVERS[shown].label}</span>}
                </div>
                <SolutionPlayer key={shown} initialState={cubeState} moves={solution}
                  stages={shownResult && 'moves' in shownResult ? shownResult.stages : undefined} />
                <div className="result-tools">
                  <button type="button" onClick={handleCopyMoves} className="key action">{movesCopied ? 'Moves copied' : 'Copy moves'}</button>
                  {showMoves && <input aria-label="Solution moves" className="form-field mono w-full" value={solution.join(' ')} readOnly onFocus={(event) => event.target.select()} />}
                  {puzzle.optimalBackend && (
                    <div className="compare-panel">
                      <label className="field-label" htmlFor="compare-method">Compare on the same cube</label>
                      <div className="compare-controls">
                        <select id="compare-method" className="form-field" disabled={comparing}
                          value={nextComparison} onChange={(event) => setCompareMode(event.target.value as SolveMode)}>
                          {availableComparisons.map((method) => <option key={method} value={method}>{SOLVERS[method].label}</option>)}
                        </select>
                        <button type="button" onClick={handleCompare}
                          disabled={comparing || (nextComparison === 'fast' && !instantReady) || Boolean(comparisonResult && 'moves' in comparisonResult)}
                          className="key action">{comparing ? 'Comparing…' : 'Compare'}</button>
                        {comparing && usesBackend(nextComparison) && (
                          <button type="button" onClick={cancelComparison} className="key action">Cancel</button>
                        )}
                      </div>
                      <ComparisonResults results={results} shown={shown} busy={comparing} onShow={selectResult} />
                    </div>
                  )}
                  {shownResult?.stats && <SearchReport stats={shownResult.stats} />}
                </div>
              </>
            ) : (
              <>
                <div className="preview-canvas cube-grid cube-stage">
                  <RubiksCube3D interactive zoom={0.98} state={cubeState} move={turning}
                    animDuration={250} onMoveComplete={finishTurn}
                    onStickerClick={canEdit ? paintSticker : undefined}
                    onFaceTurn={canEdit ? (move) => { setTurning(move); return true; } : undefined} />
                </div>
                <p className="preview-caption text-sm text-muted" aria-live="polite">
                  {solveStatus === 'solved' ? 'This cube is already solved.' :
                    canEdit ? 'Tap a sticker to paint it. Drag a sticker to turn its layer.' :
                    'Drag the background to rotate the cube.'}
                </p>
              </>
            )}
          </section>
        </div>
        <div className="workspace-footer">
          <Link href="/learn" className="text-link">How do the solvers work?</Link>
        </div>
      </main>
    </>
  );
}

function ComparisonResults({ results, shown, busy, onShow }: {
  results: Partial<Record<SolveMode, SolveResult>>;
  shown: SolveMode;
  busy: boolean;
  onShow: (mode: SolveMode) => void;
}) {
  const methods = MODES.filter((method) => results[method]);
  if (methods.length < 2) return null;
  const maxMoves = Math.max(1, ...methods.map((method) => {
    const result = results[method];
    return result && 'moves' in result ? result.moves.length : 0;
  }));
  return (
    <div className="comparison-results" aria-label="Solver results">
      {methods.map((method) => {
        const result = results[method]!;
        if ('error' in result) return (
          <div className="feedback-box text-red-700 dark:text-red-300" key={method}>
            <strong>{SOLVERS[method].label}</strong>
            <p>{result.error}</p>
            {result.stats && <SearchReport stats={result.stats} />}
          </div>
        );
        return (
          <button key={method} type="button" disabled={busy} aria-pressed={method === shown}
            onClick={() => onShow(method)} className="key comparison-result">
            <span><strong>{SOLVERS[method].label}</strong> {method === shown && ' • Selected'}</span>
            <span>{result.moves.length} moves{result.ms !== null && ` / ${formatMs(result.ms)}`}</span>
            <span className="metric-track" aria-hidden><span style={{ width: `${100 * result.moves.length / maxMoves}%` }} /></span>
          </button>
        );
      })}
    </div>
  );
}

function SearchReport({ stats }: { stats: SearchStats }) {
  const { corner, edge1, edge2 } = stats.h;
  const start = Math.max(corner, edge1, edge2);
  const max = Math.max(1, ...stats.iterations.map(([, nodes]) => nodes));
  return (
    <details className="search-report">
      <summary>Search report</summary>
      <div className="search-report-body">
        <p>Pattern databases gave lower bounds of {corner} for corners and {edge1} and {edge2} for the two edge groups. The search started at the largest bound, {start} moves.</p>
        <table>
          <caption className="sr-only">Nodes expanded per search bound</caption>
          <thead><tr><th scope="col">Bound</th><th scope="col">Nodes expanded</th></tr></thead>
          <tbody>
            {stats.iterations.map(([bound, nodes]) => (
              <tr key={bound}>
                <th scope="row">{bound} moves</th>
                <td><span className="metric-track" aria-hidden><span style={{ width: `${100 * nodes / max}%` }} /></span>{nodes.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p><strong>{stats.nodes.toLocaleString()}</strong> total nodes expanded.</p>
        <Link href="/learn" className="text-link">Inspect pruning in the search lab</Link>
      </div>
    </details>
  );
}
