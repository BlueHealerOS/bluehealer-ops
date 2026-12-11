import { expect, test } from '@playwright/test';
import { setupBoard, today } from './support';

test('a triage card arrives with its fields suggested, and the founder can change them before accepting', async ({ page }) => {
  const { env } = await setupBoard(page);
  env.fake.seed('Milestones', { Title: 'Fictional prototype build', Status: 'on track', Owner: 'Santiago', TargetDate: `${today()}T12:00:00Z`, Track: ['Research and Development'] });
  env.fake.seed('Intake', { Title: 'Review revised hardware quote', Raw: 'Quote for the fictional prototype build is attached.', RawSource: 'email', TriageState: 'New', ReceivedAt: new Date().toISOString(), Sensitivity: 'normal' });
  await page.goto('./#/tasks/triage');
  const card = page.locator('main').getByRole('listitem').filter({ hasText: 'Review revised hardware quote' });
  await expect(card.getByText('Fields suggested')).toBeVisible();
  await expect(card.getByLabel('Workstream')).toHaveValue(/\d+/); // Hardware, from the text
  await expect(card.getByLabel('Column')).toHaveValue('This week'); // due date is within a week
  await expect(card.getByLabel('Milestone', { exact: true })).not.toHaveValue('');
  await expect(card.getByLabel('Due date')).toHaveValue(today());
  await card.getByLabel('Priority').selectOption('P0');
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect(page.locator('main').getByText('Nothing to triage')).toBeVisible();
  await page.goto('./#/tasks/board');
  await expect(page.locator('main').getByText('Review revised hardware quote')).toBeVisible();
});
