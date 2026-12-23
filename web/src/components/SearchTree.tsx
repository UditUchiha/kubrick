import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import clsx from 'clsx';
import { isCutoff, pathTo, type SearchTrace } from '@/lib/searchLab';

const COLUMN = 144;
const ROW = 80;
const GUTTER = 60;
const RADIUS = 19;
const VIEW_PADDING = 16;
const MAX_ZOOM = 3;
const MINIMAP_WIDTH = 126;
const MINIMAP_HEIGHT = 82;
const MINIMAP_PADDING = 5;

interface View { x: number; y: number; scale: number }
interface Size { width: number; height: number }

function zoomAround(before: View, factor: number, x: number, y: number): View {
  const scale = Math.max(Math.min(.08, before.scale), Math.min(MAX_ZOOM, before.scale * factor));
  if (scale === before.scale) return before;
  const ratio = scale / before.scale;
  return { scale, x: x + (before.x - x) * ratio, y: y + (before.y - y) * ratio };
}

function treeLayout(trace: SearchTrace, cursor: number, expanded: ReadonlySet<number>) {
  const { events, nodes } = trace;
  const active = events[cursor].node;
  const route = pathTo(nodes, active);
  const visibleRoute = route.slice(-5);
  const routeSet = new Set(visibleRoute);
  let leaf = 0;
  let maxDepth = 0;
  const positions: { id: number; x: number; y: number; hidden: number; extra: number }[] = [];

  function place(id: number, depth: number, spine: boolean): number {
    maxDepth = Math.max(maxDepth, depth);
    const available = nodes[id].children.filter((child) => nodes[child].openedAt <= cursor);
    const children = available.filter((child) => routeSet.has(child));
    const siblings = available.filter((child) => !routeSet.has(child));
    const shown = spine ? (id === active ? 4 : 2) : 0;
    children.push(...(expanded.has(id) ? siblings : siblings.slice(0, shown)));
    children.sort((a, b) => a - b);
    const lanes = children.map((child) => place(child, depth + 1, routeSet.has(child)));
    const y = lanes.length ? (lanes[0] + lanes[lanes.length - 1]) / 2 : GUTTER + ROW * leaf++;
    const hidden = available.length - children.length;
    positions.push({ id, x: GUTTER + COLUMN * depth, y, hidden, extra: Math.max(0, siblings.length - shown) });
    return y;
  }

  place(visibleRoute[0], 0, true);
  const naturalHeight = GUTTER * 2 + ROW * Math.max(0, leaf - 1);
  const height = Math.max(252, naturalHeight);
  for (const position of positions) position.y += (height - naturalHeight) / 2;
  positions.sort((a, b) => a.x - b.x || a.y - b.y);
  return {
    route, positions, active,
    width: Math.max(350, GUTTER * 2 + COLUMN * maxDepth),
    height,
  };
}

