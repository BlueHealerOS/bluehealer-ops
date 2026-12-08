import { useEffect, type ReactNode } from 'react';
import { useOps } from './ctx';
import { Sidebar } from './Sidebar';
import { TabBar } from './TabBar';
import { TopBar } from './TopBar';
import { QuickNotes } from './request/QuickNotes';
import { TodayRail, TriageRail } from './shell/SideRails';
import { sidebarWorkspace } from './nav';
import { useHashRoute } from './router';

export function Shell({ children }: { children: ReactNode }) {
  const { quickAdd } = useOps();
  const { segments } = useHashRoute();
  const tasks = sidebarWorkspace(segments) === 'tasks' && (segments[0] ?? 'tasks') === 'tasks';
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n') { e.preventDefault(); quickAdd(); }
      if (e.key === '/') { e.preventDefault(); document.getElementById('global-search')?.focus(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [quickAdd]);
  return (
    <div className="min-h-screen">
      <a href="#main" onClick={(e) => { e.preventDefault(); const m = document.getElementById('main'); m?.focus(); m?.scrollIntoView(); }} className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <TopBar />
      <div className="md:flex md:items-start">
        <Sidebar />
        {tasks && <TriageRail />}
        <main id="main" tabIndex={-1} className={`w-full min-w-0 flex-1 p-4 pb-24 md:p-5 md:pb-28 ${tasks ? '' : 'mx-auto max-w-6xl md:p-6 md:pb-24'}`}>{children}</main>
        {tasks && <TodayRail />}
      </div>
      {tasks && <QuickNotes />}
      <TabBar />
    </div>
  );
}
