import { expect, test, type Page } from '@playwright/test';
import { readTree } from './engineeringSupport';
import { setup } from './support';
import { createFakeDrive } from '../tests/support/fakeDrive';

// Cloud source, no local folder connected. The library is an in-memory fake behind the Graph route; the SharePoint download host
// is never needed because the fake answers /content directly. Invented data only. The fixture graph is generated here with the
// counts of the real first bundle (96 items, 124 links, 19 gaps) so no bundle file is committed.
const TYPES = ['user_need', 'design_input', 'design_output', 'verification'] as const;
function generatedGraph() {
  const nodes = Array.from({ length: 96 }, (_, i) => ({ id: `GEN-${String(i + 1).padStart(3, '0')}`, type: TYPES[i % 4]!, title: `Generated item ${i + 1}`, file: `trace/gen-${i + 1}.md` }));
  const edges = Array.from({ length: 124 }, (_, i) => ({ from: nodes[(i * 7) % 96]!.id, to: nodes[(i * 7 + 1 + (i % 5)) % 96]!.id, type: 'traces_to' as const }));
  const gaps = nodes.slice(0, 19).map((n) => ({ id: n.id, reason: 'no_verification' as const }));
  return { schema: 'graph/0.2', generated: '2026-11-30T02:49:07+00:00', nodes, edges, gaps };
}

