// The v2 board (docs/PLAN-v2.md phase A2): columns, moves by mouse, keyboard and menu, quick add, Done with undo, conflicts, failed saves.
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { setupBoard } from './support';

type Board = Awaited<ReturnType<typeof setupBoard>>;
const title = (name: string) => (name === 'Done' ? 'Done this week' : name); // the Done column is titled Done this week
const column = (page: Page, name: string) => page.getByRole('region', { name: title(name), exact: true });
const cards = (page: Page, name: string) => page.getByRole('list', { name: `${title(name)} cards`, exact: true });
const item = (b: Board, id: number) => b.env.fake.state.lists.find((l) => l.displayName === 'Tasks')!.items.find((i) => i.id === id)!;
const say = (page: Page) => page.locator('[id^="DndLiveRegion"]'); // the drag and drop live region

async function open(page: Page) {
  const b = await setupBoard(page);
  await page.goto('./#/tasks/board');
  await expect(page.getByRole('heading', { name: 'Backlog', level: 2 })).toBeVisible();
  return b;
}

test.describe('the board', () => {
  test('shows five columns with cards in key order, Done for the last 7 days, and nothing proposed', async ({ page }) => {
    await open(page);
    await expect(cards(page, 'Backlog').getByRole('article').first()).toContainText('Send fictional follow-up');
    await expect(cards(page, 'Backlog').getByRole('article')).toHaveCount(5);
    await expect(cards(page, 'This week').getByRole('article')).toHaveCount(4); // two to-do (one for Jay), one In progress and one Waiting: status is a label, not a column
    await expect(cards(page, 'Next week').getByRole('article')).toHaveCount(0);
    await expect(cards(page, 'Sometime').getByRole('article')).toHaveCount(0);
    await expect(cards(page, 'Done').getByRole('article')).toHaveCount(1); // the one from 40 days ago is in the archive
    await expect(page.getByText('Machine proposed task')).toHaveCount(0); // Proposed is not a column
    await expect(page.getByText('Old finished fictional item')).toHaveCount(0);
  });

  test('a card shows its workstream, due date, checklist progress, waiting badge, decision badge and lock', async ({ page }) => {
    await open(page);
    const follow = cards(page, 'Backlog').getByRole('article', { name: 'Send fictional follow-up' });
    await expect(follow).toContainText('Fundraising');
    await expect(follow).toContainText(/Due /);
    await expect(cards(page, 'This week').getByRole('article', { name: 'Draft fictional protocol' })).toContainText('1/2');
    await expect(cards(page, 'This week').getByRole('article', { name: 'Draft fictional protocol' })).toContainText('In progress');
    await expect(cards(page, 'This week').getByRole('article', { name: 'Waiting on fictional vendor' })).toContainText('Waiting on Example Vendor');
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Choose fictional supplier' })).toContainText('Decision');
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Restricted fictional item' }).getByLabel('Restricted', { exact: true })).toBeVisible();
  });

  test('sort and filter: by status and owner, kept in the URL, cleared with one button', async ({ page }) => {
    await open(page);
    await page.getByLabel('Filter by status').selectOption('Waiting');
    await expect(page).toHaveURL(/status=Waiting/);
    await expect(cards(page, 'This week').getByRole('article')).toHaveCount(1);
    await expect(cards(page, 'Backlog').getByRole('article')).toHaveCount(0);
    await page.getByRole('group', { name: 'Sort and filter' }).getByRole('button', { name: 'Clear' }).click();
    await expect(page).not.toHaveURL(/status=/);
    await expect(page.getByLabel('Filter by status')).toHaveValue(''); // the page has caught up before the next change
    await page.getByLabel('Filter by owner').selectOption('Jay');
    await expect(cards(page, 'This week').getByRole('article')).toHaveCount(1);
    await page.getByLabel('Sort cards by').selectOption('title');
    await expect(page).toHaveURL(/sort=title/);
  });

  test('Move to menu moves a card, and its place survives a reload', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Move "Send fictional follow-up" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to Next week' }).click();
    await expect(cards(page, 'Next week').getByRole('article', { name: 'Send fictional follow-up' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.followUp).fields.Horizon).toBe('Next week');
    expect(item(b, b.ids.followUp).fields.Status).toBe('Backlog'); // the status label is untouched
    expect(item(b, b.ids.followUp).fields.SortKey).toBeGreaterThan(0);
    await page.reload();
    await expect(cards(page, 'Next week').getByRole('article').nth(0)).toContainText('Send fictional follow-up');
  });

  test('keyboard alone: space picks up a card by its handle, arrows move it, space drops it', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Reorder Send fictional follow-up' }).focus();
    await page.keyboard.press('Space');
    await expect(say(page)).toContainText('Picked up Send fictional follow-up');
    await page.waitForTimeout(100); // the keyboard sensor listens from the next tick
    await page.keyboard.press('ArrowRight');
    await expect(say(page)).toContainText('Send fictional follow-up is over This week');
    await page.keyboard.press('Space');
    await expect(say(page)).toContainText('Dropped Send fictional follow-up in This week');
    await expect(cards(page, 'This week').getByRole('article', { name: 'Send fictional follow-up' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.followUp).fields.Status).toBe('This week');
  });

  test('keyboard: Escape cancels a move and nothing changes or is written', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Reorder Send fictional follow-up' }).focus();
    await page.keyboard.press('Space');
    await expect(say(page)).toContainText('Picked up');
    await page.waitForTimeout(100);
    await page.keyboard.press('ArrowRight');
    await expect(say(page)).toContainText('is over This week');
    await page.keyboard.press('Escape');
    await expect(say(page)).toContainText('Moving Send fictional follow-up was cancelled');
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Send fictional follow-up' })).toBeVisible();
    expect(item(b, b.ids.followUp).fields.Status).toBe('Backlog');
  });

  test('mouse: dragging a card by its handle to another column writes one item', async ({ page }) => {
    const b = await open(page);
    const handle = (await page.getByRole('button', { name: 'Reorder Book fictional vendor call' }).boundingBox())!;
    const target = (await cards(page, 'Next week').boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + 12, handle.y + 12, { steps: 3 });
    await page.mouse.move(target.x + target.width / 2, target.y + target.height + 5, { steps: 15 });
    await page.mouse.up();
    await expect(cards(page, 'Next week').getByRole('article', { name: 'Book fictional vendor call' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.vendor).fields.Horizon).toBe('Next week');
    const patches = b.env.fake.state.requests.filter((r) => r.method === 'PATCH' && r.path.endsWith('/fields'));
    expect(patches).toHaveLength(1); // a drag writes one item
    expect(patches[0]!.ifMatch).toBeTruthy(); // with the ETag
  });

  test('setting a card to Waiting without saying who asks for it first, and does not change it', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Send fictional follow-up', exact: true }).click();
    await page.getByLabel('Status', { exact: true }).selectOption('Waiting');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Please say who or what this task is waiting on.').first()).toBeVisible();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(item(b, b.ids.followUp).fields.Status).toBe('Backlog');
  });
});

