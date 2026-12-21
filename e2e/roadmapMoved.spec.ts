// Milestones: What moved compares the two latest model runs from the founders-only library. Fictional runs only.
import { expect, test } from '@playwright/test';
import { setup, today } from './support';

const run = (p80B: string, prob: number, seedK: number) => JSON.stringify({
  scenario: 'A_recommended', label: 'Fictional base case',
  nodes: {
    FX_A: { name: 'Fictional design freeze', p50: '2027-02-01', p80: '2027-02-10', slack_wk: 0 },
    FX_B: { name: 'Fictional submission gate', p50: '2027-05-01', p80: p80B, slack_wk: 0 },
  },
  targets: { FX_B: { target: '2027-06-30', probability: prob } },
  cost_k: { to_seed: { p50: seedK } },
  cashout: { p50: '2027-09-01' },
});
const FILES: Record<string, string> = {
  '2027-01-03-A_recommended.json': run('2027-05-20', 0.9, 100),
  '2027-01-10-A_recommended.json': run('2027-07-15', 0.4, 120),
};

test('Milestones: What moved shows the slip, the target chance, spend and unsupported dates', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { env } = await setup(page, { seed: false });
  env.fake.seed('Milestones', { Title: 'Fictional design freeze', Status: 'on track', Owner: 'Santiago', ModelId: 'FX_A', DurLikelyDays: 30 });
  env.fake.seed('Milestones', { Title: 'Fictional submission gate', Status: 'not started', Owner: 'Both', ModelId: 'FX_B', DurLikelyDays: 5, IsGate: true, TargetDate: '2027-06-30T12:00:00Z' });
  const ms = env.fake.seed('Milestones', { Title: 'Fictional unmodelled step', Status: 'not started', Owner: 'Jay', ModelId: 'FX_Z', DurLikelyDays: 5 });
  env.fake.seed('MilestoneHistory', { MilestoneId: ms, Field: 'DurLikelyDays', FromValue: '3', ToValue: '5', ChangedBy: 'Santiago', ChangedOn: `${today()}T12:00:00Z` });
  await page.route('https://graph.microsoft.com/**', async (route) => {
    const url = new URL(route.request().url());
    const path = decodeURIComponent(url.pathname);
    if (/\/sites\/[^/]+\/drives$/.test(path)) return route.fulfill({ json: { value: [{ id: 'drive-fx', name: 'Documents' }] } });
    if (path.endsWith('/roadmap/runs:/children')) return route.fulfill({ json: { value: [...Object.keys(FILES), 'README.md'].map((name) => ({ name, file: {} })) } });
    const m = /\/roadmap\/runs\/([^:]+):\/content$/.exec(path);
    if (m) return route.fulfill({ status: 200, contentType: 'application/json', body: FILES[m[1]!] ?? '' });
    return route.fallback();
  });

  await page.goto('./#/tasks/milestones?view=moved');
  await expect(page.getByRole('navigation', { name: 'Milestone view' }).getByRole('link', { name: 'What moved' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Run of 2027-01-10, compared with 2027-01-03.')).toBeVisible();
  await expect(page.getByText(/target 2027-06-30, chance 40% \(was 90%\)/)).toBeVisible();
  const moved = page.getByRole('table', { name: 'Milestones that moved' });
  await expect(moved.getByRole('row', { name: /Fictional submission gate.*2027-05-20 to 2027-07-15.*\+56 d/ })).toBeVisible();
  await expect(page.getByText(/Spend to seed: \$120K \(was \$100K\)/)).toBeVisible();
  await expect(page.getByText(/is 15 days before the 80% date 2027-07-15/)).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Fictional unmodelled step' }).filter({ hasText: 'not in this run yet' })).toBeVisible();
  await expect(page.getByText(/DurLikelyDays 3 to 5, by Santiago/)).toBeVisible();
  await moved.getByRole('button', { name: 'Fictional submission gate' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Milestones: What moved says so when no run exists yet', async ({ page }) => {
  const { env } = await setup(page, { seed: false });
  env.fake.seed('Milestones', { Title: 'Fictional design freeze', Status: 'on track', Owner: 'Santiago', ModelId: 'FX_A', DurLikelyDays: 30 });
  await page.route('https://graph.microsoft.com/**', async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (/\/sites\/[^/]+\/drives$/.test(path)) return route.fulfill({ json: { value: [{ id: 'drive-fx', name: 'Documents' }] } });
    if (path.endsWith('/roadmap/runs:/children')) return route.fulfill({ status: 404, json: { error: { code: 'itemNotFound', message: 'fictional' } } });
    return route.fallback();
  });
  await page.goto('./#/tasks/milestones?view=moved');
  await expect(page.getByText(/No model run yet/)).toBeVisible();
});
