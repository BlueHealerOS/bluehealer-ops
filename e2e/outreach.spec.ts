import { expect, test } from '@playwright/test';
import { setup, today } from './support';

// Invented data only. Graph is mocked; nothing is sent.
const candidate = { name: 'Avery Placeholder', email: 'avery.placeholder@example.com', orgDomain: 'example.org', firstSeen: '2026-12-01', messageCount: 3 };
const proposal = { proposalId: 'c1', type: 'CRM candidate', category: 'contact', domain: 'BlueHealer', title: 'Possible new contact', rationale: 'Writes often.', candidate };

test('a contact candidate becomes an outreach task, and closing it offers a prefilled person', async ({ page }) => {
  const { env } = await setup(page, { seed: false });
  const intakeId = env.fake.seed('Intake', { Title: 'Possible new contact', RawSource: 'routine find', TriageState: 'Proposed', ProposedType: 'CRM candidate', ProposalJson: JSON.stringify(proposal), ReceivedAt: new Date().toISOString(), Sensitivity: 'normal' });

  await page.goto('./#/triage');
  const card = page.locator('main').getByRole('listitem').filter({ hasText: 'Possible new contact' });
  await expect(card).toContainText('Avery Placeholder');
  await expect(card).not.toContainText('avery.placeholder@example.com'); // the address is not shown on the card
  await card.getByRole('button', { name: 'Accept as outreach task' }).click();
  await expect(page.locator('main').getByText('Nothing to triage')).toBeVisible();

  const tasks = env.fake.state.lists.find((l) => l.displayName === 'Tasks')!.items;
  expect(tasks).toHaveLength(1);
  expect(tasks[0]!.fields).toMatchObject({ Title: 'Reach out to Avery Placeholder', Kind: 'Outreach', IntakeId: intakeId });
  expect(JSON.stringify(tasks[0]!.fields)).not.toContain('@');

  // Make the task visible in Today, then close it.
  tasks[0]!.fields.Status = 'Next';
  tasks[0]!.fields.Owner = 'Santiago';
  tasks[0]!.fields.DueDate = `${today()}T12:00:00Z`;
  tasks[0]!.fields.ContributionType = 'Operations';
  await page.goto('./#/tasks/today');
  await page.reload(); // the page cached the list before the change above
  await page.getByLabel('Mark "Reach out to Avery Placeholder" done').check();
  await page.getByRole('button', { name: 'Add to CRM' }).click();

  const dlg = page.getByRole('dialog', { name: 'Add person' });
  await expect(dlg.getByLabel('First name', { exact: true })).toHaveValue('Avery');
  await expect(dlg.getByLabel('Last name', { exact: true })).toHaveValue('Placeholder');
  expect(env.fake.state.lists.find((l) => l.displayName === 'CRM People')!.items).toHaveLength(0); // nothing saved yet
  await dlg.getByLabel('Relationship type').selectOption('advisor');
  await dlg.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByRole('heading', { name: 'Avery Placeholder', level: 1 })).toBeVisible();

  const people = env.fake.state.lists.find((l) => l.displayName === 'CRM People')!.items;
  expect(people).toHaveLength(1);
  await expect.poll(() => env.fake.state.lists.find((l) => l.displayName === 'CRM Interactions')!.items.length).toBe(1);
});

test('closing an ordinary task offers nothing', async ({ page }) => {
  await setup(page, { seed: true });
  await page.goto('./#/tasks/today');
  await page.getByLabel('Mark "Prepare benchtop summary" done').check();
  await page.waitForTimeout(500); // an offer, if any, is made right after the close
  await expect(page.getByRole('button', { name: 'Add to CRM' })).toHaveCount(0);
});
