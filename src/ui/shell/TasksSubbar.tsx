import { DEFAULT_VIEWS } from '../../domain/filters';
import { Icon } from '../icons';
import { MenuButton } from '../MenuButton';
import { LAYOUTS, QUEUES } from '../nav';
import { useHashRoute } from '../router';

/** Saved views that duplicate a layout or queue are not listed twice. */
const LISTED = new Set([...LAYOUTS.map((l) => `/tasks/${l[0]}`), ...QUEUES.map((q) => `/tasks/${q[0]}`)]);
const SAVED = DEFAULT_VIEWS.filter((v) => !LISTED.has(v.path)).map((v) => [`#${v.path}`, v.name] as const);

/**
 * The view tabs of Tasks, floating at the bottom centre (docs/PLAN-v2.md section 3). Triage and Meetings moved to the side rail and the workspace menu.
 * Filters for the board are chips on the board itself.
 */
export function TasksSubbar() {
  const { segments } = useHashRoute();
  const view = segments[1] ?? 'board';
  const section = (key: string) => (view === key ? 'page' : undefined);
  return (
    // Floating, bottom centre on desktop; inline above the page on a phone, where the bottom edge belongs to the mobile bar.
    <div className="mb-4 flex flex-wrap items-center gap-2 md:fixed md:bottom-5 md:left-1/2 md:z-20 md:mb-0 md:-translate-x-1/2 md:flex-nowrap md:rounded-card md:border md:border-hairline md:bg-surface md:p-1.5 md:shadow-float">
      <nav aria-label="Task layouts" className="seg max-w-full overflow-x-auto">
        {LAYOUTS.map(([k, label, icon]) => (
          <a key={k} href={`#/tasks/${k}`} aria-current={section(k)}><Icon name={icon} className="h-4 w-4" />{label}</a>
        ))}
      </nav>
      <MenuButton label="Views" items={SAVED} className="btn" up><Icon name="view" className="h-4 w-4" />Views</MenuButton>
    </div>
  );
}
