import {
  compareFrontier, cutoffDatabase, FACE_ORDER, frontierRank, moveOrder, NATIVE_FACE_ORDER, pathTo, PATTERN_DATABASES,
  type FrontierRank, type SearchMethod, type SearchTrace,
} from './searchLab';

export const isFrontierMethod = (method: SearchMethod) => method === 'bfs' || method === 'astar';
export const usesEstimate = (method: SearchMethod) => method === 'astar' || method === 'ida' || method === 'cpp';
export const searchMoveOrder = (method: SearchMethod) => moveOrder(method === 'cpp' ? NATIVE_FACE_ORDER : FACE_ORDER);

export function movePath(trace: SearchTrace, id: number) {
  return pathTo(trace.nodes, id).slice(1).map((node) => trace.nodes[node].move!).join(' ') || 'Start';
}

export interface FrontierFrame {
  first: FrontierRank[];
  count: number;
  currentRank: number | null;
}

// A pop is shown just before removal, and an insertion just after it. Rows
// are reconstructed from actual queue events, never from future decisions.
export function frontierAt(trace: SearchTrace, index: number): FrontierFrame {
  const { node: currentId } = trace.events[index];
  const current = trace.nodes[currentId];
  const rank = frontierRank(currentId, current.depth, current.estimate);
  const first: FrontierRank[] = [];
  let count = 0;
  let position = 1;
  for (let id = 0; id < trace.nodes.length; id++) {
    const node = trace.nodes[id];
    if (node.openedAt > index) break;
    if (trace.events[node.openedAt].verdict !== 'queued' || (node.decidedAt !== null && node.decidedAt < index)) continue;
    const candidate = frontierRank(id, node.depth, node.estimate);
    count++;
    if (compareFrontier(candidate, rank) < 0) position++;
    const insert = first.findIndex((other) => compareFrontier(candidate, other) < 0);
    if (insert >= 0) first.splice(insert, 0, candidate);
    else if (first.length < 4) first.push(candidate);
    if (first.length > 4) first.pop();
  }
  return { first, count, currentRank: trace.events[current.openedAt].verdict === 'queued' ? position : null };
}

interface DecisionReason {
  rule: string;
  detail: string;
  context?: string;
  source?: number;
}

function frontierReason(trace: SearchTrace, index: number, method: SearchMethod, frame: FrontierFrame): DecisionReason {
  const event = trace.events[index];
  const node = trace.nodes[event.node];
  const score = node.depth + (node.estimate ?? 0);
  if (event.verdict === 'duplicate' || event.verdict === 'superseded') {
    const equivalent = trace.nodes[node.equivalent!];
    return {
      rule: event.verdict === 'duplicate' ? 'Keep the shorter route to an identical position' : 'Skip an outdated queue entry',
      detail: `This path uses ${node.depth} turns. The same cube is already reachable in ${equivalent.depth}. Only the earlier or shorter route needs to be expanded.`,
      source: equivalent.openedAt,
    };
  }
  if (event.verdict === 'queued') {
    return {
      rule: 'Add a position to the frontier',
      detail: method === 'bfs'
        ? `The cube is ${node.depth} turns from the start along this path. It joins behind positions already waiting at the same depth.`
        : `This route has used ${node.depth} turns. The estimate adds ${node.estimate} more, so A* inserts the cube with a score of ${score}.`,
    };
  }
  if (event.verdict === 'solved') {
    return {
      rule: 'Stop when the goal comes off the queue',
      detail: method === 'bfs'
        ? `The goal came off the queue at depth ${node.depth}. Every shorter depth has already been processed.`
        : `The goal has an estimate of zero. Its score is its actual cost of ${node.depth}, and no waiting position has a lower score.`,
    };
  }

  const second = frame.first[1];
  const alternative = second && trace.nodes[second.id];
  const competitor = second && alternative && movePath(trace, second.id);
  if (!second || !alternative) return { rule: 'Take the only waiting position', detail: 'The frontier contains one position, so the search opens it and checks its neighbours.' };
  if (method === 'bfs') {
    return node.depth === alternative.depth
      ? { rule: 'Break the depth tie by arrival time', detail: `Both paths have depth ${node.depth}. This position entered the queue before ${competitor}, so it comes out first.` }
      : { rule: 'Expand the shallowest position', detail: `This position uses ${node.depth} turns. The next candidate, ${competitor}, uses ${alternative.depth}, so it waits.` };
  }
  if (score !== second.priority) {
    return { rule: 'Choose the lowest estimated total cost', detail: `This position scores ${score}. The next candidate, ${competitor}, scores ${second.priority}. A* expands the lower score first.` };
  }
  return node.estimate !== second.estimate
    ? { rule: 'Break the score tie using the remaining estimate', detail: `Both positions score ${score}. This position estimates ${node.estimate} turns remaining and ${competitor} estimates ${second.estimate}, so this position goes first.` }
    : { rule: 'Break the score tie by arrival time', detail: `Both positions score ${score} and estimate ${second.estimate} turns remaining. This position entered the queue before ${competitor}.` };
}