interface Props {
  trace: SearchTrace;
  cursor: number;
  solutionPlaying: boolean;
  onSelect: (id: number) => void;
  selectable?: number[];
  /** Always fit the tree and leave out the view controls, for the guided lesson. */
  simple?: boolean;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export default function SearchTree({ trace, cursor, solutionPlaying, onSelect, selectable, simple, fullscreen, onToggleFullscreen }: Props) {
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [panning, setPanning] = useState(false);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const { route, positions, active, width, height } = useMemo(
    () => treeLayout(trace, cursor, expanded), [trace, cursor, expanded],
  );
  const viewport = useRef<HTMLDivElement>(null);
  const previousActive = useRef<number>();
  const follow = useRef(true);
  const anchor = useRef<{ id: number; x: number; y: number }>();
  const drag = useRef<{ pointer: number; x: number; y: number }>();
  const positionById = useMemo(() => new Map(positions.map((position) => [position.id, position])), [positions]);
  const routeSet = new Set(route);
  const hidden = positions.reduce((count, position) => count + position.hidden, 0);
  const earlier = route.length > 5 ? route[route.length - 6] : undefined;
  const mapScale = Math.min((MINIMAP_WIDTH - 2 * MINIMAP_PADDING) / width, (MINIMAP_HEIGHT - 2 * MINIMAP_PADDING) / height);
  const mapX = (MINIMAP_WIDTH - width * mapScale) / 2;
  const mapY = (MINIMAP_HEIGHT - height * mapScale) / 2;
  const mapLeft = mapX - view.x / view.scale * mapScale;
  const mapTop = mapY - view.y / view.scale * mapScale;
  // Keep an edge marker visible even when the camera has moved past the tree.
  const frameX = Math.max(0, Math.min(MINIMAP_WIDTH - 2, mapLeft));
  const frameY = Math.max(0, Math.min(MINIMAP_HEIGHT - 2, mapTop));
  const frameWidth = Math.max(2, Math.min(MINIMAP_WIDTH, mapLeft + size.width / view.scale * mapScale) - frameX);
  const frameHeight = Math.max(2, Math.min(MINIMAP_HEIGHT, mapTop + size.height / view.scale * mapScale) - frameY);

  function toggleBranches(id: number) {
    anchor.current = positionById.get(id);
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function fitView() {
    const area = viewport.current;
    if (!area) return;
    follow.current = false;
    const scale = Math.min(1,
      (area.clientWidth - 2 * VIEW_PADDING) / width,
      (area.clientHeight - 2 * VIEW_PADDING) / height,
    );
    setView({ x: (area.clientWidth - width * scale) / 2, y: (area.clientHeight - height * scale) / 2, scale });
  }

  function focusCurrent() {
    const area = viewport.current;
    const point = positionById.get(active);
    if (!area || !point) return;
    follow.current = true;
    setView((before) => ({
      ...before, x: area.clientWidth / 2 - point.x * before.scale,
      y: area.clientHeight / 2 - point.y * before.scale,
    }));
  }

  function zoomBy(factor: number) {
    const area = viewport.current;
    if (!area) return;
    follow.current = false;
    setView((before) => zoomAround(before, factor, area.clientWidth / 2, area.clientHeight / 2));
  }

  function panBy(x: number, y: number) {
    follow.current = false;
    setView((before) => ({ ...before, x: before.x + x, y: before.y + y }));
  }

  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (simple || event.button !== 0 || drag.current || (event.target as HTMLElement).closest('button')) return;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setPanning(true);
  }

  function movePan(event: PointerEvent<HTMLDivElement>) {
    const last = drag.current;
    if (!last || last.pointer !== event.pointerId) return;
    panBy(event.clientX - last.x, event.clientY - last.y);
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function endPan(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = undefined;
    setPanning(false);
  }

  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    function wheel(event: WheelEvent) {
      if (!area || (event.target as Element).closest('.lab-minimap')) return;
      event.preventDefault();
      follow.current = false;
      const bounds = area.getBoundingClientRect();
      const x = event.clientX - bounds.left - area.clientLeft;
      const y = event.clientY - bounds.top - area.clientTop;
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? area.clientHeight : 1);
      const factor = Math.exp(Math.max(-1, Math.min(1, -pixels * .0018)));
      setView((before) => zoomAround(before, factor, x, y));
    }
    let previous: Size | undefined;
    const observer = new ResizeObserver(() => {
      const next = { width: area.clientWidth, height: area.clientHeight };
      if (previous) {
        const x = (next.width - previous.width) / 2;
        const y = (next.height - previous.height) / 2;
        if (x || y) setView((before) => ({ ...before, x: before.x + x, y: before.y + y }));
      }
      previous = next;
      setSize(next);
    });
    observer.observe(area);
    if (!simple) area.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      area.removeEventListener('wheel', wheel);
    };
  }, [simple]);

  useLayoutEffect(() => {
    const area = viewport.current;
    if (!area) return;
    if (simple) {
      const scale = Math.min(1.5, (area.clientWidth - 2 * VIEW_PADDING) / width, (area.clientHeight - 2 * VIEW_PADDING) / height);
      setView({ x: (area.clientWidth - width * scale) / 2, y: (area.clientHeight - height * scale) / 2, scale });
      return;
    }
    const pinned = anchor.current;
    anchor.current = undefined;
    if (pinned) {
      const next = positionById.get(pinned.id);
      if (next) setView((before) => ({
        ...before, x: before.x + (pinned.x - next.x) * before.scale,
        y: before.y + (pinned.y - next.y) * before.scale,
      }));
    }
    if (previousActive.current === undefined) {
      setView({ x: (area.clientWidth - width) / 2, y: (area.clientHeight - height) / 2, scale: 1 });
    }
    if (previousActive.current !== active && follow.current) {
      const point = positionById.get(active);
      if (point) setView((before) => {
        const x = before.x + point.x * before.scale;
        const y = before.y + point.y * before.scale;
        const outside = x < RADIUS || x > area.clientWidth - RADIUS || y < RADIUS || y > area.clientHeight - RADIUS;
        return outside ? { ...before, x: area.clientWidth / 2 - point.x * before.scale, y: area.clientHeight / 2 - point.y * before.scale } : before;
      });
    }
    previousActive.current = active;
  }, [active, positionById, width, height, simple, size]);

  return (
    <section className="lab-graph" aria-labelledby="lab-graph-title">
      <div className="lab-graph-heading">
        <div>
          <h3 id="lab-graph-title">Search tree</h3>
          {!simple && <p>Each circle shows its move depth from Start. Drag to pan or scroll to zoom.</p>}
        </div>
        {earlier !== undefined && !selectable && (
          <button type="button" className="key action" onClick={() => onSelect(earlier)}>Earlier branch</button>
        )}
      </div>
      {!simple && <div className="lab-view-controls" role="group" aria-label="Tree view controls">
        <div className="lab-zoom-controls" role="group" aria-label="Zoom">
          <button type="button" className="key action" aria-label="Zoom out" disabled={view.scale <= .08} onClick={() => zoomBy(1 / 1.25)}>−</button>
          <output aria-label="Tree zoom">{Math.round(view.scale * 100)}%</output>
          <button type="button" className="key action" aria-label="Zoom in" disabled={view.scale >= MAX_ZOOM} onClick={() => zoomBy(1.25)}>+</button>
        </div>
        <button type="button" className="key action" onClick={fitView}>Fit to view</button>
        <button type="button" className="key action" onClick={focusCurrent}>Find current</button>
        <button type="button" className="key action" onClick={onToggleFullscreen}>
          {fullscreen ? 'Exit full screen' : 'Full screen'}
        </button>
      </div>}
      <div className={clsx('lab-graph-viewport cube-grid', { panning, simple })} ref={viewport}
        role="region" tabIndex={simple ? undefined : 0}
        aria-label={simple ? 'Search tree' : 'Search tree canvas. Scroll to zoom. Drag the background or use arrow keys to pan.'}
        onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan}
        onPointerCancel={endPan} onLostPointerCapture={endPan}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const step = 50;
          const offsets: Record<string, [number, number]> = {
            ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step],
          };
          const offset = offsets[event.key];
          if (!offset) return;
          event.preventDefault();
          panBy(...offset);
        }}>
        <div className="lab-graph-canvas" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          <svg className="lab-graph-edges" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
            {positions.map(({ id, x, y }) => {
              const node = trace.nodes[id];
              const parent = node.parent === null ? null : positionById.get(node.parent);
              if (!parent) return null;
              const middle = (parent.x + x) / 2;
              return (
                <g key={id} className={clsx('lab-tree-edge', { 'in-path': routeSet.has(id), 'arriving': id === active })}>
                  <path pathLength={1} d={`M ${parent.x + RADIUS} ${parent.y} C ${middle} ${parent.y}, ${middle} ${y}, ${x - RADIUS} ${y}`} />
                  <text x={middle} y={(parent.y + y) / 2 - 5}>{node.move}</text>
                </g>
              );
            })}
          </svg>
          {positions.map(({ id, x, y, hidden: omitted, extra }) => {
            const node = trace.nodes[id];
            const decision = node.decidedAt;
            const verdict = decision !== null && decision <= cursor ? trace.events[decision].verdict : 'queued';
            const cutoff = isCutoff(verdict);
            const current = id === active;
            const solved = verdict === 'solved';
            const root = node.parent === null;
            const label = root && !solved ? 'Start' : solved ? 'Solved' : cutoff ? 'Pruned' : verdict === 'queued' ? 'Waiting' : '';
            return (
              <div className="lab-tree-dot" key={id} style={{ left: `${100 * x / width}%`, top: y }}>
                <button type="button"
                  className={clsx('lab-tree-node', { current, cutoff, solved, 'on-route': routeSet.has(id), 'practice-choice': selectable?.includes(id) })}
                  title={`Position ID ${id + 1}`}
                  aria-current={current ? 'step' : undefined}
                  aria-label={`Depth ${node.depth}, ${root ? 'starting cube' : `after ${node.move}`}, ${label || 'expanded'}, position ID ${id + 1}`}
                  disabled={selectable !== undefined && !selectable.includes(id)}
                  onClick={() => onSelect(id)}>
                  {node.depth}
                </button>
                {label && <small>{label}</small>}
                {extra > 0 && (
                  <button type="button" className="lab-tree-branches" aria-expanded={expanded.has(id)}
                    onClick={() => toggleBranches(id)}>
                    {expanded.has(id) ? 'Collapse branches' : `${omitted} hidden ${omitted === 1 ? 'branch' : 'branches'}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {!simple && <button type="button" className="lab-minimap" title="Minimap. Click to pan."
          aria-label="Tree minimap. Click to center a location, or press Enter to find the current node."
          onClick={(event) => {
            if (event.detail === 0) return focusCurrent();
            const area = viewport.current;
            if (!area) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const x = ((event.clientX - rect.left) * MINIMAP_WIDTH / rect.width - mapX) / mapScale;
            const y = ((event.clientY - rect.top) * MINIMAP_HEIGHT / rect.height - mapY) / mapScale;
            follow.current = false;
            setView((before) => ({
              ...before, x: area.clientWidth / 2 - x * before.scale, y: area.clientHeight / 2 - y * before.scale,
            }));
          }}>
          <svg viewBox={`0 0 ${MINIMAP_WIDTH} ${MINIMAP_HEIGHT}`} aria-hidden="true">
            <g transform={`translate(${mapX} ${mapY}) scale(${mapScale})`}>
              {positions.map(({ id, x, y }) => {
                const parentId = trace.nodes[id].parent;
                const parent = parentId === null ? undefined : positionById.get(parentId);
                return parent && <line key={id} x1={parent.x} y1={parent.y} x2={x} y2={y}
                  className={clsx({ 'in-path': routeSet.has(id) })} vectorEffect="non-scaling-stroke" />;
              })}
              {positions.map(({ id, x, y }) => (
                <circle key={id} cx={x} cy={y} r={(id === active ? 3 : 1.6) / mapScale}
                  className={clsx({ current: id === active })} />
              ))}
            </g>
            <rect className="lab-minimap-frame" x={frameX} y={frameY} width={frameWidth} height={frameHeight} />
          </svg>
        </button>}
      </div>
      <div className="lab-graph-key">
        <span><i className="current" /> Current position</span>
        <span><i className="cutoff" /> Pruned branch</span>
        <span><i className="on-route" /> {solutionPlaying ? 'Solution path' : 'Path to current position'}</span>
      </div>
      {!simple && (hidden > 0 || earlier !== undefined) && (
        <p className="lab-graph-scope">Showing the current path and nearby branches. Use playback to follow the rest of the search.</p>
      )}
    </section>
  );
}
