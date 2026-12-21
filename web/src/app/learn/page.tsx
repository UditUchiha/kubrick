import type { Metadata } from 'next';
import Header from '@/components/Header';
import SearchLab from '@/components/SearchLab';

export const metadata: Metadata = {
  title: 'Search Lab | Kubrick',
  description: 'Replay real search trees for your Rubik’s Cube scramble and inspect why the solver prunes each branch.',
};

export default function LearnPage() {
  return (
    <>
      <Header />
      <main className="page-width workspace-page lab-page">
        <div className="page-heading lab-heading">
          <div>
            <h1>Search lab</h1>
            <p>Enter your own scramble or try a lesson. Step through the search to see why each branch was explored or pruned.</p>
          </div>
        </div>
        <SearchLab />
        <section className="methods-section" aria-labelledby="methods-heading">
          <h2 id="methods-heading">How the search methods work</h2>
          <div className="method-guide">
            <article><h3>IDA*</h3><p>Explore depth-first up to a move bound. When turns used plus estimated turns remaining exceed the bound, cut the branch. The smallest cost that went over becomes the next bound.</p></article>
            <article><h3>Breadth-first search</h3><p>Visit positions one depth at a time. Keep the first route to each position, since later routes use at least as many turns.</p></article>
            <article><h3>A*</h3><p>Keep positions in a priority queue ordered by turns used plus estimated turns remaining. Update a queued position when a shorter route reaches it.</p></article>
            <article><h3>Iterative deepening</h3><p>Explore depth-first, one branch at a time. Start over with one more allowed turn whenever the current pass ends without a solution.</p></article>
          </div>
          <p className="lab-scope text-sm text-muted">The C++ shortest option records a single-threaded run of Kubrick’s native solver. Its database lookups run in order: corners, edges 1–6, edges 7–12. A lookup that exceeds the remaining move budget cuts the branch immediately. The browser A* and IDA* methods estimate remaining turns from misplaced stickers, corners, and edges.</p>
        </section>
      </main>
    </>
  );
}
