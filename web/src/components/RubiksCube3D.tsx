'use client';

import React, { useRef, useEffect, useLayoutEffect, useState, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CubeState, COLOR_HEX, createSolvedState, cubeSize } from '@/lib/cubeState';
import { inverseMove, resolveFaceDrag, FaceDrag, Vec3 } from '@/lib/faceTurn';

interface Props {
  state?: CubeState;
  /** Allow drag-to-orbit. Off by default so decorative cubes don't trap scroll. */
  interactive?: boolean;
  move?: string | null;
  animDuration?: number;
  onMoveComplete?: () => void;
  /** Called with the 0-53 state index of a clicked sticker. Drags don't count. */
  onStickerClick?: (index: number) => void;
  /**
   * Called with the move a drag on a sticker asks for ("R", "U'"...). The caller
   * animates it via `move`, straight away so the layer carries on from where the
   * drag left it. Return false to refuse it, and the layer springs back.
   */
  onFaceTurn?: (move: string) => boolean | void;
  /** Camera zoom: 1 frames the cube with room to orbit, larger fills more of the canvas. */
  zoom?: number;
  /** Accessible description of what the cube shows. */
  label?: string;
}

/** Without WebGL the canvas throws; keep the rest of the page working. */
class CanvasBoundary extends React.Component<{ children: React.ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <p className="canvas-fallback">The 3D cube needs WebGL, which is turned off or missing in this browser.</p>
      : this.props.children;
  }
}

// Pointer travel in px under which a press counts as a click, not a drag to orbit.
const CLICK_SLOP = 5;
// Pointer travel in px before a drag on a sticker picks the layer it turns.
const TURN_LOCK_PX = 8;
// Drag length, in cubies, that turns a layer a full quarter.
const CUBIES_PER_QUARTER = 1.5;
// Past this fraction of a quarter, letting go finishes the turn; short of it the layer springs back.
const TURN_COMMIT = 0.3;
// How long a finished drag waits for the caller to play its move before springing back.
const COMMIT_WAIT_MS = 500;
const RETURN_MS = 180;
const ORBIT_RAD_PER_PX = 0.008;
const ORBIT_TILT_MAX = 1.2;
const CAMERA_POSITION = [4.1, 3.6, 5.9];

// Outward normal of each face, in cube coordinates.
const FACE_NORMALS: Record<string, Vec3> = {
  U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], L: [-1, 0, 0], R: [1, 0, 0],
};

/** A sticker under a pointer-down: enough to turn a drag into a move. */
interface Grab {
  normal: Vec3;
  pos: Vec3;
  point: THREE.Vector3; // world-space hit point
}

/**
 * A layer under the pointer. Pointer handlers write it and the render loop
 * reads it every frame, so dragging re-renders nothing.
 */
interface LiveTurn {
  /** The quarter turn a forward drag makes; its layer is the one shown turning. */
  move: string;
  /** Signed fraction of `move` shown now, -1 to 1. */
  progress: number;
  /** drag: following the pointer. commit: released, waiting for the caller to play `committed`. return: springing back. */
  phase: 'drag' | 'commit' | 'return';
  committed: string | null;
  since: number;
  returnFrom: number;
}

// Internal colour index -> hex. Index order is U, L, F, R, B, D.
const FACE_COLORS = [
  COLOR_HEX[0], // White
  COLOR_HEX[1], // Green
  COLOR_HEX[2], // Red
  COLOR_HEX[3], // Blue
  COLOR_HEX[4], // Orange
  COLOR_HEX[5], // Yellow
];

const STICKER_OFFSET = 0.503; // Keep stickers clear of the cubie faces even at grazing angles.

/*
 * One rounded-square sticker geometry and one material per colour, shared by
 * all 54 stickers. Previously every sticker built its own PlaneGeometry and
 * MeshStandardMaterial and every cubie its own BoxGeometry, so a cube was ~80
 * geometries and ~80 materials — all rebuilt whenever the state changed, which
 * on the solution player is once per move.
 */
