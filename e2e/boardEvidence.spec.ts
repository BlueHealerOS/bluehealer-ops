// On-demand evidence for the phase A2 pull request: EVIDENCE=1 npx playwright test e2e/boardEvidence.spec.ts
// Invented data only. Skipped in normal runs, like the other evidence generators.
import { test, type Page } from '@playwright/test';
import { setup, setupBoard } from './support';

test.skip(!process.env.EVIDENCE, 'on-demand evidence generator');
test.use({ deviceScaleFactor: 2 });

const dir = 'docs/screenshots/v2-a2';
const shot = (page: Page, name: string) => page.screenshot({ path: `${dir}/${name}.png`, animations: 'disabled' });

for (const [label, width, height] of [['1440', 1440, 900], ['390', 390, 844]] as const) {
  test(`before: the earlier board at ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await setup(page);
    await page.goto('./#/tasks/board');
    await page.getByText('The new board needs a one-time update').waitFor();
    await shot(page, `before/board-${label}`);
  });
  test(`after: the new board at ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await setupBoard(page);
    await page.goto('./#/tasks/board');
    await page.getByRole('heading', { name: 'Backlog', level: 2 }).waitFor();
    await shot(page, `after/board-${label}`);
  });
}

test('after: quick add with chips, and the card drawer, at 1440', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setupBoard(page);
  await page.goto('./#/tasks/board');
  await page.getByRole('region', { name: 'Backlog', exact: true }).getByRole('button', { name: /Add a card/ }).click();
  await page.getByLabel('Add a card to Backlog').fill('Reply to Avery @jay #fundraising fri');
  await page.getByRole('list', { name: 'Understood from the line' }).waitFor();
  await shot(page, 'after/quick-add-1440');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Draft fictional protocol', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await shot(page, 'after/drawer-1440');
});
