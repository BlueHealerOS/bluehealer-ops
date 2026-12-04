import { expect, test } from '@playwright/test';
import { setup } from './support';

// Invented values only.
const orgs = 'Name,OrgType,Domain,RelationshipToBH,ParentOrganization,Confirmed\nExample Device Co,industry,example.com,ecosystem,,Y\nExample Payer Group,payer,,,,N\n';
const people = [
  'Key,Organization,RelationshipType,Owner,Stage,FirstName,LastName,JobTitle,MutualConnections',
  'arivera,Example Device Co,advisor,Santiago,Mapped,Alex,Rivera Gomez,Surgeon,slee',
  'slee,Example Device Co,consultant,Jay,Active,Sam,Lee,Consultant,arivera',
  'pkim,Example Payer Group,payer,Jay,Mapped,Pat,Kim,Analyst,',
].join('\n');
const file = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

const count = (env: Awaited<ReturnType<typeof setup>>['env'], list: string) => env.fake.state.lists.find((l: { displayName: string }) => l.displayName === list)?.items.length ?? 0;

test('the sheet import shows a dry run, writes only after the confirmation code, and a second run shows nothing new', async ({ page }) => {
  const { env } = await setup(page, { seed: false });
  await page.goto('./#/admin');
  await page.getByLabel('People sheet (CSV)').setInputFiles(file('People.csv', people));
  await page.getByLabel('Organizations sheet (CSV, optional)').setInputFiles(file('Organizations.csv', orgs));
  await page.getByRole('button', { name: 'Run dry run' }).click();
  const dry = page.getByRole('region', { name: 'Sheet import dry run (CRM lists)' });
  await expect(dry.getByText('people new: 2')).toBeVisible();
  await expect(dry.getByText('organizations to confirm: 1')).toBeVisible();
  await expect(dry.getByText('mutual links to add: 2')).toBeVisible();
  expect(count(env, 'CRM People')).toBe(0); // the dry run wrote nothing

  const importNow = dry.getByRole('button', { name: 'Import now' });
  await expect(importNow).toBeDisabled();
  await dry.getByLabel('Confirmation code').fill(await dry.locator('code').innerText());
  await importNow.click();
  await expect(page.getByRole('status')).toContainText('Created 1 organizations and 2 people');
  expect(count(env, 'CRM People')).toBe(2);

  await page.getByLabel('People sheet (CSV)').setInputFiles(file('People.csv', people));
  await page.getByRole('button', { name: 'Run dry run' }).click();
  const again = page.getByRole('region', { name: 'Sheet import dry run (CRM lists)' });
  await expect(again.getByText('people new: 0')).toBeVisible();
  await expect(again.getByText('mutual links to add: 0')).toBeVisible();
});

test('a file that is not the People sheet is refused with a clear message', async ({ page }) => {
  await setup(page, { seed: false });
  await page.goto('./#/admin');
  await page.getByLabel('People sheet (CSV)').setInputFiles(file('Wrong.csv', 'FirstName,LastName\nA,B\n'));
  await page.getByRole('button', { name: 'Run dry run' }).click();
  await expect(page.getByRole('status')).toContainText('no Key column');
});
