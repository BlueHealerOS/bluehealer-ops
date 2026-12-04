// Generates the person-card (D34) PR 2 evidence from fixture mode only. Invented data throughout.
// Run: CRM_EVIDENCE=1 npx playwright test e2e/crmEvidencePeople.spec.ts --trace off
// Skipped otherwise, so CI never rewrites the files.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { setup } from './support';

const OUT = new URL('../docs/crm/evidence/people-2/', import.meta.url).pathname;
const FIXTURE = './?fixture=crm#/crm';
test.skip(!process.env.CRM_EVIDENCE, 'evidence is generated on request');
test.describe.configure({ mode: 'serial' });
mkdirSync(OUT, { recursive: true });

for (const width of [1440, 390]) {
  test(`screenshots at ${width}px`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    await setup(page, { seed: false });
    await page.goto(`${FIXTURE}/people`);
    await page.getByRole('button', { name: 'Add person' }).click();
    const dlg = page.getByRole('dialog', { name: 'Add person' });
    await dlg.locator('summary', { hasText: 'More' }).click();
    await page.screenshot({ path: `${OUT}add-person-${width}.png` });
    await page.keyboard.press('Escape');
    await page.goto(`${FIXTURE}/person/1`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.screenshot({ path: `${OUT}profile-${width}.png`, fullPage: true });
    await page.goto(`${FIXTURE}/people`);
    await page.screenshot({ path: `${OUT}people-list-${width}.png` });
    await page.goto(`${FIXTURE}/org/5`);
    await expect(page.getByRole('list', { name: 'Child organizations' })).toBeVisible();
    await page.screenshot({ path: `${OUT}organization-${width}.png`, fullPage: true });
    await page.goto(`${FIXTURE}/org/6`);
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.screenshot({ path: `${OUT}delete-organization-${width}.png` });
    await ctx.close();
  });
}

async function record(browser: Browser, file: string, run: (page: Page) => Promise<void>) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, recordVideo: { dir: OUT, size: { width: 390, height: 844 } } });
  const page = await ctx.newPage();
  await setup(page, { seed: false });
  await run(page);
  const video = page.video()!;
  await ctx.close();
  renameSync(await video.path(), `${OUT}${file}.webm`);
}

test('recording: Add person with only the four required fields', async ({ browser }) => {
  await record(browser, 'add-person-390', async (page) => {
    await page.goto(`${FIXTURE}/people`);
    await page.getByRole('button', { name: 'Add person' }).click();
    const dlg = page.getByRole('dialog', { name: 'Add person' });
    await dlg.getByLabel('First name', { exact: true }).fill('Pat');
    await dlg.getByLabel('Last name', { exact: true }).fill('New Person');
    await dlg.getByLabel('Relationship type').selectOption('advisor');
    await dlg.getByRole('button', { name: 'Add person' }).click();
    await expect(page.getByRole('heading', { name: 'Pat New Person', level: 1 })).toBeVisible();
    await page.waitForTimeout(800);
  });
});

test('network and storage panels in fixture mode', async ({ page }) => {
  const { env } = await setup(page, { seed: false });
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.goto(`${FIXTURE}/people`);
  await page.getByRole('button', { name: 'Add person' }).click();
  const dlg = page.getByRole('dialog', { name: 'Add person' });
  await dlg.getByLabel('First name', { exact: true }).fill('Pat');
  await dlg.getByLabel('Last name', { exact: true }).fill('New Person');
  await dlg.getByLabel('Relationship type').selectOption('advisor');
  await dlg.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByRole('heading', { name: 'Pat New Person', level: 1 })).toBeVisible();
  const crmIds = env.fake.state.lists.filter((l) => l.displayName.startsWith('CRM ')).map((l) => `/lists/${l.id}`);
  const origins: Record<string, number> = {};
  for (const u of urls) { const o = new URL(u).origin; origins[o] = (origins[o] ?? 0) + 1; }
  const store = await page.evaluate(async () => ({ localStorageKeys: Object.keys(localStorage), sessionStorageKeys: Object.keys(sessionStorage), indexedDbDatabases: (await indexedDB.databases()).map((d) => d.name) }));
  // The task board keeps its own first-paint cache. Show that it holds task collections only and nothing from the CRM lists.
  const cache = await page.evaluate(() => new Promise<{ collections: string[]; mentionsPerson: boolean }>((resolve) => {
    const open = indexedDB.open('ops-cache-v1', 1);
    open.onsuccess = () => {
      const all = open.result.transaction('snapshots').objectStore('snapshots').getAll();
      all.onsuccess = () => {
        const snaps = all.result as { collections: Record<string, unknown[]> }[];
        const names = [...new Set(snaps.flatMap((x) => Object.keys(x.collections)))];
        resolve({ collections: names, mentionsPerson: JSON.stringify(snaps).includes('Pat New Person') });
      };
    };
  }));
  expect(cache.mentionsPerson).toBe(false);
  expect(cache.collections.filter((c) => /crm|people|organi|interaction/i.test(c))).toEqual([]);
  writeFileSync(`${OUT}network.json`, JSON.stringify({
    note: 'Fixture mode, one Add person. Requests by origin; no request touched a CRM list.',
    requestsByOrigin: origins,
    requestsToCrmLists: urls.filter((u) => crmIds.some((id) => u.includes(id))).length,
    otherOrigins: Object.keys(origins).filter((o) => !['http://localhost:4173', 'https://graph.microsoft.com'].includes(o)),
  }, null, 2) + '\n');
  writeFileSync(`${OUT}storage.json`, JSON.stringify({ note: 'Fixture mode after one Add person. Key names only. ops-cache-v1 is the existing task board cache.', ...store, taskBoardCacheCollections: cache.collections, newPersonInCache: cache.mentionsPerson }, null, 2) + '\n');
  expect(store.indexedDbDatabases.filter((d) => d !== 'ops-cache-v1')).toEqual([]);
});
