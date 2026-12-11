import { isClosed, proposeToday } from '../domain/tasks';
import { etToday } from '../domain/time';
import type { MilestoneFull } from '../domain/types';
import { useOps } from './ctx';
import { useItems, useNow, useSettings, useTasks } from './data';
import { dueText } from './board/Card';
import { TriageOpenCount } from './homeCounts';

const longDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

function Tile({ label, n, sub, href }: { label: string; n: number | string; sub: string; href: string }) {
  return (
    <a className="card block no-underline hover:bg-primary-soft/10" href={href}>
      <span className="block text-sm text-ink-muted">{label}</span>
      <span className="block text-[1.75rem] font-semibold leading-tight">{n}</span>
      <span className="block text-xs text-ink-muted">{sub}</span>
    </a>
  );
}

/**
 * Home: where the founder lands to see what needs them, with a link to each place. Counts come from data the app already reads;
 * nothing here is written. The founder is set from the sign-in, so there is no name picker.
 */
export function HomePage() {
  const { founder } = useOps();
  const today = etToday(useNow());
  const { settings } = useSettings();
  const tasks = useTasks().data ?? [];
  const milestones = useItems<MilestoneFull>('Milestones').data ?? [];
  const mine = tasks.filter((t) => t.Owner === founder || t.Owner === 'Both');
  const plan = proposeToday(mine, today, settings.todayCap);
  const overdue = mine.filter((t) => !isClosed(t) && t.DueDate && t.DueDate.slice(0, 10) < today);
  const atRisk = milestones.filter((m) => m.Status === 'at risk' || m.Status === 'late');
  return (
    <section aria-labelledby="home-h" className="space-y-5">
      <div>
        <h1 id="home-h" className="text-[1.75rem] md:text-display">Hello, {founder}</h1>
        <p className="text-sm text-ink-muted">{longDay(today)}. What needs you, with a link to each place.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Summary">
        <Tile label="Today's plan" n={plan.length} sub="tasks planned" href="#/tasks/today" />
        <Tile label="Overdue tasks" n={overdue.length} sub="past their date" href="#/tasks/hygiene" />
        <TriageOpenCount render={(n) => <Tile label="Intake to triage" n={n} sub="waiting for a decision" href="#/tasks/triage" />} />
        <Tile label="Milestones at risk" n={atRisk.length} sub="at risk or late" href="#/tasks/milestones" />
      </div>
      <section aria-labelledby="home-plan" className="card space-y-2">
        <h2 id="home-plan" className="text-title">Today's plan</h2>
        {plan.length === 0 ? <p className="text-sm text-ink-muted">Nothing planned for today.</p> : (
          <ul className="divide-y divide-hairline">{plan.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 py-2 text-sm"><span className="font-medium">{t.Title}</span>{t.Priority && <span className="chip">{t.Priority}</span>}{t.DueDate && <span className="chip">{dueText(t.DueDate.slice(0, 10), today)}</span>}</li>
          ))}</ul>
        )}
      </section>
      <nav aria-label="Places" className="card space-y-2">
        <h2 className="text-title">Go to</h2>
        <div className="flex flex-wrap gap-2">
          {[['#/tasks/board', 'Board'], ['#/tasks/week', 'This week'], ['#/tasks/waiting', 'Waiting on others'], ['#/tasks/proposed', 'Suggested'], ['#/crm/today', 'CRM'], ['#/engineering/home', 'Engineering']].map(([href, label]) => <a key={href} className="btn" href={href}>{label}</a>)}
        </div>
      </nav>
    </section>
  );
}