test.describe('board by status and by workstream', () => {
  test('Status view: columns are the status labels, and Move to changes only the status', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const b = await setupBoard(page);
    await page.goto('./#/tasks/status');
    await expect(page.getByRole('heading', { name: 'In progress', level: 2 })).toBeVisible();
    await expect(cards(page, 'In progress').getByRole('article', { name: 'Draft fictional protocol' })).toBeVisible();
    await expect(cards(page, 'Waiting').getByRole('article', { name: 'Waiting on fictional vendor' })).toBeVisible();
    await page.getByRole('button', { name: 'Move "Book fictional vendor call" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to In progress' }).click();
    await expect(cards(page, 'In progress').getByRole('article', { name: 'Book fictional vendor call' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.vendor).fields.Status).toBe('In progress');
    expect(item(b, b.ids.vendor).fields.Horizon).toBeUndefined(); // the column is untouched
    await page.getByRole('button', { name: 'Move "Send fictional follow-up" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to Waiting' }).click();
    await expect(page.getByText('Please say who or what this task is waiting on.').first()).toBeVisible(); // the Waiting rule still holds
    expect(item(b, b.ids.followUp).fields.Status).toBe('Backlog');
  });

  test('Workstreams view: one column per workstream, and Move to sets the workstream', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const b = await setupBoard(page);
    await page.goto('./#/tasks/workstreams');
    await expect(page.getByRole('heading', { name: 'No workstream', level: 2 })).toBeVisible();
    await expect(cards(page, 'Fundraising').getByRole('article', { name: 'Send fictional follow-up' })).toBeVisible();
    await page.getByRole('button', { name: 'Move "Book fictional vendor call" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to Fundraising' }).click();
    await expect(cards(page, 'Fundraising').getByRole('article', { name: 'Book fictional vendor call' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.vendor).fields.WorkstreamId).toBeTruthy();
    await page.getByRole('button', { name: 'Move "Book fictional vendor call" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to No workstream' }).click();
    await expect(cards(page, 'No workstream').getByRole('article', { name: 'Book fictional vendor call' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.vendor).fields.WorkstreamId ?? null).toBeNull();
  });
});

test('a column collapses to a strip and expands again', async ({ page }) => {
  await open(page);
  await expect(cards(page, 'Backlog')).toBeVisible();
  await column(page, 'Backlog').getByRole('button', { name: 'Collapse Backlog' }).click();
  await expect(cards(page, 'Backlog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand Backlog' }).click();
  await expect(cards(page, 'Backlog')).toBeVisible();
});

test('every card shows its status as a label, and the board counts its cards', async ({ page }) => {
  await open(page);
  await expect(cards(page, 'Backlog').getByRole('article', { name: 'Send fictional follow-up' })).toContainText('Not started');
  await expect(cards(page, 'This week').getByRole('article', { name: 'Draft fictional protocol' })).toContainText('In progress');
  await expect(page.getByRole('group', { name: 'Sort and filter' })).toContainText(/\d+ cards/);
  await expect(page.locator('main')).not.toContainText('for you'); // no limit note on This week
});

test.describe('dragging from triage', () => {
  const seedIntake = (b: Board, title: string) => b.env.fake.seed('Intake', { Title: title, Raw: `${title} details`, RawSource: 'quick add', TriageState: 'New', ReceivedAt: new Date().toISOString(), Sensitivity: 'normal' });
  const made = (b: Board, title: string) => b.env.fake.state.lists.find((l) => l.displayName === 'Tasks')!.items.find((i) => i.fields.Title === title);

  test('a triage item dropped on a column becomes a card there, and the Intake row records it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const b = await open(page);
    seedIntake(b, 'Fictional idea from triage');
    await page.reload();
    const rail = page.getByRole('complementary', { name: 'Intake triage' });
    await expect(rail).toContainText('Fictional idea from triage');
    await rail.locator('li[draggable="true"]').first().dragTo(column(page, 'Next week'));
    await expect(cards(page, 'Next week').getByRole('article', { name: 'Fictional idea from triage' })).toBeVisible();
    await expect.poll(() => made(b, 'Fictional idea from triage')?.fields.Horizon).toBe('Next week');
    expect(made(b, 'Fictional idea from triage')!.fields).toMatchObject({ Status: 'Backlog', Source: 'intake' });
    expect(made(b, 'Fictional idea from triage')!.fields.LastTouched).toBeTruthy();
    const row = b.env.fake.state.lists.find((l) => l.displayName === 'Intake')!.items.find((i) => i.fields.Title === 'Fictional idea from triage')!;
    await expect.poll(() => row.fields.TriageState).toBe('Accepted');
    await expect(rail).not.toContainText('Fictional idea from triage');
  });

  test('a triage item dropped on Today\'s plan is pinned to today', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const b = await open(page);
    seedIntake(b, 'Fictional call to plan');
    await page.reload();
    await page.getByRole('complementary', { name: 'Intake triage' }).locator('li[draggable="true"]').first().dragTo(page.getByRole('complementary', { name: "Today's plan" }));
    await expect.poll(() => made(b, 'Fictional call to plan')?.fields.TodayDate).toBeTruthy();
    expect(made(b, 'Fictional call to plan')!.fields).toMatchObject({ Horizon: 'This week', Status: 'This week' });
  });
});

