// Generates the person-card (D34) PR 3 evidence from fixture mode only. Invented data throughout.
// Run: CRM_EVIDENCE=1 npx playwright test e2e/crmEvidencePeople3.spec.ts --trace off
// Skipped otherwise, so CI never rewrites the files.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { setup } from './support';

const OUT = new URL('../docs/crm/evidence/people-3/', import.meta.url).pathname;
const FIXTURE = './?fixture=crm#/crm';
test.skip(!process.env.CRM_EVIDENCE, 'evidence is generated on request');
test.describe.configure({ mode: 'serial' });
mkdirSync(OUT, { recursive: true });

for (const width of [1440, 390]) {
  test(`screenshots at ${width}px`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    await setup(page, { seed: false });
    await page.goto(`${FIXTURE}/attention`);
    await expect(page.getByRole('heading', { name: 'Profile gaps (7)' })).toBeVisible();
    await page.screenshot({ path: `${OUT}needs-attention-${width}.png`, fullPage: true });
    await page.goto(`${FIXTURE}/export`);
    await page.getByLabel(/Include personal fields/).check();
    await page.screenshot({ path: `${OUT}export-${width}.png` });
    await page.goto(`${FIXTURE}/person/4`);
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('list', { name: 'What will be deleted' })).toContainText('mutual connections');
    await page.screenshot({ path: `${OUT}delete-person-${width}.png` });
    await ctx.close();
  });
}

test('network and storage panels in fixture mode', async ({ page }) => {
  const { env } = await setup(page, { seed: false });
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.goto(`${FIXTURE}/attention`);
  await page.goto(`${FIXTURE}/export`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download people' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^crm-people-/);
  const crmIds = env.fake.state.lists.filter((l) => l.displayName.startsWith('CRM ')).map((l) => `/lists/${l.id}`);
  const origins: Record<string, number> = {};
  for (const u of urls) { const o = new URL(u).origin; origins[o] = (origins[o] ?? 0) + 1; }
  const store = await page.evaluate(async () => ({ localStorageKeys: Object.keys(localStorage), sessionStorageKeys: Object.keys(sessionStorage), indexedDbDatabases: (await indexedDB.databases()).map((d) => d.name) }));
  writeFileSync(`${OUT}network.json`, JSON.stringify({
    note: 'Fixture mode: Needs attention, Export, one people CSV download. No request touched a CRM list.',
    requestsByOrigin: origins,
    requestsToCrmLists: urls.filter((u) => crmIds.some((id) => u.includes(id))).length,
    otherOrigins: Object.keys(origins).filter((o) => !['http://localhost:4173', 'https://graph.microsoft.com'].includes(o)),
  }, null, 2) + '\n');
  writeFileSync(`${OUT}storage.json`, JSON.stringify({ note: 'Fixture mode after the same steps. Key names only. ops-cache-v1, if present, is the existing task board cache.', ...store }, null, 2) + '\n');
  expect(store.indexedDbDatabases.filter((d) => d !== 'ops-cache-v1')).toEqual([]);
});
