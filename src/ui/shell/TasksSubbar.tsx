import { DEFAULT_VIEWS } from '../../domain/filters';
import { Icon } from '../icons';
import { MenuButton } from '../MenuButton';
import { LAYOUTS, QUEUES } from '../nav';
import { useHashRoute } from '../router';
import { useNavCounts } from '../Sidebar';

/** Saved views that duplicate a layout or queue are not listed twice. */
const LISTED = new Set([...LAYOUTS.map((l) => `/tasks/${l[0]}`), ...QUEUES.map((q) => `/tasks/${q[0]}`)]);
const SAVED = DEFAULT_VIEWS.filter((v) => !LISTED.has(v.path)).map((v) => [`#${v.path}`, v.name] as const);

/**
 * The second bar inside Tasks (docs/PLAN-v2.md section 3): the layouts, saved views, and the sections that used to sit in the sidebar.
 * Filters for the board are chips on the board itself.
 */
export function TasksSubbar() {
  const { segments } = useHashRoute();
  const view = segments[1] ?? 'board';
  const { counts } = useNavCounts();
  const section = (key: string) => (view === key ? 'page' : undefined);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <nav aria-label="Task layouts" className="seg">
        {LAYOUTS.map(([k, label, icon]) => (
          <a key={k} href={`#/tasks/${k}`} aria-current={section(k)}><Icon name={icon} className="h-4 w-4" />{label}</a>
        ))}
      </nav>
      <MenuButton label="Views" items={SAVED} className="btn"><Icon name="view" className="h-4 w-4" />Views</MenuButton>
      <nav aria-label="Task sections" className="ml-auto hidden items-center gap-1 md:flex">
        <a className="nav-link !min-h-9" href="#/tasks/milestones" aria-current={section('milestones')}><Icon name="milestones" />Milestones</a>
        <a className="nav-link !min-h-9" href="#/tasks/triage" aria-current={section('triage')}><Icon name="triage" />Triage<span className="nav-count">{counts.triage ?? 0}</span></a>
        <a className="nav-link !min-h-9" href="#/tasks/meetings" aria-current={section('meetings')}><Icon name="meetings" />Meetings</a>
      </nav>
    </div>
  );
}
