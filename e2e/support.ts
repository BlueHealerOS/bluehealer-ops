import type { Page } from '@playwright/test';
import { provisioned } from '../tests/helpers';
import { applyProvision, planProvision } from '../src/provision/provision';
import { CRM_LISTS } from '../src/crm/schema';
import { etToday } from '../src/domain/time';
import { addDays } from '../src/domain/time';

export const today = () => etToday(new Date());
export { addDays };

/** Fictional fixtures only. Graph is fully mocked; nothing leaves the browser. */
export async function setup(page: Page, opts: { signedIn?: boolean; forbidden?: boolean; seed?: boolean } = {}) {
  const env = await provisioned();
  await applyProvision(env.client, await planProvision(env.client, await env.store.siteId(), CRM_LISTS)); // the four CRM lists, empty
  env.store.invalidate();
  if (opts.seed !== false) {
    const t = today();
    env.fake.seed('Tasks', { Title: 'Prepare benchtop summary', Status: 'Next', Priority: 'P0', Owner: 'Santiago', ThisWeek: true, ContributionType: 'Operations' });
    env.fake.seed('Tasks', { Title: 'Send fictional follow-up', Status: 'Next', Priority: 'P1', Owner: 'Santiago', DueDate: `${addDays(t, -2)}T12:00:00Z`, ContributionType: 'Operations' });
    env.fake.seed('Tasks', { Title: 'Weekly review', Status: 'Next', Priority: 'P2', Owner: 'Santiago', DueDate: `${t}T12:00:00Z`, Recurrence: 'weekly:MO', ContributionType: 'Operations' });
    env.fake.seed('Tasks', { Title: 'Jay only item', Status: 'Next', Priority: 'P1', Owner: 'Jay', DueDate: `${t}T12:00:00Z` });
    env.fake.seed('Tasks', { Title: 'Untyped inbox item', Status: 'Inbox', Owner: 'Santiago' });
    env.fake.seed('Tasks', { Title: 'Waiting on fictional vendor', Status: 'Waiting', Owner: 'Santiago', WaitingOn: 'Example Vendor', WaitingExpected: `${addDays(t, -1)}T12:00:00Z` });
    env.fake.seed('Tasks', { Title: 'Machine proposed task', Status: 'Proposed', Owner: 'Unassigned' });
  }
  env.fake.state.forbidden = opts.forbidden ?? false;
  let graphCalls = 0;
  await page.route('https://graph.microsoft.com/**', async (route) => {
    graphCalls++;
    const req = route.request();
    const h = env.fake.handle(req.method(), req.url(), req.postData() ? JSON.parse(req.postData()!) : undefined, req.headers());
    await route.fulfill({ status: h.status, contentType: 'application/json', headers: h.headers, ...(h.status === 204 ? {} : { body: JSON.stringify(h.body) }) });
  });
  // Any other external request is a test failure waiting to happen: block it.
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.request().url().startsWith('https://graph.microsoft.com') ? route.fallback() : route.abort());
  if (opts.signedIn !== false) {
    await page.addInitScript(() => {
      sessionStorage.setItem('e2e-account', JSON.stringify({ name: 'Test Founder', username: 'founder@example.test', tenantId: 'e2e' }));
      localStorage.setItem('ops-founder', 'Santiago');
    });
  }
  return { env, graphCalls: () => graphCalls };
}

/**
 * A board that is ready (docs/PLAN-v2.md): the lists carry the v2 columns, the migration is recorded, workstreams exist and the cards
 * are already in their columns. Invented data only.
 */
export async function setupBoard(page: Page, opts: { signedIn?: boolean } = {}) {
  const s = await setup(page, { seed: false, ...opts });
  const f = s.env.fake;
  const t = today();
  const iso = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  const ws = (name: string, i: number, color: string) => f.seed('Labels', { Title: name, Facet: 'Workstream', Value: name, Color: color, SortOrder: i, Active: true, Sensitivity: 'normal' });
  const hardware = ws('Hardware', 2, '#2F80C9');
  const fundraising = ws('Fundraising', 1, '#B45309');
  ws('Regulatory', 3, '#0F766E');
  ws('Workspace and AI', 4, '#6D28D9');
  f.seed('Settings', { Title: 'migrationV2', Key: 'migrationV2', ValueJson: '{}', Scope: 'global', Sensitivity: 'normal' });
  const card = (title: string, fields: Record<string, unknown>) =>
    f.seed('Tasks', { Title: title, Owner: 'Santiago', Kind: 'Task', Sensitivity: 'normal', LastTouched: iso(-1), ...fields });
  const ids = {
    summary: card('Prepare benchtop summary', { Status: 'This week', SortKey: 1024, WorkstreamId: hardware, Priority: 'P0' }),
    followUp: card('Send fictional follow-up', { Status: 'Backlog', SortKey: 1024, WorkstreamId: fundraising, DueDate: `${addDays(t, 2)}T12:00:00Z` }),
    vendor: card('Book fictional vendor call', { Status: 'Backlog', SortKey: 2048 }),
    review: card('Weekly review', { Status: 'Backlog', SortKey: 3072, Recurrence: 'weekly:MO', DueDate: `${t}T12:00:00Z` }),
    protocol: card('Draft fictional protocol', { Status: 'In progress', SortKey: 1024, WorkstreamId: hardware, Checklist: '[{"text":"a","done":true},{"text":"b","done":false}]' }),
    waiting: card('Waiting on fictional vendor', { Status: 'Waiting', SortKey: 1024, WaitingOn: 'Example Vendor', CheckAgain: `${addDays(t, 3)}T12:00:00Z` }),
    decision: card('Choose fictional supplier', { Status: 'Backlog', SortKey: 4096, Kind: 'Decision', WorkstreamId: fundraising }),
    restricted: card('Restricted fictional item', { Status: 'Backlog', SortKey: 5120, Sensitivity: 'restricted' }),
    jay: card('Fictional item for Jay', { Status: 'This week', SortKey: 2048, Owner: 'Jay', WorkstreamId: hardware }),
    done: card('Finished fictional item', { Status: 'Done', ClosedBy: 'Santiago', CompletedAt: iso(-2) }),
    old: card('Old finished fictional item', { Status: 'Done', ClosedBy: 'Jay', CompletedAt: iso(-40) }),
    proposed: card('Machine proposed task', { Status: 'Proposed', Owner: 'Unassigned' }),
  };
  return { ...s, ids, hardware, fundraising };
}