function useCubeResources() {
  const resources = useMemo(() => {
    const size = 0.84;
    const radius = 0.13;
    const half = size / 2;
    const inner = half - radius;

    const shape = new THREE.Shape();
    shape.moveTo(-inner, -half);
    shape.lineTo(inner, -half);
    shape.quadraticCurveTo(half, -half, half, -inner);
    shape.lineTo(half, inner);
    shape.quadraticCurveTo(half, half, inner, half);
    shape.lineTo(-inner, half);
    shape.quadraticCurveTo(-half, half, -half, inner);
    shape.lineTo(-half, -inner);
    shape.quadraticCurveTo(-half, -half, -inner, -half);

    const stickerGeometry = new THREE.ShapeGeometry(shape, 6);
    const cubieGeometry = new RoundedBoxGeometry(1, 1, 1, 3, 0.07);

    const stickerMaterials = FACE_COLORS.map(
      (hex) =>
        new THREE.MeshStandardMaterial({
          color: hex,
          roughness: 0.38,
          metalness: 0.02,
          side: THREE.DoubleSide,
        })
    );

    // The sticker under a mouse that can grab it: the same colour, lit from within.
    const hoverMaterials = stickerMaterials.map((m) => {
      const lit = m.clone();
      lit.emissive.copy(m.color);
      lit.emissiveIntensity = 0.5;
      return lit;
    });

    const cubieMaterial = new THREE.MeshStandardMaterial({
      color: '#0b0b10',
      roughness: 0.75,
      metalness: 0.05,
    });

    return { stickerGeometry, cubieGeometry, stickerMaterials, hoverMaterials, cubieMaterial };
  }, []);

  // Three.js resources are not garbage collected; release them with the cube.
  useEffect(() => {
    return () => {
      resources.stickerGeometry.dispose();
      resources.cubieGeometry.dispose();
      resources.stickerMaterials.forEach((m) => m.dispose());
      resources.hoverMaterials.forEach((m) => m.dispose());
      resources.cubieMaterial.dispose();
    };
  }, [resources]);

  return resources;
}

type Resources = ReturnType<typeof useCubeResources>;

type Pos = { x: number; y: number; z: number };

/*
 * Which sticker of which face a cubie shows, as a function of its grid
 * position. Coordinates run from -h to h, where h = (n-1)/2 (1 on a 3x3, 0.5
 * on a 2x2). Row/column match the state layout: on U, row 0 is the back row;
 * on every side face, row 0 is the top row and column 0 is the left edge as
 * seen from outside that face.
 */
const STICKER_FACES: {
  key: string;
  face: number;
  visible: (p: Pos, h: number) => boolean;
  /* row * n + col within the face */
  cell: (p: Pos, h: number, n: number) => number;
  position: [number, number, number];
  rotation: [number, number, number];
}[] = [
  {
    key: 'U', face: 0,
    visible: ({ y }, h) => y === h,
    cell: ({ x, z }, h, n) => (z + h) * n + (x + h),
    position: [0, STICKER_OFFSET, 0],
    rotation: [-Math.PI / 2, 0, 0],
  },
  {
    key: 'D', face: 5,
    visible: ({ y }, h) => y === -h,
    cell: ({ x, z }, h, n) => (h - z) * n + (x + h),
    position: [0, -STICKER_OFFSET, 0],
    rotation: [Math.PI / 2, 0, 0],
  },
  {
    key: 'F', face: 2,
    visible: ({ z }, h) => z === h,
    cell: ({ x, y }, h, n) => (h - y) * n + (x + h),
    position: [0, 0, STICKER_OFFSET],
    rotation: [0, 0, 0],
  },
  {
    key: 'B', face: 4,
    visible: ({ z }, h) => z === -h,
    cell: ({ x, y }, h, n) => (h - y) * n + (h - x),
    position: [0, 0, -STICKER_OFFSET],
    rotation: [0, Math.PI, 0],
  },
  {
    key: 'L', face: 1,
    visible: ({ x }, h) => x === -h,
    cell: ({ y, z }, h, n) => (h - y) * n + (z + h),
    position: [-STICKER_OFFSET, 0, 0],
    rotation: [0, -Math.PI / 2, 0],
  },
  {
    key: 'R', face: 3,
    visible: ({ x }, h) => x === h,
    cell: ({ y, z }, h, n) => (h - y) * n + (h - z),
    position: [STICKER_OFFSET, 0, 0],
    rotation: [0, Math.PI / 2, 0],
  },
];

