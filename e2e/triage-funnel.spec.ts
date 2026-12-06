import { expect, test } from '@playwright/test';
import { setup } from './support';

// Invented rows only. The strip shows counts, never a title.
test('Triage shows this week\'s counts without any row text', async ({ page }) => {
  const { env } = await setup(page, { seed: false });
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 20 * 86_400_000).toISOString();
  env.fake.seed('Intake', { Title: 'Fictional fresh capture', RawSource: 'share sheet', TriageState: 'New', ReceivedAt: now, Sensitivity: 'normal' });
  env.fake.seed('Intake', { Title: 'Fictional stale capture', RawSource: 'share sheet', TriageState: 'New', ReceivedAt: old, Sensitivity: 'normal' });
  env.fake.seed('Intake', { Title: 'Fictional rejected capture', RawSource: 'share sheet', TriageState: 'Rejected', ReceivedAt: old, StateChangedAt: now, Sensitivity: 'normal' });
  await page.goto('./#/triage');
  const strip = page.getByLabel("This week's intake counts");
  await expect(strip).toContainText('1 rejected');
  await expect(strip).toContainText('1 stuck over 7 days');
  await expect(strip).toContainText('latest step');
  await expect(strip).not.toContainText('Fictional');
});

test('accepting a capture records when it happened', async ({ page }) => {
  const { env } = await setup(page, { seed: false });
  env.fake.seed('Intake', { Title: 'Fictional note to keep', RawSource: 'share sheet', TriageState: 'New', ReceivedAt: new Date().toISOString(), Sensitivity: 'normal' });
  await page.goto('./#/triage');
  const card = page.getByRole('listitem').filter({ hasText: 'Fictional note to keep' });
  await card.getByLabel('Type', { exact: true }).selectOption('intel');
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => env.fake.state.lists.find((l) => l.displayName === 'Intake')!.items[0]!.fields.TriageState).toBe('Accepted');
  expect(env.fake.state.lists.find((l) => l.displayName === 'Intake')!.items[0]!.fields.StateChangedAt).toBeTruthy();
});
