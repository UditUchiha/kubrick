const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SOLVED = [...'WGRBOY'].map((c) => c.repeat(9)).join('');

async function startServer(t, port, env) {
  const server = spawn(process.execPath, [path.join(__dirname, 'index.js')], { env: { ...process.env, PORT: port, ...env }, stdio: 'ignore' });
  t.after(() => server.kill());
  const url = `http://localhost:${port}`;
  const health = () => fetch(`${url}/health`).then((r) => r.json(), () => null);
  const until = async (ok) => {
    for (let i = 0; i < 200; i++) {
      if (ok(await health())) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail('server did not reach the expected state');
  };
  const solve = (signal) => fetch(`${url}/api/solve`, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cubeState: SOLVED }),
  });
  await until(Boolean);
  return { solve, until };
}

test('a missing solver binary answers 503 instead of hanging', async (t) => {
  const { solve } = await startServer(t, 3491, { SOLVER_PATH: path.join(__dirname, 'no-such-solver') });
  const res = await solve(AbortSignal.timeout(5000));
  assert.strictEqual(res.status, 503);
});

test('a cancelled request leaves the queue, or stops its running search', async (t) => {
  // Stands in for solver_api: gets ready, then answers only a CANCEL.
  const fake = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kubrick-')), 'solver.js');
  fs.writeFileSync(fake, "console.error('READY'); process.stdin.on('data', (d) => String(d).includes('CANCEL') && console.log('ERROR: Cancelled'));");
  t.after(() => fs.rmSync(path.dirname(fake), { recursive: true }));
  const { solve, until } = await startServer(t, 3492, { SOLVER_PATH: process.execPath, CORNER_DB_PATH: fake });
  await until((h) => h?.solverReady);

  const running = new AbortController();
  const queued = new AbortController();
  solve(running.signal).catch(() => {});
  await until((h) => h?.busy);
  solve(queued.signal).catch(() => {});
  await until((h) => h?.queueDepth === 1);
  queued.abort();
  await until((h) => h?.queueDepth === 0);
  running.abort();
  await until((h) => h?.busy === false);
});
