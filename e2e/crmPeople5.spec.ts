import { expect, test } from '@playwright/test';
import { setup } from './support';

const FIXTURE = './?fixture=crm#/crm';

test.describe('CRM import columns, tags and current location (D35, fixture mode, invented data)', () => {
  test.beforeEach(async ({ page }) => { await setup(page, { seed: false }); });

  test('the profile shows email status, tags, the present location and "Imported last contact" in the Relationship group', async ({ page }) => {
    await page.goto(`${FIXTURE}/person/1`);
    const rel = page.getByRole('region', { name: 'Relationship' });
    await expect(rel).toContainText('Imported last contact');
    await expect(rel).toContainText('Two-way call or meeting');
    await expect(page.getByText('Email status')).toBeVisible();
    await expect(page.getByText('Current city')).toBeVisible();
    await expect(page.getByText('Boston').first()).toBeVisible();
  });

  test('tags and the present location can be edited, found by search, and filtered', async ({ page }) => {
    await page.goto(`${FIXTURE}/person/20`);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const dlg = page.getByRole('dialog', { name: /Edit/ });
    await dlg.getByLabel('Add a tag').fill('conference lead');
    await dlg.getByRole('button', { name: 'Add tag' }).click();
    await dlg.getByLabel('Current city').fill('Lyon');
    await dlg.getByLabel('Current country').fill('France');
    await dlg.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('list', { name: 'Tags' })).toContainText('conference lead');
    await page.goto(`${FIXTURE}/people`);
    await page.getByRole('searchbox').fill('conference');
    await expect(page.getByRole('list', { name: 'People' }).getByRole('listitem')).toHaveCount(1);
    await page.getByRole('searchbox').fill('');
    await page.getByLabel('Current city').selectOption('Lyon');
    await expect(page.getByRole('list', { name: 'People' }).getByRole('listitem')).toHaveCount(1);
    await page.getByLabel('Current country').selectOption('France');
    await expect(page.getByRole('list', { name: 'People' }).getByRole('listitem')).toHaveCount(1);
    await page.getByLabel('Current city').selectOption('Boston');
    await expect(page.getByText('No one matches.')).toBeVisible();
  });

  test('a person tagged BlueHealer team leaves Today (A10 in fixture mode)', async ({ page }) => {
    await page.goto(`${FIXTURE}/today`);
    await expect(page.getByRole('list', { name: 'Due' })).toContainText('Emery Fixture');
    await page.goto(`${FIXTURE}/person/5`);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const dlg = page.getByRole('dialog', { name: /Edit/ });
    await dlg.getByLabel('BlueHealer team').check();
    await dlg.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('BlueHealer team: left out of Today and reminders')).toBeVisible();
    await page.goto(`${FIXTURE}/today`);
    await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Due' })).not.toContainText('Emery Fixture');
    await page.goto(`${FIXTURE}/people`);
    await page.getByLabel('Tag', { exact: true }).selectOption('BlueHealer team');
    await expect(page.getByRole('list', { name: 'People' })).toContainText('Emery Fixture');
  });

  test('an email status needs an email, and the export keeps the current location behind the personal tick', async ({ page }) => {
    await page.goto(`${FIXTURE}/people`);
    await page.getByLabel('Email status').selectOption('Verified');
    await expect(page.getByRole('list', { name: 'People' }).getByRole('listitem')).toHaveCount(1);
    await page.goto(`${FIXTURE}/export`);
    await expect(page.getByText(/current city, state and country/)).toBeVisible();
  });
});
