import { expect, test } from '@playwright/test';
import { setup } from './support';

const SP = 'https://bluehealer.sharepoint.com/sites/BlueHealer/Shared%20Documents/fictional.pdf';

test.describe('traction tracker (invented claims, mocked Graph)', () => {
  test('flagged view lists in-use unverified claims; verifying needs evidence and keeps history', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { env } = await setup(page, { seed: false });
    const f = env.fake;
    f.seed('TractionClaims', { Title: 'Fictional claim one', Statement: 'Fictional claim one, said in a deck.', Area: 'Customer discovery', Status: 'Claimed', OwnerDesk: 'Commercial', InUse: true, WhereUsed: 'Deck of record', Sensitivity: 'normal' });
    f.seed('TractionClaims', { Title: 'Fictional claim two', Statement: 'Fictional claim two, with a source.', Area: 'Product', Status: 'Claimed', OwnerDesk: 'Engineering', InUse: true, WhereUsed: 'Data Room', EvidenceLink: { Url: SP, Description: SP }, EvidenceDate: '2026-12-01T12:00:00Z', Sensitivity: 'normal' });
    f.seed('TractionClaims', { Title: 'Fictional unused', Statement: 'Fictional claim not used anywhere.', Area: 'Team', Status: 'Claimed', OwnerDesk: 'Lead', InUse: false, Sensitivity: 'normal' });

    await page.goto('./#/traction/flagged');
    await expect(page.getByRole('heading', { name: 'Claimed or Stale, and in use' })).toBeVisible();
    await expect(page.getByText('Fictional claim one, said in a deck.')).toBeVisible();
    await expect(page.getByRole('table').getByText('Fictional claim not used anywhere.')).toHaveCount(0);

    // No evidence: refused.
    await page.getByRole('button', { name: /Open T-001/ }).click();
    await page.getByRole('button', { name: 'Mark Verified' }).click();
    await expect(page.getByRole('alert')).toContainText('evidence link');

    // With evidence: verified, leaves the flagged view, history records it.
    await page.getByRole('button', { name: /Open T-002/ }).click();
    await page.getByRole('button', { name: 'Mark Verified' }).click();
    await expect(page.getByRole('table').getByText('Fictional claim two, with a source.')).toHaveCount(0);
    await page.goto('./#/traction/all');
    await page.getByRole('button', { name: /Open T-002/ }).click();
    await expect(page.getByLabel('Claim T-002')).toContainText('Santiago');
    await expect(page.getByLabel('Claim T-002').getByText('Verified', { exact: true }).first()).toBeVisible();
  });

  test('the sidebar and workspace menu reach Traction', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page, { seed: false });
    await page.goto('./#/traction/review');
    await expect(page.getByRole('heading', { name: 'Weekly review' })).toBeVisible();
    for (const n of ['Claimed or Stale', 'All claims', 'By area', 'Changed', 'Planned', 'Weekly review', 'Export']) await expect(page.getByRole('link', { name: n, exact: true })).toBeVisible();
  });
});