async function library(page: Page) {
  const s = await setup(page);
  const drive = createFakeDrive();
  for (const f of readTree()) drive.put(`bundles/slice-test/${f.path}`, f.path.endsWith('.glb') ? Uint8Array.from(Buffer.from(f.b64, 'base64')).buffer : Buffer.from(f.b64, 'base64').toString('utf8'));
  drive.put('bundles/slice-test/graph.json', JSON.stringify(generatedGraph()));
  drive.put('bundles/zz-second/manifest.json', Buffer.from(readTree().find((f) => f.path === 'manifest.json')!.b64, 'base64').toString('utf8'));
  const hosts = new Set<string>();
  await page.route('https://graph.microsoft.com/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (!/\/drives(\/|$)/.test(path)) return route.fallback();
    const res = await drive.fetchFn(req.url(), { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
  });
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  return { ...s, drive, hosts };
}

test.describe('engineering workspace, cloud source', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('opens the first bundle with no local folder: 96 items, 124 links, 19 gaps, and the review view', async ({ page }) => {
    const { hosts } = await library(page);
    await page.goto('./#/engineering/review');
    await expect(page.getByText('Dummy L-bracket (invented data)')).toBeVisible();
    await expect(page.getByTestId('eng-source')).toHaveText('Source: Company library');
    await expect(page.getByLabel('Bundle')).toHaveValue('slice-test');
    await expect(page.getByLabel('Bundle').locator('option')).toHaveText(['slice-test', 'zz-second']);
    await expect(page.getByRole('button', { name: /^R-0001 / })).toBeVisible();
    await expect(page.locator('canvas')).toBeVisible();
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trace graph' }).click();
    await expect(page.getByRole('img', { name: /Trace graph with 96 items, 124 links and 19 gaps/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Gaps (19)' })).toBeVisible();
    expect([...hosts].filter((h) => !h.startsWith('localhost')).sort()).toEqual(['graph.microsoft.com']);
  });

  test('Compare reads a second bundle from the library and counts what differs', async ({ page }) => {
    await library(page);
    await page.goto('./#/engineering/compare');
    await expect(page.getByLabel('Bundle')).toHaveValue('slice-test');
    await page.getByLabel(/Compare .* with an earlier bundle/).selectOption('zz-second');
    await expect(page.getByText('to re-check', { exact: true })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Compare view' })).toBeVisible();
    await page.getByRole('button', { name: 'Gaps', exact: true }).click();
    await expect(page.getByText('(new)').first()).toBeVisible(); // slice-test has 19 gaps; the earlier bundle has none
  });

  test('a bundle with several GLB files offers a picker, and a STEP-only bundle explains what is needed', async ({ page }) => {
    const { drive } = await library(page);
    const manifest = JSON.parse(Buffer.from(readTree().find((f) => f.path === 'manifest.json')!.b64, 'base64').toString('utf8'));
    const glb = readTree().find((f) => f.path === 'models/bracket.glb')!;
    const entry = manifest.files.find((f: { path: string }) => f.path === 'models/bracket.glb');
    drive.put('bundles/zz-two/manifest.json', JSON.stringify({ ...manifest, bundle_id: 'zz-two', files: [entry, { ...entry, path: 'models/bracket-b.glb' }] }));
    drive.put('bundles/zz-two/models/bracket.glb', Uint8Array.from(Buffer.from(glb.b64, 'base64')).buffer);
    drive.put('bundles/zz-two/models/bracket-b.glb', Uint8Array.from(Buffer.from(glb.b64, 'base64')).buffer);
    drive.put('bundles/zz-step/manifest.json', JSON.stringify({ ...manifest, bundle_id: 'zz-step', files: [{ ...entry, path: 'models/assembly.step', kind: 'doc', tool: 'cad' }] }));
    await page.goto('./#/engineering/review');
    await expect(page.getByLabel('Bundle')).toHaveValue('slice-test');
    await expect(page.getByLabel('Model file')).toHaveCount(0); // one model: no picker
    await page.getByLabel('Bundle').selectOption('zz-two');
    const pick = page.getByLabel('Model file');
    await expect(pick).toHaveValue('models/bracket.glb');
    await expect(page.locator('canvas')).toBeVisible();
    await pick.selectOption('models/bracket-b.glb');
    await expect(page.getByRole('heading', { name: /Model/ })).toContainText('models/bracket-b.glb');
    await expect(page.locator('canvas')).toBeVisible();
    await page.getByLabel('Bundle').selectOption('zz-step');
    await expect(page.getByText('STEP preview not available; GLB needed.')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
  });

  test('a models-only bundle opens without a warning, and a listed file that is missing is explained', async ({ page }) => {
    const { drive } = await library(page);
    const manifest = JSON.parse(Buffer.from(readTree().find((f) => f.path === 'manifest.json')!.b64, 'base64').toString('utf8'));
    const glb = readTree().find((f) => f.path === 'models/bracket.glb')!;
    const entry = manifest.files.find((f: { path: string }) => f.path === 'models/bracket.glb');
    drive.put('bundles/zz-models/manifest.json', JSON.stringify({ ...manifest, bundle_id: 'zz-models', files: [entry] }));
    drive.put('bundles/zz-models/models/bracket.glb', Uint8Array.from(Buffer.from(glb.b64, 'base64')).buffer);
    drive.put('bundles/zz-gone/manifest.json', JSON.stringify({ ...manifest, bundle_id: 'zz-gone', files: [entry] }));
    await page.goto('./#/engineering/review');
    await page.getByLabel('Bundle').selectOption('zz-models');
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.getByText(/could not be used/)).toHaveCount(0);
    await page.getByLabel('Bundle').selectOption('zz-gone');
    await expect(page.getByRole('alert').filter({ hasText: 'is not in the bundle folder' })).toBeVisible();
  });

  test('a change made outside the tab shows the banner, and Load changes reads it', async ({ page }) => {
    const { drive } = await library(page);
    await page.goto('./#/engineering/review');
    await expect(page.getByRole('button', { name: /^R-0001 / })).toBeVisible();
    await expect(page.getByText(/Updated outside this tab/)).toHaveCount(0);
    const text = JSON.parse(Buffer.from(readTree().find((f) => f.path === 'review/R-0001.json')!.b64, 'base64').toString('utf8'));
    drive.put('bundles/slice-test/review/R-0003.json', JSON.stringify({ ...text, id: 'R-0003', title: 'Added by another writer', rev: 1 }));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText(/Updated outside this tab, probably by Claude: review\/R-0003.json/)).toBeVisible();
    await page.getByRole('button', { name: 'Load changes' }).click();
    await expect(page.getByRole('button', { name: /^R-0003 / })).toBeVisible();
    await expect(page.getByText(/Updated outside this tab/)).toHaveCount(0);
  });

  test('a stale write is refused with a Reload action and nothing is overwritten', async ({ page }) => {
    const { drive } = await library(page);
    await page.goto('./#/engineering/review');
    await expect(page.getByRole('button', { name: /^R-0002 / })).toBeVisible();
    const key = 'bundles/slice-test/review/R-0002.json';
    const other = { ...JSON.parse(drive.files.get(key)!.text!), rev: 9, title: 'Changed elsewhere' };
    drive.put(key, JSON.stringify(other));
    await page.getByRole('checkbox', { name: /R-0002/ }).click();
    await expect(page.getByText('This item changed. Reload to see the update.')).toBeVisible();
    expect(JSON.parse(drive.files.get(key)!.text!).title).toBe('Changed elsewhere');
    await page.getByRole('button', { name: 'Reload' }).last().click();
    await expect(page.getByRole('button', { name: /Changed elsewhere/ })).toBeVisible();
  });

  test('the local folder is an optional mode behind Settings', async ({ page }) => {
    await library(page);
    await page.goto('./#/engineering/review');
    await expect(page.getByRole('button', { name: /^R-0001 / })).toBeVisible();
    await page.locator('summary', { hasText: 'Settings' }).click();
    await page.getByRole('button', { name: 'Use a local folder' }).click();
    await expect(page.getByRole('button', { name: 'Open bundle folder' })).toBeVisible();
    await page.getByRole('button', { name: 'Use the company library' }).click();
    await expect(page.getByTestId('eng-source')).toHaveText('Source: Company library');
    await expect(page.getByRole('button', { name: /^R-0001 / })).toBeVisible();
  });
});
