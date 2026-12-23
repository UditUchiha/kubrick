'use client';

import { useEffect, useState } from 'react';
import GuidedLesson from './GuidedLesson';
import SearchLab from './SearchLab';
import SegmentedControl from './SegmentedControl';

type View = 'guide' | 'lab';
const VIEWS: { value: View; label: string }[] = [
  { value: 'guide', label: 'Guided lesson' },
  { value: 'lab', label: 'Open lab' },
];
const STORAGE_KEY = 'lab-view';

/** New visitors start in the lesson. A shared setup link, or having opened the lab before, goes straight to the lab. */
export default function LearnLab() {
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch {}
    const shared = new URLSearchParams(window.location.search).has('scramble');
    setView(shared || saved === 'lab' ? 'lab' : 'guide');
  }, []);

  function choose(next: View) {
    setView(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch {}
  }

  return (
    <div className="lab">
      <SegmentedControl label="Lab view" options={VIEWS} value={view ?? 'guide'} onChange={choose} />
      {view === 'guide' && <GuidedLesson onFinish={() => choose('lab')} />}
      {view === 'lab' && <SearchLab />}
      {view === null && <div className="lab-placeholder bezel"><p>Loading the lab…</p></div>}
    </div>
  );
}
