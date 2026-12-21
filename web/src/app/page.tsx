import type { Metadata } from 'next';
import Link from 'next/link';
import CubeStage from '@/components/CubeStage';
import Header from '@/components/Header';

export const metadata: Metadata = {
  title: "Kubrick — Rubik's Cube Solver",
  description:
    "Turn the cube, press Solve, and watch it solve itself in your browser. Or paint, scan or photograph your own scrambled cube.",
};

export default function Home() {
  return (
    <>
      <Header />
      <main className="page-width">
        <section className="home-hero" aria-labelledby="home-heading">
          <div className="home-intro">
            <h1 id="home-heading">A way out of<br className="hidden sm:block" /> any scramble.</h1>
            <p>Turn a virtual cube or enter your own. Kubrick finds a solution and shows you every move.</p>
            <div className="hero-actions">
              <Link href="/solve/3x3" className="key key-primary action">Solve my cube <span aria-hidden>↗</span></Link>
              <Link href="/learn" className="text-link">Explore the search</Link>
            </div>
          </div>
          <CubeStage />
        </section>

        <section className="puzzle-section" aria-labelledby="puzzle-heading">
          <h2 id="puzzle-heading">Choose your puzzle</h2>
          <div className="puzzle-links">
            <Link href="/solve/3x3" className="puzzle-link">
              <span aria-hidden className="puzzle-icon puzzle-icon-three">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</span>
              <span><strong>3×3 cube</strong><small>Paint, scan, upload photos or enter a scramble.</small></span>
              <span aria-hidden className="puzzle-arrow">↗</span>
            </Link>
            <Link href="/solve/2x2" className="puzzle-link">
              <span aria-hidden className="puzzle-icon puzzle-icon-two">{Array.from({ length: 4 }, (_, i) => <i key={i} />)}</span>
              <span><strong>2×2 cube</strong><small>Enter your pocket cube and find the shortest solution.</small></span>
              <span aria-hidden className="puzzle-arrow">↗</span>
            </Link>
          </div>
        </section>
      </main>
      <footer className="site-footer page-width">
        <span>Kubrick</span>
        <a href="https://github.com/UditUchiha/Rubic_Cube_Solver" className="text-link">Source on GitHub</a>
      </footer>
    </>
  );
}