function Cubie({
  x, y, z, n, state, res, onStickerClick, onStickerDown, hovered, onStickerHover,
}: {
  x: number; y: number; z: number; n: number; state: CubeState; res: Resources;
  onStickerClick?: (index: number) => void;
  onStickerDown?: (grab: Grab) => void;
  /** Key of the sticker under the mouse, `${x},${y},${z},${face}`. */
  hovered: string | null;
  onStickerHover?: (key: string | null) => void;
}) {
  const pos = { x, y, z };
  const h = (n - 1) / 2;

  return (
    <group position={[x, y, z]}>
      <mesh
        geometry={res.cubieGeometry}
        material={res.cubieMaterial}
        // The plastic swallows clicks too, or a click in the gap between
        // stickers would carry on through the cube and paint the far side.
        onClick={onStickerClick && ((e) => e.stopPropagation())}
        onPointerDown={onStickerDown && ((e) => e.stopPropagation())}
      />
      {STICKER_FACES.map((sf) => {
        if (!sf.visible(pos, h)) return null;
        const key = `${x},${y},${z},${sf.key}`;
        // A 3x3 centre sits on two middle slices, so dragging it orbits: no cue.
        const turnable = FACE_NORMALS[sf.key].some((c, i) => c === 0 && [x, y, z][i] !== 0);
        const colour = state[sf.face * n * n + sf.cell(pos, h, n)];
        return (
          <mesh
            key={sf.key}
            geometry={res.stickerGeometry}
            material={(hovered === key ? res.hoverMaterials : res.stickerMaterials)[colour]}
            position={sf.position}
            rotation={sf.rotation}
            onClick={onStickerClick && ((e) => {
              e.stopPropagation(); // only the front-most sticker under the pointer
              if (e.delta <= CLICK_SLOP) onStickerClick(sf.face * n * n + sf.cell(pos, h, n));
            })}
            onPointerDown={onStickerDown && ((e) => {
              e.stopPropagation();
              onStickerDown({ normal: FACE_NORMALS[sf.key], pos: [x, y, z], point: e.point.clone() });
            })}
            onPointerOver={onStickerHover && turnable ? (e) => {
              e.stopPropagation();
              if (e.pointerType === 'mouse') onStickerHover(key);
            } : undefined}
            onPointerOut={onStickerHover ? () => onStickerHover(null) : undefined}
          />
        );
      })}
    </group>
  );
}

/*
 * Rotation axis and signed angle for each move, matching the move engine in
 * cubeState.ts. Three.js is right-handed, so a clockwise turn seen from outside
 * a face is a negative rotation about that face's outward axis for U, R and F,
 * and a positive one for D, L and B. `side` picks the outer layer on that axis.
 */
const MOVE_DEFS: Record<string, { axis: 'x' | 'y' | 'z'; angle: number; side: 1 | -1 }> = {
  'U':  { axis: 'y', angle: -Math.PI / 2, side: 1 },
  "U'": { axis: 'y', angle:  Math.PI / 2, side: 1 },
  'U2': { axis: 'y', angle: -Math.PI,     side: 1 },
  'D':  { axis: 'y', angle:  Math.PI / 2, side: -1 },
  "D'": { axis: 'y', angle: -Math.PI / 2, side: -1 },
  'D2': { axis: 'y', angle:  Math.PI,     side: -1 },
  'R':  { axis: 'x', angle: -Math.PI / 2, side: 1 },
  "R'": { axis: 'x', angle:  Math.PI / 2, side: 1 },
  'R2': { axis: 'x', angle: -Math.PI,     side: 1 },
  'L':  { axis: 'x', angle:  Math.PI / 2, side: -1 },
  "L'": { axis: 'x', angle: -Math.PI / 2, side: -1 },
  'L2': { axis: 'x', angle:  Math.PI,     side: -1 },
  'F':  { axis: 'z', angle: -Math.PI / 2, side: 1 },
  "F'": { axis: 'z', angle:  Math.PI / 2, side: 1 },
  'F2': { axis: 'z', angle: -Math.PI,     side: 1 },
  'B':  { axis: 'z', angle:  Math.PI / 2, side: -1 },
  "B'": { axis: 'z', angle: -Math.PI / 2, side: -1 },
  'B2': { axis: 'z', angle:  Math.PI,     side: -1 },
};

