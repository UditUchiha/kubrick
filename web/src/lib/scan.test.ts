import { describe, it, expect } from 'vitest';
import { COLOR_HEX, generateScramble } from './cubeState';
import type { RGB } from './colorClassifier';
import { finishScan, shownColors } from './scan';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;

// Two stickers read as each other's colour, as glare does to red and orange.
function swappedScan() {
  const { state } = generateScramble(25);
  const a = 0;
  const b = state.findIndex((c, i) => i >= 9 && i % 9 !== 4 && c !== state[a]);
  const samples = state.map((c) => rgb(COLOR_HEX[c]));
  [samples[a], samples[b]] = [samples[b], samples[a]];
  // Each face's own guess is right, so only the whole-cube check knows about the swap.
  const faces = [0, 1, 2, 3, 4, 5].map((f) => ({
    samples: samples.slice(f * 9, f * 9 + 9), colors: state.slice(f * 9, f * 9 + 9),
  }));
  return { state, samples, faces, a, b };
}

describe('correcting a scan', () => {
  it('shows the colours that will be checked once all six faces are in', () => {
    const { state, samples, faces, a, b } = swappedScan();
    const shown = faces.flatMap((_, f) => shownColors(faces, f, {}));
    expect(shown[a]).toBe(state[b]);
    expect(shown[b]).toBe(state[a]);
    expect(finishScan(samples, { [a]: state[a], [b]: state[b] }).state).toEqual(state);
  });

  it('shows a face\'s own guess while faces are missing', () => {
    const { faces } = swappedScan();
    expect(shownColors([faces[0], null, null, null, null, null], 0, {})).toEqual(faces[0].colors);
  });

  it('frees the colour a correction replaces', () => {
    const { state } = generateScramble(25);
    // Ten stickers look white, so one true white is squeezed out by the quota.
    const samples = state.map((c) => rgb(COLOR_HEX[c]));
    const red = state.findIndex((c, i) => i % 9 !== 4 && c === 2);
    samples[red] = rgb(COLOR_HEX[0]);
    const white = state.map((c, i) => (c === 0 && i % 9 !== 4 ? i : -1)).filter((i) => i >= 0);
    white.forEach((i) => { samples[i] = [250, 235, 235]; });
    expect(finishScan(samples, { [red]: 2 })).toEqual({ state, errors: [], notes: [] });
  });
});
