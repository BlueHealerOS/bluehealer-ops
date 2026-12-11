import { expect, test } from '@playwright/test';
import { setup } from './support';

const FOCUS_RGB = 'rgb(47, 128, 201)'; // #2F80C9

test.describe('desktop shell', () => {
  for (const width of [1280, 1440]) {
    test(`header is a single row at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await setup(page);
      await page.goto('./#/tasks/today');
      const header = page.getByRole('banner');
      await expect(header).toBeVisible();
      expect((await header.boundingBox())!.height).toBeLessThan(72);
      const tops = await header.locator('input, button').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent).map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(16);
    });
  }

  test('Tasks has floating view tabs and side rails instead of a sidebar', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/tasks/today');
    const layouts = page.getByRole('navigation', { name: 'Task layouts' });
    for (const name of ['Board', 'Status', 'Workstreams', 'List', 'Milestones', 'Calendar']) await expect(layouts.getByRole('link', { name })).toBeVisible();
    await expect(layouts.getByRole('link', { name: 'Board', exact: true })).toHaveCount(1);
    const box = (await layouts.boundingBox())!;
    expect(box.y).toBeGreaterThan(900 - 120); // floats at the bottom
    expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(120); // and near the centre
    await expect(page.getByRole('button', { name: 'Views' })).toHaveCount(0); // saved views are not a second menu
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0); // no sidebar in Tasks
    // side rails are open by default, collapse to a slim strip and remember their state
    await expect(page.getByRole('complementary', { name: 'Intake triage', exact: true })).toBeVisible();
    await expect(page.getByRole('complementary', { name: "Today's plan", exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Collapse Intake triage' }).click();
    await expect(page.getByRole('complementary', { name: 'Intake triage', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Expand Intake triage/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('complementary', { name: 'Intake triage', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /^Expand Intake triage/ }).click();
    await expect(page.getByRole('complementary', { name: 'Intake triage', exact: true })).toBeVisible();
  });

  test('the logo carries the workspace name and is the menu; Milestones keeps the bottom tabs', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/tasks/milestones');
    const menu = page.getByRole('banner').getByRole('button', { name: /workspaces/i });
    await expect(menu.getByRole('img', { name: 'BlueHealer' })).toBeVisible();
    await expect(menu).toContainText('Task Manager');
    await expect(page.getByRole('banner')).not.toContainText('ORTHOVASCULAR'); // the tagline is not in the logo
    await expect(page.getByRole('navigation', { name: 'Task layouts' }).getByRole('link', { name: 'Milestones' })).toHaveAttribute('aria-current', 'page');
    await page.goto('./#/tasks/triage');
    await expect(page.getByRole('navigation', { name: 'Task layouts' })).toBeVisible();
  });

  test('top bar has one workspace menu; the sidebar follows the workspace; no Quick add button', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/tasks/today');
    await expect(page.getByRole('button', { name: 'Quick add' })).toHaveCount(0);
    const menu = page.getByRole('banner').getByRole('button', { name: /workspaces/i });
    await expect(menu).toContainText('Task Manager');
    await menu.click();
    for (const name of ['Home', 'Tasks', 'Engineering', 'CRM', 'Milestones', 'Triage', 'Meetings', 'Settings']) await expect(page.getByRole('menuitem', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(menu).toBeFocused();
    await menu.click();
    await page.getByRole('menuitem', { name: 'CRM' }).click();
    await expect(page).toHaveURL(/#\/crm\/today$/);
    const nav = page.getByRole('navigation', { name: 'Main' });
    for (const name of ['Today', 'People', 'Organizations', 'Needs attention']) await expect(nav.getByRole('link', { name })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Milestones' })).toHaveCount(0);
    await menu.click();
    await page.getByRole('menuitem', { name: 'Engineering' }).click();
    await expect(page).toHaveURL(/#\/engineering\/home$/);
    for (const name of ['Home', 'Trace', 'Parts', 'Risk', 'Compare', 'Review', 'Trace graph']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  });

  test('Home shows the summary tiles and is reached from the workspace menu', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/tasks/board');
    await page.getByRole('banner').getByRole('button', { name: /workspaces/i }).click();
    await page.getByRole('menuitem', { name: 'Home', exact: true }).click();
    await expect(page).toHaveURL(/#\/home$/);
    await expect(page.getByRole('heading', { name: 'Hello, Santiago' })).toBeVisible();
    for (const name of ["Today's plan", 'Overdue tasks', 'Intake to triage', 'Milestones at risk']) await expect(page.getByRole('link', { name: new RegExp(name) }).first()).toBeVisible();
    await expect(page.getByRole('banner')).toContainText('Home');
    await expect(page.getByRole('button', { name: /^Quick notes/ })).toBeVisible(); // on every screen, not only Tasks
    await page.goto('./#/crm/today');
    await expect(page.getByRole('button', { name: /^Quick notes/ })).toBeVisible();
  });

  test('every earlier route redirects to its place in the workspaces', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    for (const [from, to] of [['#/triage', '#/tasks/triage'], ['#/milestones', '#/tasks/milestones'], ['#/meetings', '#/tasks/meetings'], ['#/crm', '#/crm/today'], ['#/crm/investors', '#/crm/people?relationship=investor'], ['#/crm/overdue', '#/crm/today'], ['#/crm/due', '#/crm/today'], ['#/tasks', '#/tasks/board'], ['', '#/tasks/board'], ['#/triage?x=1', '#/tasks/triage?x=1']] as const) {
      await page.goto(`./${from}`);
      await expect(page).toHaveURL(new RegExp(to.replace(/[?#/]/g, '\\$&') + '$'));
    }
    for (const same of ['#/tasks/proposed', '#/crm/organizations', '#/settings', '#/admin', '#/engineering/graph']) {
      await page.goto(`./${same}`);
      await expect(page).toHaveURL(new RegExp(same.replace(/[?#/]/g, '\\$&') + '$'));
    }
  });

  test('Tasks opens on Today on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await setup(page);
    for (const from of ['', '#/tasks']) {
      await page.goto(`./${from}`);
      await expect(page).toHaveURL(/#\/tasks\/today$/);
    }
  });

  test('layout control and renamed routes still work', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/tasks/proposed');
    await expect(page.getByRole('heading', { name: 'Suggested', level: 1 })).toBeVisible();
    await expect(page.getByText('Machine proposed task')).toBeVisible();
    await expect(page.getByText('Suggested').first()).toBeVisible();
    await page.getByRole('navigation', { name: 'Task layouts' }).getByRole('link', { name: 'Board' }).click();
    await expect(page).toHaveURL(/#\/tasks\/board$/);
    await page.goto('./#/tasks/hygiene');
    await expect(page.getByRole('heading', { name: 'Needs attention', level: 1 })).toBeVisible();
    for (const path of ['#/tasks/today', '#/tasks/proposed', '#/tasks/hygiene', '#/settings', '#/admin', '#/milestones', '#/crm/people', '#/triage', '#/meetings']) {
      await page.goto(`./${path}`);
      const text = await page.locator('body').innerText();
      expect(text, path).not.toMatch(/Hygiene|Proposed/);
    }
  });

  test('avatar menu holds sign out and closes with Escape', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/tasks/today');
    const trigger = page.getByRole('button', { name: /Account menu/ });
    await trigger.click();
    await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('admin lives under settings', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/settings');
    await page.getByRole('link', { name: 'Open lists and imports' }).click();
    await expect(page.getByRole('heading', { name: 'Lists and imports' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to settings' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  });

  test('keyboard reaches every bar item with a visible #2F80C9 focus ring', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/tasks/today');
    const links = page.locator('nav[aria-label="Task layouts"] a');
    await expect(links.first()).toBeVisible();
    const total = await links.count();
    expect(total).toBeGreaterThanOrEqual(6);
    const seen = new Set<string>();
    for (let i = 0; i < total; i++) {
      await links.nth(i).focus();
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const cs = getComputedStyle(el);
        return { text: el.textContent?.trim() ?? '', color: cs.outlineColor, width: cs.outlineWidth, style: cs.outlineStyle };
      });
      expect(info.color).toBe(FOCUS_RGB);
      expect(info.width).toBe('3px');
      expect(info.style).not.toBe('none');
      seen.add(info.text);
    }
    expect(seen.size).toBe(total);
  });

  test('fonts load from this origin and are used', async ({ page }) => {
    const fontUrls: string[] = [];
    page.on('response', (r) => { if (/\.woff2(\?|$)/.test(r.url())) fontUrls.push(r.url()); });
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page);
    await page.goto('./#/tasks/today');
    await expect(page.locator('h1').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(fontUrls.length).toBeGreaterThan(0);
    for (const u of fontUrls) expect(new URL(u).origin).toBe('http://localhost:4173');
    expect(await page.evaluate(() => document.fonts.check('400 15px "BH Sans"'))).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('h1')!).fontFamily)).toContain('BH Display');
  });
});

test.describe('mobile shell', () => {
  test.use({ viewport: { width: 390, height: 780 } });
  test('header is brand and search; tab bar has icons and an active state', async ({ page }) => {
    await setup(page);
    await page.goto('./#/tasks/today');
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
    const tabs = page.getByRole('navigation', { name: 'Mobile' });
    await expect(tabs.getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page');
    for (const name of ['Engineering', 'CRM']) await expect(tabs.getByRole('link', { name })).toBeVisible();
    await expect(tabs.getByRole('button', { name: 'More' })).toBeVisible();
    expect(await tabs.locator('svg').count()).toBe(5);
    await expect(page.getByRole('button', { name: 'Quick add' })).toBeHidden();
    await expect(page.getByRole('searchbox').or(page.getByLabel('Search tasks'))).toBeVisible();
    const padding = await tabs.evaluate((el) => getComputedStyle(el).paddingBottom);
    expect(padding).toBeDefined();
  });
});
