// Milestones: Gantt and Timeline views with the range buttons. Fictional milestones only.
import { expect, test } from '@playwright/test';
import { setup, today } from './support';

const day = (n: number) => { const d = new Date(`${today()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return `${d.toISOString().slice(0, 10)}T12:00:00Z`; };

test('Milestones: Gantt is the default, Timeline is one click away, and the range buttons filter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { env } = await setup(page, { seed: false });
  env.fake.seed('Milestones', { Title: 'Near fictional milestone', Status: 'on track', Owner: 'Santiago', TargetDate: day(10) });
  env.fake.seed('Milestones', { Title: 'Far fictional milestone', Status: 'not started', Owner: 'Jay', TargetDate: day(500) });
  env.fake.seed('Milestones', { Title: 'Past fictional milestone', Status: 'done', Owner: 'Both', TargetDate: day(-200) });
  await page.goto('./#/tasks/milestones');
  const view = page.getByRole('navigation', { name: 'Milestone view' });
  await expect(view.getByRole('link', { name: 'Gantt' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('img', { name: /Gantt chart of 3 milestones/ })).toBeVisible();
  const range = page.getByRole('group', { name: 'Range' });
  await range.getByRole('button', { name: 'Next 4 Qs' }).click();
  await expect(page).toHaveURL(/range=next4/);
  await expect(page.getByRole('img', { name: /Gantt chart of 1 milestones/ })).toBeVisible();
  await range.getByRole('button', { name: 'Historical' }).click();
  await expect(page.getByRole('img', { name: /Gantt chart of 1 milestones/ })).toBeVisible();
  await view.getByRole('link', { name: 'Timeline' }).click();
  await expect(page.getByRole('img', { name: /Timeline of 1 milestones/ })).toBeVisible();
  await range.getByRole('button', { name: 'All' }).click();
  await expect(page.getByRole('img', { name: /Timeline of 3 milestones/ })).toBeVisible();
});