test.describe('quick notes', () => {
  test('a failure goes to Intake with a monitoring tag, shows a count, and Add fix to Backlog makes a card', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const b = await open(page);
    await page.getByRole('button', { name: /^Quick notes/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Quick notes' });
    await dlg.getByRole('radio', { name: 'Failure' }).click();
    await dlg.getByRole('textbox', { name: 'Quick note' }).fill('Weekly sync did not run');
    await dlg.getByRole('button', { name: 'Send to Intake' }).click();
    await expect(dlg.getByRole('status')).toContainText('marked for monitoring');
    const rows = b.env.fake.state.lists.find((l) => l.displayName === 'Intake')!.items;
    const row = rows.find((r) => r.fields.RequestType === 'Failure')!;
    expect(row.fields).toMatchObject({ Labels: 'monitoring', RawSource: 'app request', TriageState: 'New', Raw: 'Weekly sync did not run' });
    await expect(page.getByRole('button', { name: 'Quick notes, 1 failure to monitor' })).toBeVisible();
    const rail = page.getByRole('complementary', { name: 'Intake triage' });
    await expect(rail).toContainText('1 failure to monitor');
    await rail.getByRole('button', { name: /Add fix to Backlog/ }).click();
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Weekly sync did not run' })).toBeVisible();
    await expect.poll(() => row.fields.TriageState).toBe('Accepted');
    const made = b.env.fake.state.lists.find((l) => l.displayName === 'Tasks')!.items.find((i) => i.fields.Title === 'Weekly sync did not run')!;
    expect(made.fields).toMatchObject({ Status: 'Backlog', Horizon: 'Backlog', Source: 'intake' });
  });
});

test.describe('closing a card', () => {
  test('Mark done closes it with the founder recorded, and Undo brings it back', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Mark "Book fictional vendor call" done' }).click();
    await expect(cards(page, 'Done').getByRole('article', { name: 'Book fictional vendor call' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.vendor).fields.Status).toBe('Done');
    expect(item(b, b.ids.vendor).fields).toMatchObject({ ClosedBy: 'Santiago' });
    await expect(page.getByText('Closed "Book fictional vendor call".')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Book fictional vendor call' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.vendor).fields.Status).toBe('Backlog');
    expect(item(b, b.ids.vendor).fields.ClosedBy).toBeUndefined();
  });

  test('dragging into Done is a founder action too', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Move "Book fictional vendor call" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Mark done' }).click();
    await expect.poll(() => item(b, b.ids.vendor).fields.Status).toBe('Done');
    expect(item(b, b.ids.vendor).fields.ClosedBy).toBe('Santiago');
  });

  test('a recurring card makes its next instance in Backlog', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Mark "Weekly review" done' }).click();
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Weekly review' })).toBeVisible(); // the next instance
    await expect(cards(page, 'Done').getByRole('article', { name: 'Weekly review' })).toBeVisible();
    await expect.poll(() => b.env.fake.state.lists.find((l) => l.displayName === 'Tasks')!.items.filter((i) => i.fields.Title === 'Weekly review').map((r) => r.fields.Status).sort()).toEqual(['Backlog', 'Done']);
  });

  test('the Status list never offers Done', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Send fictional follow-up', exact: true }).click();
    expect(await page.getByLabel('Status', { exact: true }).locator('option').allInnerTexts()).not.toContain('Done');
  });
});

