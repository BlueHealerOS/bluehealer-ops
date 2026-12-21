// Milestones: roadmap Forecast and Dependency map drawn from the milestone network. Fictional milestones only.
import { expect, test } from '@playwright/test';
import { setup, today } from './support';

test('Milestones: Forecast and Dependency map show the network, the critical path and open the milestone form', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { env } = await setup(page, { seed: false });
  const a = env.fake.seed('Milestones', { Title: 'Fictional design freeze', Status: 'on track', Owner: 'Santiago', ModelId: 'FX_A', DurLikelyDays: 30, StartDate: `${today()}T12:00:00Z` });
  const b = env.fake.seed('Milestones', { Title: 'Fictional bench test', Status: 'not started', Owner: 'Santiago', ModelId: 'FX_B', DurLikelyDays: 60, DependsOnSpec: `;${a}:FS:0;` });
  env.fake.seed('Milestones', { Title: 'Fictional side study', Status: 'not started', Owner: 'Jay', ModelId: 'FX_C', DurLikelyDays: 10, DependsOnSpec: `;${a}:SS:7;` });
  env.fake.seed('Milestones', { Title: 'Fictional submission gate', Status: 'not started', Owner: 'Both', ModelId: 'FX_D', DurLikelyDays: 5, IsGate: true, DependsOnSpec: `;${b}:FS:0;` });
  env.fake.seed('Milestones', { Title: 'Fictional ordinary milestone', Status: 'on track', Owner: 'Jay', TargetDate: `${today()}T12:00:00Z` });

  await page.goto('./#/tasks/milestones?view=forecast');
  const view = page.getByRole('navigation', { name: 'Milestone view' });
  await expect(view.getByRole('link', { name: 'Forecast' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('group', { name: /Forecast of 4 roadmap milestones/ })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Range' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save snapshot for the weekly run' })).toBeVisible();
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Critical path' }).click();
  await expect(page.getByRole('group', { name: /Forecast of 3 roadmap milestones/ })).toBeVisible();
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Gates' }).click();
  await expect(page.getByRole('group', { name: /Forecast of 1 roadmap milestones/ })).toBeVisible();

  await view.getByRole('link', { name: 'Dependency map' }).click();
  await expect(page.getByRole('group', { name: /Dependency map of 4 milestones/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Fictional side study.*float \d+ days$/ })).toBeVisible();
  await page.getByLabel('Critical path only').check();
  await expect(page.getByRole('group', { name: /Dependency map of 3 milestones/ })).toBeVisible();
  await page.getByRole('button', { name: /Fictional bench test.*critical/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
