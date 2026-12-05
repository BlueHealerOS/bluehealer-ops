// Generates the D35 pull request 2 screenshots from fixture mode only. Invented data throughout.
// Run: CRM_EVIDENCE=1 npx playwright test e2e/crmEvidencePeople5.spec.ts --trace off
// Skipped otherwise, so CI never rewrites the files.
import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { setup } from './support';

const OUT = new URL('../docs/crm/evidence/people-5/', import.meta.url).pathname;
const FIXTURE = './?fixture=crm#/crm';
test.skip(!process.env.CRM_EVIDENCE, 'evidence is generated on request');
test.describe.configure({ mode: 'serial' });
mkdirSync(OUT, { recursive: true });

for (const width of [1440, 390]) {
  test(`screenshots at ${width}px`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    await setup(page, { seed: false });
    await page.goto(`${FIXTURE}/person/1`);
    await expect(page.getByRole('region', { name: 'Relationship' })).toContainText('Imported last contact');
    await page.screenshot({ path: `${OUT}profile-${width}.png`, fullPage: true });
    await page.goto(`${FIXTURE}/people`);
    await page.getByLabel('Current country').selectOption('United States');
    await page.screenshot({ path: `${OUT}people-filter-${width}.png`, fullPage: true });
    await page.goto(`${FIXTURE}/person/1`);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Add a tag')).toBeVisible();
    await page.getByLabel('Add a tag').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}edit-sheet-${width}.png` });
    await ctx.close();
  });
}
