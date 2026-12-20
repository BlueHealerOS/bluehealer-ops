import { useState } from 'react';
import { useOps } from './ctx';
import { useQuery } from '@tanstack/react-query';
import { useNow, useSettings, useTasks, type TaskItem } from './data';
import { doneThisWeek, hygiene, proposeToday, proposed, thisWeek, waitingOnOthers } from '../domain/tasks';
import { etToday } from '../domain/time';
import { isTriageOpen } from '../domain/lifecycle';
import type { IntakeItem } from '../domain/types';
import { Icon } from './icons';
import { COMPANY_SECTIONS, CRM_SECTIONS, ENGINEERING_SECTIONS, TRACTION_SECTIONS, TRIAGE_OPEN_FILTER, sidebarWorkspace } from './nav';
import { useHashRoute } from './router';
import { TOPBAR_H } from './TopBar';
import { useEngineering } from '../engineering/session';

export function useNavCounts() {
  const { founder } = useOps();
  const today = etToday(useNow());
  const { settings } = useSettings();
  const tasks = useTasks().data ?? [];
  // Own cache key: the Triage page reads Intake fresh and must not inherit this count's cache.
  const { store } = useOps();
  const intake = useQuery({ queryKey: ['nav', 'triage-count'], staleTime: 15_000, queryFn: () => store.items<IntakeItem>('Intake', { filter: TRIAGE_OPEN_FILTER }) }).data?.filter((i) => isTriageOpen(i, today)) ?? [];
  const mine = tasks.filter((t) => t.Owner === founder || t.Owner === 'Both');
  const h = hygiene(tasks, today, (t) => (t as TaskItem)._created?.slice(0, 10));
  const attention = h.unlinkedStrategic.length + h.staleInbox.length + h.undatedNext.length;
  const todayAll = proposeToday(mine, today, 999).length;
  return {
    counts: {
      today: Math.min(todayAll, settings.todayCap), week: thisWeek(tasks, today).length, waiting: waitingOnOthers(tasks).length,
      proposed: proposed(tasks).length, done: doneThisWeek(tasks, today).length, hygiene: attention, triage: intake.length,
    } as Record<string, number>,
    /** Orange dot: the Today list is over its cap, or something needs attention. */
    signal: { today: todayAll > settings.todayCap, hygiene: attention > 0 } as Record<string, boolean>,
  };
}

const SH = 'px-3 pb-1 !font-sans text-xs !font-semibold uppercase tracking-wider text-ink-muted';

function CrmSections() {
  const { segments } = useHashRoute();
  const tab = segments[1] === 'person' ? 'people' : segments[1] === 'org' ? 'organizations' : segments[1] ?? 'today';
  return (
    <div>
      <h2 className={`${SH} sb-hide`}>CRM</h2>
      <ul className="space-y-0.5">
        {CRM_SECTIONS.map(([k, label, icon]) => (
          <li key={k}><a className="nav-link" aria-label={label} href={`#/crm/${k}`} aria-current={segments[0] === 'crm' && tab === k ? 'page' : undefined}><Icon name={icon} /><span className="sb-label">{label}</span></a></li>
        ))}
      </ul>
    </div>
  );
}

function TractionSections() {
  const { segments } = useHashRoute();
  const section = segments[1] ?? 'flagged';
  return (
    <div>
      <h2 className={`${SH} sb-hide`}>Traction</h2>
      <ul className="space-y-0.5">
        {TRACTION_SECTIONS.map(([k, label, icon]) => (
          <li key={k}><a className="nav-link" aria-label={label} href={`#/traction/${k}`} aria-current={segments[0] === 'traction' && section === k ? 'page' : undefined}><Icon name={icon} /><span className="sb-label">{label}</span></a></li>
        ))}
      </ul>
    </div>
  );
}

function CompanySections() {
  const { segments } = useHashRoute();
  const section = segments[1] ?? 'home';
  return (
    <div>
      <h2 className={`${SH} sb-hide`}>Company</h2>
      <ul className="space-y-0.5">
        {COMPANY_SECTIONS.map(([k, label, icon]) => (
          <li key={k}><a className="nav-link" aria-label={label} href={`#/company/${k}`} aria-current={segments[0] === 'company' && section === k ? 'page' : undefined}><Icon name={icon} /><span className="sb-label">{label}</span></a></li>
        ))}
      </ul>
      <p className="sb-hide mt-3 px-3 text-xs text-ink-muted">Read only. Sample data.</p>
    </div>
  );
}

function EngineeringSections() {
  const { segments } = useHashRoute();
  const section = segments[1] ?? 'review';
  const eng = useEngineering();
  return (
    <div>
      <h2 className={`${SH} sb-hide`}>Engineering</h2>
      <ul className="space-y-0.5">
        {ENGINEERING_SECTIONS.map(([k, label, icon]) => (
          <li key={k}><a className="nav-link" aria-label={label} href={`#/engineering/${k}`} aria-current={segments[0] === 'engineering' && section === k ? 'page' : undefined}><Icon name={icon} /><span className="sb-label">{label}</span></a></li>
        ))}
      </ul>
      {eng.bundle && (
        <p className="sb-hide mt-3 px-3 text-xs text-ink-muted">
          Bundle: <span className="font-medium text-ink">{eng.bundle.manifest.bundle_id}</span>
          {eng.bundle.reviews.length > 0 && <><br />{eng.bundle.reviews.filter((r) => r.status !== 'resolved' && r.status !== 'wont_fix').length} active review items</>}
        </p>
      )}
    </div>
  );
}

/** Remembered per browser only. */
function useCollapsed() {
  const [c, setC] = useState(() => { try { return localStorage.getItem('ops.sidebar') === '1'; } catch { return false; } });
  return [c, (v: boolean) => { setC(v); try { localStorage.setItem('ops.sidebar', v ? '1' : '0'); } catch { /* private mode */ } }] as const;
}

export function Sidebar() {
  const [collapsed, setCollapsed] = useCollapsed();
  const { segments } = useHashRoute();
  const ws = sidebarWorkspace(segments);
  const page = segments[0] ?? 'tasks';
  // Tasks has its own bar inside the page (TasksSubbar); the sidebar remains for the CRM and Engineering workspaces.
  if (ws === 'tasks') return null;
  return (
    <aside style={{ top: TOPBAR_H, height: `calc(100vh - ${TOPBAR_H}px)` }} className={`sticky hidden shrink-0 flex-col gap-1 overflow-y-auto border-r border-hairline bg-surface p-3 md:flex ${collapsed ? 'sb-collapsed w-16' : 'w-60'}`}>
      <button type="button" className="btn btn-quiet mb-1 !min-h-8 self-end !px-2" aria-label={collapsed ? 'Expand the menu' : 'Collapse the menu'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>{collapsed ? '›' : '‹'}</button>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-4">
        {ws === 'crm' && <CrmSections />}
        {ws === 'engineering' && <EngineeringSections />}
        {ws === 'company' && <CompanySections />}
        {ws === 'traction' && <TractionSections />}
        <ul className="mt-auto">
          <li>
            <a className="nav-link" aria-label="Settings" href="#/settings" aria-current={page === 'settings' || page === 'admin' ? 'page' : undefined}><Icon name="settings" /><span className="sb-label">Settings</span></a>
          </li>
        </ul>
      </nav>
    </aside>
  );
}
