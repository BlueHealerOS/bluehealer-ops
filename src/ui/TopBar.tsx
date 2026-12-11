import { useOps } from './ctx';
import { AvatarMenu } from './AvatarMenu';
import { Icon } from './icons';
import { MenuButton } from './MenuButton';
import { NotificationBell } from './Notifications';
import { HOME_ITEM, MORE_ITEMS, WORKSPACES, activeWorkspace } from './nav';

const MENU_ITEMS = [HOME_ITEM, ...WORKSPACES.map(([, label, href]) => [href, label] as const), ...MORE_ITEMS] as const;
import { useHashRoute } from './router';
import wordmark from '../assets/brand/wordmark-notag-dark.svg';
import marque from '../assets/brand/marque.svg';

export const TOPBAR_H = 57;

export function TopBar() {
  const { search, setSearch } = useOps();
  const { segments } = useHashRoute();
  const ws = activeWorkspace(segments);
  const wsName = segments[0] === 'home' ? 'Home' : ws === 'tasks' ? 'Task Manager' : WORKSPACES.find(([k]) => k === ws)?.[1] ?? 'Workspace';
  return (
    <header className="sticky top-0 z-20 border-b border-hairline bg-surface pt-[env(safe-area-inset-top)]">
      <div className="flex flex-nowrap items-center gap-2 px-3 py-2 md:px-6">
        {/* One control: the logo with the workspace name under it opens the workspace menu. */}
        <div className="hidden shrink-0 md:block">
          <MenuButton label={`${wsName} workspaces`} items={MENU_ITEMS} className="flex items-center gap-2.5 rounded-control px-2 py-0.5 hover:bg-primary-soft/20">
            <img src={marque} alt="" className="h-7 w-7" />
            <span className="text-left leading-none"><img src={wordmark} alt="BlueHealer" className="h-[1.1rem] w-auto" /><span className="mt-1 block text-xs text-ink-muted">{wsName}</span></span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="text-ink-muted"><path d="m6 9 6 6 6-6" /></svg>
          </MenuButton>
        </div>
        <a href="#/tasks/today" className="shrink-0 md:hidden" aria-label="BlueHealer Ops, go to Today"><img src={marque} alt="" className="h-8 w-8" /></a>
        <div className="relative min-w-0 flex-1 md:ml-3 md:max-w-xs">
          <label className="sr-only" htmlFor="global-search">Search tasks</label>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input id="global-search" className="input !pl-9" placeholder="Search tasks" value={search}
            onChange={(e) => { setSearch(e.target.value); if (segments[0] !== 'tasks') location.hash = '#/tasks/list'; }} />
          <kbd className="kbd pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 md:block" aria-hidden="true">/</kbd>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <NotificationBell />
          <div className="hidden md:block"><AvatarMenu /></div>
        </div>
      </div>
    </header>
  );
}
