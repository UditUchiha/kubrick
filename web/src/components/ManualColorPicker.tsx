'use client';

import {
  type Color, type Face, type CubeState, COLOR_HEX, COLOR_NAMES, FACE_NAMES,
  setCell, createSolvedState, cubeSize,
} from '@/lib/cubeState';

interface Props {
  state: CubeState;
  onChange: (state: CubeState) => void;
  activeColor: Color;
  onActiveColorChange: (color: Color) => void;
}

const PALETTE: Color[] = [0, 1, 2, 3, 4, 5];

export default function ManualColorPicker({ state, onChange, activeColor, onActiveColorChange }: Props) {
  const n = cubeSize(state);

  return (
    <div className="cube-editor">
      <p className="text-sm text-muted">
        {n === 3 ? 'Hold your cube with white on top and red facing you. Pick a colour and paint the matching stickers.' :
          'Pick a colour and paint the stickers to match your cube.'}
      </p>
      <div className="palette-row">
        <div className="palette" role="group" aria-label="Sticker colour">
          {PALETTE.map((color) => (
            <button key={color} type="button" onClick={() => onActiveColorChange(color)}
              aria-label={COLOR_NAMES[color]} aria-pressed={activeColor === color} title={COLOR_NAMES[color]}>
              <span style={{ backgroundColor: COLOR_HEX[color] }} />
            </button>
          ))}
        </div>
        <button type="button" id="reset-cube-btn" onClick={() => onChange(createSolvedState(n))} className="key action">Reset</button>
      </div>
      <div className={n === 2 ? 'cube-net pocket-net' : 'cube-net'}>
        {FACE_NAMES.map((name, face) => (
          <div className={`net-face net-face-${face}`} key={name}>
            <div className="net-face-label">{name}</div>
            <div className="net-stickers" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
              {Array.from({ length: n * n }, (_, index) => {
                const row = Math.floor(index / n);
                const col = index % n;
                const fixed = n === 3 && index === 4;
                const color = state[face * n * n + index];
                return (
                  <button key={index} type="button" id={`cell-f${face}-r${row}-c${col}`} disabled={fixed}
                    onClick={() => onChange(setCell(state, face as Face, row, col, activeColor))}
                    aria-label={fixed ? `${name} centre, ${COLOR_NAMES[color]}, fixed` :
                      `${name}, row ${row + 1}, column ${col + 1}, ${COLOR_NAMES[color]}`}
                    style={{ backgroundColor: COLOR_HEX[color] }}>
                    {fixed && <span className="fixed-centre" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
