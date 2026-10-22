import { expect, test, type Page } from '@playwright/test';

const consoleErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};

test.describe('Overview (AetherOps Control Room)', () => {
  test('renders the control-room hierarchy with simulated data clearly labeled', async ({ page }) => {
    const errors = consoleErrors(page);
    await page.goto('/overview?direction=aetherops');
    await expect(page.getByRole('heading', { name: 'Mission Control' })).toBeVisible();
    for (const label of ['Active runs', 'Success rate', 'Approval queue', 'Est. spend']) {
      await expect(page.getByRole('link', { name: new RegExp(label) }).first()).toBeVisible();
    }
    await expect(page.getByRole('group', { name: /Workflow routing map/ })).toBeVisible();
    await expect(page.getByText('Demo · simulated data')).toBeVisible();
    await expect(page.getByText(/All runs simulated|simulated/).first()).toBeVisible();
    await expect(page.getByText('Live', { exact: true }).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('map nodes drill down to the underlying runs', async ({ page }) => {
    await page.goto('/overview?direction=aetherops');
    await page.getByRole('button', { name: /^Plan on Claude Code: [1-9]\d* runs/ }).click();
    const drawer = page.getByRole('dialog', { name: /Plan · Claude Code/ });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('Reached')).toBeVisible();
    const firstRun = drawer.getByRole('link').filter({ hasText: /run_/ }).first();
    await firstRun.click();
    await expect(page).toHaveURL(/\/runs\/run_/);
    await expect(page.getByText('Execution DAG')).toBeVisible();
  });

  test('replay mode scrubs persisted events and keeps the URL state', async ({ page }) => {
    await page.goto('/overview?direction=aetherops');
    await page.getByRole('radio', { name: /Replay/ }).first().click();
    await expect(page).toHaveURL(/mode=replay/);
    const slider = page.getByRole('slider', { name: 'Replay position' });
    await expect(slider).toBeVisible();
    await slider.fill('5');
    await expect(page.getByText(/event 5\//)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('slider', { name: 'Replay position' })).toBeVisible();
  });

  test('⌘K command palette searches runs and navigates by keyboard', async ({ page }) => {
    await page.goto('/overview?direction=aetherops');
    await page.keyboard.press('ControlOrMeta+k');
    const input = page.getByRole('textbox', { name: 'Search runs, approvals and pages' });
    await expect(input).toBeFocused();
    await input.fill('Fleet');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/fleet/);
  });

  test('reduced motion disables continuous node animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/overview?direction=aetherops');
    await expect(page.getByRole('group', { name: /Workflow routing map/ })).toBeVisible();
    const names = await page.locator('.node-active').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
    for (const n of names) expect(n).toBe('none');
  });
});

test.describe('Fleet', () => {
  test('shows real probe results separately from simulated hosts', async ({ page }) => {
    await page.goto('/fleet');
    await expect(page.getByText('Provider capability matrix')).toBeVisible();
    await expect(page.getByText('Cloud Worker (Demo)')).toBeVisible();
    await expect(page.getByText('SIMULATED').first()).toBeVisible();
  });
});

test.describe('Mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('prioritizes approvals, uses bottom nav and a vertical mini-DAG without horizontal scroll', async ({ page }) => {
    await page.goto('/overview?direction=aetherops');
    const nav = page.getByRole('navigation', { name: 'Mobile' });
    await expect(nav).toBeVisible();
    for (const l of ['Live', 'Runs', 'Approvals', 'Fleet']) await expect(nav.getByRole('link', { name: new RegExp(l) })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Workflow stages' }).getByText('intake')).toBeVisible();
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(sw).toBeLessThanOrEqual(390);
  });
});
