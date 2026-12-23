import { isCutoff, traceSearch, type SearchTrace } from './searchLab';
import { movePath } from './searchLabReasoning';

export interface LessonStep {
  trace: SearchTrace;
  /** The recorded event the tree and cube show. */
  event: number;
  title: string;
  text: string;
}

/** The first lesson: one scramble, solved by a blind search and then by a guided one. Every number is read off the recordings. */
export function buildLesson(): LessonStep[] {
  const scramble = ['R', 'U'];
  const bfs = traceSearch(scramble, 'bfs');
  const ida = traceSearch(scramble, 'ida');
  const find = (trace: SearchTrace, verdict: string, depth = 0) =>
    trace.events.findIndex((event) => event.verdict === verdict && trace.nodes[event.node].depth >= depth);
  const tried = (trace: SearchTrace) => trace.nodes.length - 1;

  const lastBranch = bfs.nodes[bfs.nodes[0].children[bfs.nodes[0].children.length - 1]].openedAt;
  const repeat = find(bfs, 'duplicate');
  const repeated = bfs.events[repeat].node;
  const answer = movePath(bfs, bfs.solution![bfs.solution!.length - 1]);
  const limit = ida.passes[0].bound!;
  const cut = ida.events.findIndex((event) => event.verdict === 'estimate');
  const pruned = ida.nodes[ida.events[cut].node];
  const skipped = ida.events.filter((event) => isCutoff(event.verdict)).length;

  return [
    {
      trace: bfs, event: 0, title: 'Start with a scrambled cube',
      text: 'This cube is two turns from solved, but the solver does not know which two. Each circle in the tree stands for one cube. This is the first.',
    },
    {
      trace: bfs, event: lastBranch, title: 'Every turn makes a new cube',
      text: 'There are 18 turns to choose from: six faces, each turned clockwise, counterclockwise or halfway. So the start has 18 branches, and each of those can branch again. The number on a circle is how many turns it took to get there.',
    },
    {
      trace: bfs, event: find(bfs, 'expanded', 1), title: 'Search one level at a time',
      text: 'Breadth-first search looks at every cube one turn away before any cube two turns away. That way, the first solution it finds is always a shortest one.',
    },
    {
      trace: bfs, event: repeat, title: 'Skip cubes you have already seen',
      text: `Turning ${movePath(bfs, repeated)} gives the same cube as ${movePath(bfs, bfs.nodes[repeated].equivalent!)}, which is already in the tree. The search drops the repeat and everything below it.`,
    },
    {
      trace: bfs, event: bfs.events.length - 1, title: 'Solved, the slow way',
      text: `The answer is ${answer}. To find those two turns, the search had to try ${tried(bfs)} of them. A full scramble is about 20 turns deep, so checking everything is hopeless.`,
    },
    {
      trace: ida, event: 0, title: 'Estimate before you search',
      text: `Now try again with a hint. One turn moves only a few pieces, so counting the pieces out of place shows this cube needs at least ${limit} turns. IDA* uses that number as its move limit.`,
    },
    {
      trace: ida, event: cut, title: 'Cut branches that cannot work',
      text: `After ${pruned.move}, the cube still needs at least ${pruned.estimate} turns. ${pruned.depth} used plus ${pruned.estimate} more is over the limit of ${limit}, so the search skips the whole branch without looking inside.`,
    },
    {
      trace: ida, event: ida.events.length - 1, title: 'Same answer, far less work',
      text: `IDA* finds ${movePath(ida, ida.solution![ida.solution!.length - 1])} after trying ${tried(ida)} turns instead of ${tried(bfs)}, and it cut ${skipped} of them early. Kubrick’s shortest-solution solver works this way, with much sharper estimates. Open the lab to try your own scramble.`,
    },
  ];
}