test.describe('quick add', () => {
  test('a line at the foot of a column creates a correct card with chips shown first', async ({ page }) => {
    const b = await open(page);
    await column(page, 'Backlog').getByRole('button', { name: /Add a card/ }).click();
    await page.getByLabel('Add a card to Backlog').fill('Reply to Avery @jay #fundraising fri');
    const chips = page.getByRole('list', { name: 'Understood from the line' });
    await expect(chips).toContainText('Owner: Jay');
    await expect(chips).toContainText('Workstream: Fundraising');
    await expect(chips).toContainText(/Due Fri/);
    await page.keyboard.press('Enter');
    const card = cards(page, 'Backlog').getByRole('article', { name: 'Reply to Avery' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Fundraising');
    const made = b.env.fake.state.lists.find((l) => l.displayName === 'Tasks')!.items.find((i) => i.fields.Title === 'Reply to Avery')!;
    expect(made.fields).toMatchObject({ Owner: 'Jay', Status: 'Backlog', Kind: 'Task', WorkstreamId: b.fundraising });
    expect(made.fields.SortKey).toBeGreaterThan(5120); // at the end of the column
    expect(String(made.fields.DueDate)).toMatch(/^\d{4}-\d{2}-\d{2}T12:00:00Z$/);
  });

  test('without a workstream a card is still saved, and appears under Needs attention', async ({ page }) => {
    await open(page);
    await column(page, 'Backlog').getByRole('button', { name: /Add a card/ }).click();
    await page.getByLabel('Add a card to Backlog').fill('Draft fictional protocol notes');
    await expect(page.getByText('No workstream yet')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Draft fictional protocol notes' })).toBeVisible();
    await page.getByRole('button', { name: /Needs attention/ }).click();
    await expect(page).toHaveURL(/chip=attention/);
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Draft fictional protocol notes' })).toBeVisible();
  });

  test('the n key opens quick add anywhere; a wait: line lands in Waiting', async ({ page }) => {
    const b = await open(page);
    await expect(async () => {
      await page.keyboard.press('n');
      await expect(page.getByRole('dialog', { name: 'Quick add' })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await page.getByLabel('Add a card to Backlog').fill('Chase fictional quote wait:"Example Vendor" #hardware');
    await expect(page.getByRole('list', { name: 'Understood from the line' })).toContainText('Waiting on Example Vendor');
    await page.keyboard.press('Enter');
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Chase fictional quote' })).toContainText('Waiting on Example Vendor');
    const made = b.env.fake.state.lists.find((l) => l.displayName === 'Tasks')!.items.find((i) => i.fields.Title === 'Chase fictional quote')!;
    expect(made.fields).toMatchObject({ Status: 'Waiting', WaitingOn: 'Example Vendor' });
    expect(made.fields.CheckAgain).toBeTruthy();
  });

  test('a removed chip puts its words back in the title', async ({ page }) => {
    await open(page);
    await column(page, 'Backlog').getByRole('button', { name: /Add a card/ }).click();
    await page.getByLabel('Add a card to Backlog').fill('Reply to Avery @jay');
    await page.getByRole('button', { name: 'Remove Owner: Jay' }).click();
    await page.getByRole('button', { name: 'Add card' }).click();
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Reply to Avery @jay' })).toBeVisible();
  });
});

test.describe('filters and archive', () => {
  test('filter chips live in the URL, combine, and survive a reload', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /Deciding/ }).click();
    await expect(page).toHaveURL(/chip=deciding/);
    await expect(page.getByRole('article')).toHaveCount(1);
    await page.reload();
    await expect(page.getByRole('button', { name: /Deciding/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('article')).toHaveCount(1);
    await page.getByRole('button', { name: /Deciding/ }).click();
    await page.getByRole('button', { name: /Suggested/ }).click();
    await expect(page.getByRole('article', { name: 'Machine proposed task' })).toBeVisible();
  });

  test('the archive lists cards closed more than 7 days ago', async ({ page }) => {
    await open(page);
    await page.getByRole('link', { name: 'Archive' }).click();
    await expect(page.getByRole('heading', { name: 'Archive' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Archived cards' })).toContainText('Old finished fictional item');
    await expect(page.getByRole('list', { name: 'Archived cards' })).toContainText('Closed');
    await expect(page.getByText('Finished fictional item', { exact: true })).toHaveCount(0);
  });
});

test.describe('saving: speed, failure and conflict', () => {
  test('the screen updates before SharePoint answers, and the write finishes in the background', async ({ page }) => {
    const b = await setupBoard(page);
    // Delay every write by 1.5 seconds. The card must still move at once.
    await page.route('**/items/*/fields', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.fallback(); });
    await page.goto('./#/tasks/board');
    await expect(page.getByRole('heading', { name: 'Backlog', level: 2 })).toBeVisible();
    await page.getByRole('button', { name: 'Move "Send fictional follow-up" to another column' }).click();
    const t0 = Date.now();
    await page.getByRole('menuitem', { name: 'Move to Next week' }).click();
    await expect(cards(page, 'Next week').getByRole('article', { name: 'Send fictional follow-up' })).toBeVisible({ timeout: 800 });
    expect(Date.now() - t0).toBeLessThan(800);
    expect(item(b, b.ids.followUp).fields.Horizon).toBeUndefined(); // not written yet
    await expect(page.getByRole('status').filter({ hasText: 'not saved yet' })).toBeVisible();
    await expect.poll(() => item(b, b.ids.followUp).fields.Horizon, { timeout: 8000 }).toBe('Next week');
  });

  test('a write that cannot be saved stays on screen, marked, and Retry saves it', async ({ page }) => {
    const b = await setupBoard(page);
    let fail = true;
    await page.route('**/items/*/fields', (route) => (fail ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 'accessDenied', message: 'Access denied' } }) }) : route.fallback()));
    await page.goto('./#/tasks/board');
    await page.getByRole('button', { name: 'Move "Send fictional follow-up" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to Next week' }).click();
    const card = cards(page, 'Next week').getByRole('article', { name: 'Send fictional follow-up' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Not saved.');
    await expect(page.getByRole('status').filter({ hasText: 'could not be saved' })).toBeVisible();
    expect(item(b, b.ids.followUp).fields.Horizon).toBeUndefined();
    fail = false;
    await card.getByRole('button', { name: 'Retry' }).click();
    await expect.poll(() => item(b, b.ids.followUp).fields.Horizon).toBe('Next week');
    await expect(card).not.toContainText('Not saved.');
  });

  test('another founder changed a different field first: the move is merged and nothing is lost', async ({ page }) => {
    const b = await open(page);
    b.env.fake.touch('Tasks', b.ids.followUp); // the ETag the page holds is now stale
    const f = item(b, b.ids.followUp).fields; f.Priority = 'P0'; // and the other founder changed priority
    await page.getByRole('button', { name: 'Move "Send fictional follow-up" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to Next week' }).click();
    await expect.poll(() => item(b, b.ids.followUp).fields.Horizon).toBe('Next week');
    expect(item(b, b.ids.followUp).fields.Priority).toBe('P0'); // theirs kept
    await expect(page.getByRole('status').filter({ hasText: 'not saved yet' })).toHaveCount(0);
  });

  test('both founders changed the column: theirs is shown, and the drawer lets a person choose', async ({ page }) => {
    const b = await open(page);
    b.env.fake.touch('Tasks', b.ids.followUp);
    item(b, b.ids.followUp).fields.Horizon = 'Sometime'; // the other founder moved it somewhere else
    await page.getByRole('button', { name: 'Move "Send fictional follow-up" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to Next week' }).click();
    await expect(page.getByText('Another founder changed this card first.').first()).toBeVisible();
    await expect(cards(page, 'Sometime').getByRole('article', { name: 'Send fictional follow-up' })).toBeVisible(); // theirs on screen
    expect(item(b, b.ids.followUp).fields.Horizon).toBe('Sometime'); // nothing overwritten
    await cards(page, 'Sometime').getByRole('button', { name: 'Open to choose' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Another founder changed this card first.' })).toContainText('Horizon: theirs Sometime, yours Next week');
    await page.getByRole('button', { name: 'Use mine' }).click();
    await expect.poll(() => item(b, b.ids.followUp).fields.Horizon).toBe('Next week');
  });
});

test.describe('the card drawer', () => {
  test('sets a workstream, a decision kind and a checklist, and the card face shows them', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Book fictional vendor call', exact: true }).click();
    await page.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Regulatory' });
    await page.getByLabel('Kind').selectOption('Decision');
    await page.getByLabel('New checklist item').fill('Ask for a quote');
    await page.keyboard.press('Enter'); // adds the item; does not save the card
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByLabel('New checklist item').fill('Compare two options');
    await page.getByRole('button', { name: 'Add item' }).click();
    await page.getByLabel('Done: Ask for a quote').check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const card = cards(page, 'Backlog').getByRole('article', { name: 'Book fictional vendor call' });
    await expect(card).toContainText('Regulatory');
    await expect(card).toContainText('Decision');
    await expect(card).toContainText('1/2');
    await expect.poll(() => item(b, b.ids.vendor).fields.Kind).toBe('Decision');
    expect(item(b, b.ids.vendor).fields.WorkstreamId).toBeTruthy();
    expect(JSON.parse(String(item(b, b.ids.vendor).fields.Checklist))).toEqual([{ text: 'Ask for a quote', done: true }, { text: 'Compare two options', done: false }]);
    expect(item(b, b.ids.vendor).fields.LastTouched).toBeTruthy(); // stamped on every write
  });

  test('changing the column in the drawer lands the card at the end of its new column', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Book fictional vendor call', exact: true }).click();
    await page.getByRole('dialog').getByLabel('Column').selectOption('This week');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(cards(page, 'This week').getByRole('article').nth(4)).toContainText('Book fictional vendor call');
    await expect.poll(() => item(b, b.ids.vendor).fields.Horizon).toBe('This week');
    await expect.poll(() => item(b, b.ids.vendor).fields.Status).toBe('This week');
    expect(item(b, b.ids.vendor).fields.SortKey).toBe(3072);
  });

  test('the Status list offers the new statuses', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Book fictional vendor call', exact: true }).click();
    const options = await page.getByLabel('Status', { exact: true }).locator('option').allInnerTexts();
    expect(options).toEqual(expect.arrayContaining(['Backlog', 'This week', 'In progress', 'Waiting']));
    expect(options).not.toContain('Inbox');
    expect(options).not.toContain('Done');
  });

  test('the card opens centred, comments are saved at once, and the board shows the count', async ({ page }) => {
    const b = await open(page);
    await page.getByRole('button', { name: 'Book fictional vendor call', exact: true }).click();
    const dlg = page.getByRole('dialog');
    const box = (await dlg.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThan(40); // centred, not at the edge
    expect(box.y).toBeGreaterThan(8);
    await dlg.getByLabel('Write a comment').fill('Asked the vendor for a quote');
    await dlg.getByRole('button', { name: 'Add comment' }).click();
    await expect(dlg.getByRole('list', { name: 'Comment list' })).toContainText('Asked the vendor for a quote');
    await expect(dlg.getByRole('list', { name: 'Comment list' })).toContainText('Santiago');
    const rows = b.env.fake.state.lists.find((l) => l.displayName === 'Comments')!.items;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.fields).toMatchObject({ TaskId: b.ids.vendor, Body: 'Asked the vendor for a quote', WrittenBy: 'Santiago' });
    await expect(dlg.getByRole('list', { name: 'Version history' })).toBeVisible(); // the activity feed sits beside the comments
    await page.keyboard.press('Escape');
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Book fictional vendor call' }).getByRole('img', { name: '1 comment' })).toBeVisible();
  });

  test('closing the drawer with Escape returns focus to the card that opened it', async ({ page }) => {
    await open(page);
    const opener = page.getByRole('button', { name: 'Book fictional vendor call', exact: true });
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
});

test.describe('workstreams in Admin', () => {
  test('a founder adds a workstream, it is usable in quick add at once, and can be retired', async ({ page }) => {
    const b = await open(page);
    await page.goto('./#/admin');
    const panel = page.getByLabel('Workstreams', { exact: true });
    await expect(panel.getByRole('list', { name: 'Current workstreams' })).toContainText('Fundraising');
    await panel.getByLabel('New workstream').fill('Reimbursement');
    await panel.getByRole('button', { name: 'Add workstream' }).click();
    await expect(panel.getByRole('list', { name: 'Current workstreams' })).toContainText('Reimbursement');
    const labels = b.env.fake.state.lists.find((l) => l.displayName === 'Labels')!.items;
    expect(labels.find((i) => i.fields.Value === 'Reimbursement')!.fields).toMatchObject({ Facet: 'Workstream', Active: true });
    await page.goto('./#/tasks/board');
    await column(page, 'Backlog').getByRole('button', { name: /Add a card/ }).click();
    await page.getByLabel('Add a card to Backlog').fill('File claim #reimb');
    await expect(page.getByRole('list', { name: 'Understood from the line' })).toContainText('Workstream: Reimbursement');
    await page.goto('./#/admin');
    await panel.getByRole('button', { name: 'Retire Reimbursement' }).click();
    await expect(panel.getByRole('list', { name: 'Current workstreams' })).not.toContainText('Reimbursement');
  });
});

test.describe('browser cache', () => {
  const snapshot = (page: Page) => page.evaluate(() => new Promise<string>((resolve) => {
    const req = indexedDB.open('ops-cache-v1');
    req.onerror = () => resolve('');
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('snapshots')) { db.close(); return resolve(''); }
      const get = db.transaction('snapshots').objectStore('snapshots').get('current');
      get.onsuccess = () => { db.close(); resolve(JSON.stringify(get.result ?? null)); };
      get.onerror = () => { db.close(); resolve(''); };
    };
  }));

  test('a visit saves the board, never a restricted card, and the next visit paints from it before Graph answers', async ({ page }) => {
    await open(page);
    await expect.poll(async () => (await snapshot(page)).length, { timeout: 5000 }).toBeGreaterThan(100);
    const saved = await snapshot(page);
    expect(saved).toContain('Send fictional follow-up');
    expect(saved).not.toContain('Restricted fictional item'); // restricted records never reach the cache
    expect(saved).not.toContain('"Sensitivity":"restricted"');
    // Slow every list read down to four seconds: the board must still appear from the cache.
    await page.route('**/items?*', async (route) => { await new Promise((r) => setTimeout(r, 4000)); await route.fallback(); });
    await page.route('**/columns?*', async (route) => { await new Promise((r) => setTimeout(r, 4000)); await route.fallback(); });
    await page.reload();
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Send fictional follow-up' })).toBeVisible({ timeout: 2500 });
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Restricted fictional item' })).toHaveCount(0); // not cached, so not shown until Graph answers
    await expect(cards(page, 'Backlog').getByRole('article', { name: 'Restricted fictional item' })).toBeVisible({ timeout: 9000 }); // and then it is
  });
});

test.describe('quality', () => {
  test('no serious axe findings on the board, including while a card is picked up', async ({ page }) => {
    await open(page);
    const serious = async () => (await new AxeBuilder({ page: page as never }).analyze()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.html}`);
    expect(await serious()).toEqual([]);
    await page.getByRole('button', { name: 'Reorder Send fictional follow-up' }).focus();
    await page.keyboard.press('Space');
    await expect(say(page)).toContainText('Picked up');
    await page.waitForTimeout(100);
    await page.keyboard.press('ArrowRight');
    expect(await serious()).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Move "Send fictional follow-up" to another column' }).click();
    expect(await serious()).toEqual([]);
  });

  test('cards carry no red: no danger styling anywhere on the board', async ({ page }) => {
    await open(page);
    expect(await page.locator('main [class*="danger"]').count()).toBe(0);
  });

  test('on a phone the columns scroll sideways and the menu moves a card', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    const b = await open(page);
    await page.getByRole('button', { name: 'Move "Send fictional follow-up" to another column' }).click();
    await page.getByRole('menuitem', { name: 'Move to This week' }).click();
    await expect.poll(() => item(b, b.ids.followUp).fields.Status).toBe('This week');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true); // the page itself does not scroll sideways
  });
});

test('before the lists are updated the earlier board stays, with a note for the administrator', async ({ page }) => {
  const { setup } = await import('./support');
  await setup(page);
  await page.goto('./#/tasks/board');
  await expect(page.getByText('The new board needs a one-time update')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Admin' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Inbox' })).toBeVisible(); // the earlier columns
});