export function stackBefore(trace: SearchTrace, index: number) {
  return pathTo(trace.nodes, trace.events[index].node).slice(0, -1);
}

function backtrackContext(trace: SearchTrace, index: number) {
  const previous = trace.events[index - 1];
  if (!previous || previous.pass !== trace.events[index].pass) return undefined;
  const previousPath = pathTo(trace.nodes, previous.node);
  const oldStackSize = previous.verdict === 'expanded' ? previousPath.length : previousPath.length - 1;
  const stack = stackBefore(trace, index);
  const levels = oldStackSize - stack.length;
  if (levels <= 0) return undefined;
  return `The search returned up ${levels} ${levels === 1 ? 'level' : 'levels'} to ${movePath(trace, stack[stack.length - 1])} before trying another turn.`;
}

export function explainDecision(trace: SearchTrace, index: number, method: SearchMethod, frame?: FrontierFrame): DecisionReason {
  if (frame) return frontierReason(trace, index, method, frame);
  const event = trace.events[index];
  const node = trace.nodes[event.node];
  const pass = trace.passes[event.pass];
  const bound = pass.bound!;
  const context = backtrackContext(trace, index);
  let reason: DecisionReason;

  if (node.parent === null && event.verdict !== 'solved') {
    if (event.pass === 0) return {
      rule: 'Set the first move bound',
      detail: method === 'iddfs'
        ? 'Try zero turns first. This pass only checks whether the starting cube is already solved.'
        : `The starting estimate is ${bound}. Any shorter solution is ruled out by that lower bound, so the first pass starts here.`,
    };
    const previous = trace.passes[event.pass - 1];
    if (method === 'iddfs') return {
      rule: 'Restart with one more allowed turn',
      detail: `The pass at bound ${previous.bound} found no solution. Restart from the original scramble with bound ${bound}.`,
    };
    let source: number | undefined;
    for (let at = previous.start; at <= previous.end; at++) {
      const entry = trace.events[at];
      const cut = trace.nodes[entry.node];
      if (entry.verdict === 'estimate' && cut.depth + (cut.estimate ?? 0) === bound) {
        source = at;
        break;
      }
    }
    return {
      rule: 'Raise the bound to the smallest rejected score',
      detail: `The pass at bound ${previous.bound} found no solution. Its smallest over-budget score was ${bound}, so the search restarts at that bound.`,
      source,
    };
  }

  const parent = node.parent === null ? null : trace.nodes[node.parent];
  switch (event.verdict) {
    case 'expanded': {
      const score = node.depth + (node.estimate ?? 0);
      reason = {
        rule: 'Descend into the next turn that fits the bound',
        detail: node.estimate === null
          ? `${node.move} is next in the fixed turn order for this parent. Depth ${node.depth} is below the limit of ${bound}, so the search can go deeper.`
          : `${node.move} is next in the fixed turn order for this parent. Its score is ${score}, within bound ${bound}, so the search explores this branch before returning to its siblings.`,
      };
      break;
    }
    case 'solved':
      reason = { rule: 'Stop at a solved cube within the bound', detail: `This path reaches the goal in ${node.depth} turns. The search has already ruled out solutions below this pass’s bound.` };
      break;
    case 'depth':
      reason = { rule: 'Backtrack at the depth limit', detail: `The cube is still scrambled after ${node.depth} turns. Another turn would exceed the limit of ${bound}, so the search returns to the previous position.` };
      break;
    case 'estimate': {
      const database = cutoffDatabase(node, bound);
      reason = database >= 0 ? {
        rule: `Prune using the ${PATTERN_DATABASES[database].toLowerCase()} database`,
        detail: `The database requires at least ${node.patterns![database]} more turns, and this pass has ${bound - node.depth} left. That lookup is enough to cut the whole branch.`,
      } : {
        rule: 'Prune when even the lower bound is over budget',
        detail: `This path uses ${node.depth} turns and needs at least ${node.estimate} more. Its score exceeds ${bound}, so this branch cannot produce a solution within the current pass.`,
      };
      break;
    }
    case 'repeat':
      reason = { rule: 'Skip a redundant turn of the same face', detail: `${parent?.move} followed by ${node.move} can be combined into one turn or cancelled. Exploring both would add a longer route to an equivalent cube.` };
      break;
    case 'opposite':
      reason = { rule: 'Keep one ordering for commuting turns', detail: `${parent?.move} and ${node.move} use opposite faces. Swapping them reaches the same cube, so the C++ solver keeps the order that agrees with its face list.` };
      break;
    default:
      reason = { rule: 'Follow the recorded decision', detail: 'This event records how the search handled the current position.' };
  }
  return { ...reason, context };
}