// Every cubie on the surface of an n x n x n cube, centred on the origin.
function cubiePositions(n: number): Pos[] {
  const h = (n - 1) / 2;
  const positions: Pos[] = [];
  for (let x = -h; x <= h; x++)
    for (let y = -h; y <= h; y++)
      for (let z = -h; z <= h; z++)
        if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === h) positions.push({ x, y, z });
  return positions;
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

function CubeContent({
  state, move, animDuration, onMoveComplete, onStickerClick, onStickerDown, spinRef, liveRef, grabCursor,
}: {
  state: CubeState;
  move: string | null;
  animDuration: number;
  onMoveComplete: () => void;
  onStickerClick?: (index: number) => void;
  onStickerDown?: (grab: Grab) => void;
  /** The whole-cube group; the wrapper orbits it and projects through it. */
  spinRef: React.RefObject<THREE.Group>;
  liveRef: React.MutableRefObject<LiveTurn | null>;
  /** Show a grab hand over turnable stickers (off when a click paints instead). */
  grabCursor: boolean;
}) {
  // One group per cubie, pivoting about the cube's centre. A turn rotates the
  // nine in its layer directly, so no cubie is remounted when a move starts.
  const pivotsRef = useRef<(THREE.Group | null)[]>([]);
  const [animStart, setAnimStart] = useState<number | null>(null);
  // How much of `move` a released drag had already turned, so the animation picks up from there.
  const startFromRef = useRef(0);
  const res = useCubeResources();
  const n = cubeSize(state);
  const positions = useMemo(() => cubiePositions(n), [n]);
  const [hovered, setHovered] = useState<string | null>(null);
  const canvas = useThree((s) => s.gl.domElement);
  const invalidate = useThree((s) => s.invalidate);

  /** Show `shown` turned by `fraction` of its angle; null puts every layer back. */
  const turnLayer = (shown: string | null, fraction = 0) => {
    const def = shown ? MOVE_DEFS[shown] : null;
    positions.forEach((p, i) => {
      const pivot = pivotsRef.current[i];
      if (!pivot) return;
      pivot.rotation.set(0, 0, 0);
      if (def && p[def.axis] === def.side * ((n - 1) / 2)) pivot.rotation[def.axis] = def.angle * fraction;
    });
  };
  // Over a sticker that turns, a grab hand; elsewhere the wrapper's cursor.
  useEffect(() => {
    if (!grabCursor) return;
    canvas.style.cursor = hovered ? 'grab' : '';
  }, [hovered, grabCursor, canvas]);

  // Layout, not passive: when a move ends, the new state and the layer's reset
  // must land in the same frame, or one frame shows the move applied twice.
  useLayoutEffect(() => {
    if (move && MOVE_DEFS[move]) {
      const live = liveRef.current;
      // The released drag's own move: carry on from where the layer is, even if
      // it had started to spring back, rather than snapping to 0 and replaying it.
      if (live && live.committed === move) {
        startFromRef.current = Math.abs(live.progress);
        liveRef.current = null;
      } else {
        startFromRef.current = 0;
      }
      setAnimStart(performance.now());
    } else {
      setAnimStart(null);
      if (!liveRef.current) turnLayer(null);
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- turnLayer only reads refs and the cube size
  }, [move, liveRef, invalidate]);

  // The canvas draws on demand, so a frame that is still moving asks for the next.
  useFrame(() => {
    if (animStart !== null && move) {
      const from = startFromRef.current;
      const t = Math.min((performance.now() - animStart) / Math.max(animDuration * (1 - from), 60), 1);
      // A released drag is already moving, so it only slows down; a fresh turn starts from rest.
      turnLayer(move, from + (1 - from) * (from > 0 ? easeOut : easeInOut)(t));
      if (t >= 1) {
        setAnimStart(null);
        onMoveComplete();
      }
      invalidate();
      return;
    }

    const live = liveRef.current;
    if (!live) return;
    const now = performance.now();
    if (live.phase === 'commit' && now - live.since > COMMIT_WAIT_MS) {
      // The caller didn't take the move (it was busy), so undo the drag.
      Object.assign(live, { phase: 'return', since: now, returnFrom: live.progress });
    }
    if (live.phase === 'return') {
      const t = Math.min((now - live.since) / (RETURN_MS * Math.max(Math.abs(live.returnFrom), 0.25)), 1);
      live.progress = live.returnFrom * (1 - easeOut(t));
      if (t >= 1) {
        turnLayer(null);
        liveRef.current = null;
        return;
      }
    }
    turnLayer(live.move, live.progress);
    if (live.phase !== 'drag') invalidate();
  });

  return (
    // A fixed tilt reads as a cube rather than a flat grid of squares. Scaled
    // so a 2x2 fills the same space as a 3x3.
    <group ref={spinRef} rotation={[0.1, -0.1, 0]} scale={3.1 / n}>
      {positions.map((p, i) => (
        <group key={`${p.x},${p.y},${p.z}`} ref={(pivot) => { pivotsRef.current[i] = pivot; }}>
          <Cubie x={p.x} y={p.y} z={p.z} n={n} state={state} res={res} onStickerClick={onStickerClick} onStickerDown={onStickerDown}
            hovered={hovered} onStickerHover={onStickerDown && setHovered} />
        </group>
      ))}
    </group>
  );
}

export default function RubiksCube3D({
  state = createSolvedState(),
  interactive = false,
  move = null,
  animDuration = 400,
  onMoveComplete = () => {},
  onStickerClick,
  onFaceTurn,
  zoom = 1,
  label = "3D Rubik's Cube",
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const spinRef = useRef<THREE.Group>(null);
  const cameraRef = useRef<THREE.Camera | null>(null);
  const invalidateRef = useRef<() => void>(() => {});
  // Set by a sticker's pointer-down, read by the wrapper's, which bubbles up
  // right after. Anything else under the pointer leaves it null and orbits.
  const grabRef = useRef<Grab | null>(null);
  const faceTurnRef = useRef(onFaceTurn);
  faceTurnRef.current = onFaceTurn;
  const wantsFaceTurns = !!onFaceTurn;
  const moveRef = useRef(move);
  moveRef.current = move;
  const liveRef = useRef<LiveTurn | null>(null);

  // Orbit and face turns are plain pointer events on the wrapper, not
  // OrbitControls: both would claim the same pointer-down and the controls
  // cannot be told to let a sticker drag through.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || (!interactive && !wantsFaceTurns)) return;
    let drag: { x0: number; y0: number; x: number; y: number; grab: Grab | null; turn: FaceDrag | null } | null = null;

    // Which layer a drag from the grabbed sticker turns, from how cube directions read on screen there.
    const resolveDrag = (grab: Grab, dx: number, dy: number) => {
      const camera = cameraRef.current;
      const g = spinRef.current;
      if (!camera || !g) return null;
      const project = (dir: Vec3): [number, number] => {
        const w = new THREE.Vector3(...dir).transformDirection(g.matrixWorld);
        const p0 = grab.point.clone().project(camera);
        const p1 = grab.point.clone().add(w).project(camera);
        return [(p1.x - p0.x) * el.clientWidth / 2, (p0.y - p1.y) * el.clientHeight / 2];
      };
      return resolveFaceDrag(grab, dx, dy, project);
    };

    const move = (e: PointerEvent) => {
      if (!drag) return;
      if (drag.grab) {
        const dx = e.clientX - drag.x0;
        const dy = e.clientY - drag.y0;
        if (!drag.turn) {
          if (Math.hypot(dx, dy) < TURN_LOCK_PX) return;
          const turn = resolveDrag(drag.grab, dx, dy);
          // A middle slice has no move, and a turn still settling owns the layer group: orbit instead.
          if (!turn || liveRef.current) {
            drag.grab = null;
            drag.x = e.clientX;
            drag.y = e.clientY;
            return;
          }
          drag.turn = turn;
          liveRef.current = { move: turn.move, progress: 0, phase: 'drag', committed: null, since: 0, returnFrom: 0 };
        }
        const live = liveRef.current;
        if (live?.phase === 'drag') {
          const along = dx * drag.turn.along[0] + dy * drag.turn.along[1];
          live.progress = THREE.MathUtils.clamp(along / (drag.turn.pxPerCubie * CUBIES_PER_QUARTER), -1, 1);
          invalidateRef.current();
        }
        return;
      }
      if (!spinRef.current) return;
      const g = spinRef.current;
      g.rotation.y += (e.clientX - drag.x) * ORBIT_RAD_PER_PX;
      g.rotation.x = THREE.MathUtils.clamp(g.rotation.x + (e.clientY - drag.y) * ORBIT_RAD_PER_PX, -ORBIT_TILT_MAX, ORBIT_TILT_MAX);
      invalidateRef.current();
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const turned = drag?.turn;
      drag = null;
      const live = liveRef.current;
      if (!turned || live?.phase !== 'drag') return;
      live.since = performance.now();
      if (e.type !== 'pointercancel' && Math.abs(live.progress) >= TURN_COMMIT) {
        live.phase = 'commit';
        live.committed = live.progress > 0 ? live.move : inverseMove(live.move);
        if (faceTurnRef.current?.(live.committed) === false) {
          Object.assign(live, { phase: 'return', committed: null, returnFrom: live.progress });
        }
      } else {
        live.phase = 'return';
        live.returnFrom = live.progress;
      }
      invalidateRef.current();
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || drag) return;
      // While a move plays its layer is taken, so a press then orbits.
      const grab = wantsFaceTurns && !moveRef.current ? grabRef.current : null;
      grabRef.current = null;
      if (!grab && !interactive) return;
      drag = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, grab, turn: null };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    };

    el.addEventListener('pointerdown', down);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [interactive, wantsFaceTurns]);

  return (
    <div
      ref={wrapRef}
      style={{
        width: '100%',
        height: '100%',
        cursor: onStickerClick ? 'pointer' : wantsFaceTurns ? 'move' : interactive ? 'grab' : 'default',
        // Face turns need vertical drags too; otherwise leave vertical swipes to page scroll.
        touchAction: wantsFaceTurns ? 'none' : 'pan-y',
      }}
      role="img"
      aria-label={label}
    >
      <CanvasBoundary><Canvas
        camera={{ position: CAMERA_POSITION.map((c) => c / zoom) as [number, number, number], fov: 42, near: 0.5, far: 60 }}
        // Uncapped device pixel ratio renders 9x the pixels on a 3x phone
        // screen for no visible gain.
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true }}
        // Draw only when something moves: an idle cube costs no GPU or battery.
        frameloop="demand"
        // No tone mapping, so stickers match the same colours in the flat net.
        flat
        onCreated={({ camera, invalidate }) => { cameraRef.current = camera; invalidateRef.current = invalidate; }}
      >
        <ambientLight intensity={2.2} />
        {/* Mostly ambient, so sticker colours stay true; key, fill and rim separate the faces. */}
        <directionalLight position={[5, 8, 6]} intensity={1.1} />
        <directionalLight position={[-6, 2, 4]} intensity={0.3} />
        <directionalLight position={[0, -5, -6]} intensity={0.6} />

        <CubeContent
          state={state}
          move={move}
          animDuration={animDuration}
          onMoveComplete={onMoveComplete}
          onStickerClick={onStickerClick}
          onStickerDown={wantsFaceTurns ? (g) => { grabRef.current = g; } : undefined}
          spinRef={spinRef}
          liveRef={liveRef}
          grabCursor={wantsFaceTurns && !onStickerClick}
        />
      </Canvas></CanvasBoundary>
    </div>
  );
}
