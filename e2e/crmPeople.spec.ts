import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { setup } from './support';

const FIXTURE = './?fixture=crm#/crm';

test.describe('CRM person card and organization tree (fixture mode, invented data)', () => {
  test.beforeEach(async ({ page }) => { await setup(page, { seed: false }); });

  test('the profile shows its groups, and a new person gets a greeting from the name they go by', async ({ page }) => {
    await page.goto(`${FIXTURE}/people`);
    await page.getByRole('button', { name: 'Add person' }).click();
    const dlg = page.getByRole('dialog', { name: 'Add person' });
    await dlg.getByLabel('First name', { exact: true }).fill('Roberta');
    await dlg.getByLabel('Last name', { exact: true }).fill('Example Garcia');
    await dlg.getByLabel('Relationship type').selectOption('advisor');
    await dlg.locator('summary', { hasText: 'More' }).click();
    await dlg.getByLabel('Goes by').fill('Bex');
    await dlg.getByRole('button', { name: 'Add person' }).click();
    await expect(page.getByRole('heading', { name: 'Bex Example Garcia', level: 1 })).toBeVisible();
    for (const g of ['Identity', 'Work', 'Contact', 'Context', 'Relationship', 'Interaction history']) {
      await expect(page.getByRole('heading', { name: g })).toBeVisible();
    }
  });

  test('the newsletter filter and the search over other emails work', async ({ page }) => {
    await page.goto(`${FIXTURE}/people`);
    await page.getByLabel('Newsletter status').selectOption('unsubscribed');
    await expect(page.getByText('Indigo Example')).toBeVisible();
    await expect(page.getByText('Unsubscribed: no mailings')).toBeVisible();
    await expect(page.getByText('Avery Fixture')).toHaveCount(0);
    await page.getByLabel('Newsletter status').selectOption('');
    await page.getByRole('searchbox').fill('fixture.alt@example.net');
    await expect(page.getByText('Avery Fixture')).toBeVisible();
  });

  test('an organization page lists its child and the people below it; the parent can be set and cleared', async ({ page }) => {
    await page.goto(`${FIXTURE}/org/5`);
    await expect(page.getByRole('list', { name: 'Child organizations' })).toContainText('Example Sensors Ltd');
    await expect(page.getByRole('list', { name: 'People at Example Sensors Ltd' })).toContainText('Lane Example');
    await page.goto(`${FIXTURE}/org/6`);
    await expect(page.getByText('Part of')).toContainText('Example Device Co');
    await page.getByRole('button', { name: 'Parent organization' }).click();
    const dlg = page.getByRole('dialog', { name: 'Parent organization of Example Sensors Ltd' });
    await dlg.getByLabel('Parent organization').selectOption('');
    await dlg.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Part of')).toHaveCount(0);
  });

  test('delete organization is blocked while people remain, then removes an empty one', async ({ page }) => {
    await page.goto(`${FIXTURE}/org/6`);
    await page.getByRole('button', { name: 'Delete' }).click();
    const blocked = page.getByRole('dialog', { name: 'Delete Example Sensors Ltd' });
    await expect(blocked.getByRole('button', { name: 'Delete organization' })).toBeDisabled();
    await blocked.getByRole('button', { name: 'Cancel' }).click();
    await expect(blocked).toHaveCount(0);
    await page.goto(`${FIXTURE}/organizations`);
    await page.getByRole('button', { name: 'Add organization' }).click();
    const add = page.getByRole('dialog', { name: 'Add organization' });
    await add.getByLabel('Name').fill('Example Holdings');
    await add.getByLabel('Type').selectOption({ index: 1 });
    await add.getByRole('button', { name: 'Add organization' }).click();
    await page.getByRole('button', { name: 'Delete' }).click();
    const dlg = page.getByRole('dialog', { name: 'Delete Example Holdings' });
    await dlg.getByRole('button', { name: 'Delete organization' }).click();
    await expect(page.getByRole('heading', { name: 'Organizations' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Example Holdings' })).toHaveCount(0);
  });

  test('Needs attention lists Profile gaps and Verify for tracked people only, with no reminders', async ({ page }) => {
    await page.goto(`${FIXTURE}/attention`);
    const gaps = page.getByRole('list', { name: 'Profile gaps' });
    await expect(page.getByRole('heading', { name: 'Profile gaps (7)' })).toBeVisible();
    await expect(gaps).toContainText('Blake Sample');
    await expect(gaps).toContainText('3 of 7 filled');
    await expect(gaps).not.toContainText('Avery Fixture'); // all 7 core fields filled
    await expect(gaps).not.toContainText('Harper Fixture'); // importance 3 is not tracked
    await expect(page.getByRole('heading', { name: 'Verify (7)' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Verify' })).not.toContainText('Avery Fixture'); // verified 2026-10-01
    await page.goto(`${FIXTURE}/today`);
    await expect(page.getByText('Profile gaps')).toHaveCount(0);
  });

  test('the weekly people CSV omits personal fields unless the tick is set', async ({ page }) => {
    await page.goto(`${FIXTURE}/export`);
    const get = async () => { const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download people' }).click()]); return readFileSync(await dl.path(), 'utf8'); };
    const plain = await get();
    expect(plain).toContain('newsletter_status');
    expect(plain).not.toContain('personal_phone');
    expect(plain).not.toContain('avery.fixture.alt@example.net');
    await page.getByLabel(/Include personal fields/).check();
    const withPersonal = await get();
    expect(withPersonal).toContain('personal_phone');
    expect(withPersonal).toContain('avery.fixture.alt@example.net');
  });

  test('deleting a person names the people whose mutual connections will change', async ({ page }) => {
    await page.goto(`${FIXTURE}/person/4`);
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('list', { name: 'What will be deleted' })).toContainText('mutual connections of 1 person (Avery Fixture)');
  });

  for (const width of [1440, 390]) {
    test(`Add person, profile, organization page and delete sheet are axe-clean at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const { default: AxeBuilder } = await import('@axe-core/playwright');
      const check = async () => {
        const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      };
      await page.goto(`${FIXTURE}/people`);
      await page.getByRole('button', { name: 'Add person' }).click();
      await page.getByRole('dialog', { name: 'Add person' }).locator('summary', { hasText: 'More' }).click();
      await check();
      await page.keyboard.press('Escape');
      await page.goto(`${FIXTURE}/person/1`);
      await check();
      await page.goto(`${FIXTURE}/org/5`);
      await check();
      await page.getByRole('button', { name: 'Delete' }).click();
      await check();
    });
  }
});
