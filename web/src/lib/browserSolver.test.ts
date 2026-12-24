import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMove, createSolvedState, isSolved } from './cubeState';
import { BrowserSolver, type WorkerRequest } from './browserSolver';

// Stands in for the real worker: the test decides when its tables are built and whether a search ends.
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  terminated = false;
  solves: number[] = [];
  postMessage(message: WorkerRequest) {
    if (message.type === 'solve') this.solves.push(message.id);
  }
  terminate() { this.terminated = true; }
  ready() { this.onmessage?.({ data: { type: 'ready', scripts: [] } }); }
  answer() { this.onmessage?.({ data: { type: 'solved', id: this.solves.at(-1), moves: ["R'"], solveMs: 1 } }); }
}

describe('BrowserSolver timeouts', () => {
  const cube = applyMove(createSolvedState(), 'R');
  let workers: FakeWorker[];
  let solver: BrowserSolver;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {});
    vi.stubGlobal('Worker', FakeWorker);
    workers = [];
    solver = new BrowserSolver({
      createWorker: () => {
        workers.push(new FakeWorker());
        return workers.at(-1) as unknown as Worker;
      },
      encode: (state) => state,
      applyMove,
      isSolved,
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const timeOut = async () => {
    const result = expect(solver.solve(cube, 1000)).rejects.toThrow('Solver timed out');
    await vi.advanceTimersByTimeAsync(1000);
    await result;
  };

  it('replaces a worker stuck in a search, so the next solve is answered', async () => {
    solver.warmUp();
    workers[0].ready();
    await timeOut();
    expect(workers[0].terminated).toBe(true);

    const next = solver.solve(cube, 1000);
    expect(workers).toHaveLength(2);
    workers[1].ready();
    workers[1].answer();
    expect((await next).moves).toEqual(["R'"]);
  });

  it('keeps a worker that is still building its tables, so a slow device gets there', async () => {
    await timeOut();
    expect(workers[0].terminated).toBe(false);

    workers[0].ready();
    const next = solver.solve(cube, 1000);
    workers[0].answer();
    expect((await next).moves).toEqual(["R'"]);
    expect(workers).toHaveLength(1);
  });
});
