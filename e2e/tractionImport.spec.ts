import { expect, test } from '@playwright/test';
import { setup } from './support';

const HEAD = 'Title,Statement,Area,Status,OwnerDesk,WhereUsed,InUse,EvidenceLink,EvidenceDate,Note,TargetDate,GateKey';
const file = [HEAD, ',A fictional claim said in a deck.,Customer discovery,Claimed,Commercial,Deck of record,TRUE,,,Fictional note,,', ',A fictional milestone reached.,Regulatory,Planned,Regulatory,,FALSE,,,,2029-11-08,'].join('\n');

test('Admin imports starting rows after a dry run, then Traction shows them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { env } = await setup(page, { seed: false });
  await page.goto('./#/admin');
  await page.getByLabel('Starting rows (CSV)').setInputFiles({ name: 'rows.csv', mimeType: 'text/csv', buffer: Buffer.from(file) });
  await page.getByRole('button', { name: 'Run traction dry run' }).click();
  const dry = page.getByRole('region', { name: 'Traction import dry run' });
  await expect(dry.getByText('Claims to create: 1')).toBeVisible();
  await expect(dry.getByText('Planned rows to create: 1')).toBeVisible();
  expect(await env.store.items('TractionClaims')).toHaveLength(0); // the dry run wrote nothing

  await dry.getByRole('button', { name: 'Import now' }).click();
  await expect(page.getByRole('status')).toContainText('2 created');
  expect(await env.store.items('TractionHistory')).toHaveLength(2);

  await page.goto('./#/traction/flagged');
  await expect(page.getByRole('table').getByText('A fictional claim said in a deck.')).toBeVisible();
  await page.goto('./#/traction/planned');
  await expect(page.getByRole('table').getByText('A fictional milestone reached.')).toBeVisible();
});

test('a file with a Verified row is refused with a plain message', async ({ page }) => {
  await setup(page, { seed: false });
  await page.goto('./#/admin');
  await page.getByLabel('Starting rows (CSV)').setInputFiles({ name: 'rows.csv', mimeType: 'text/csv', buffer: Buffer.from([HEAD, ',X.,Product,Verified,Lead,,,,,,,'].join('\n')) });
  await page.getByRole('button', { name: 'Run traction dry run' }).click();
  await expect(page.getByText(/cannot be imported/)).toBeVisible();
});
