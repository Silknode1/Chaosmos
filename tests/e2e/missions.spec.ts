import { expect, test, type Page } from '@playwright/test';

async function startMission(page: Page, goal: string) {
  await page.goto('/missions/new');
  await page.getByPlaceholder(/Add input validation/).fill(goal);
  await page.getByRole('button', { name: /Start simulated mission/ }).click();
  await expect(page).toHaveURL(/\/runs\/run_/, { timeout: 20_000 });
  return page.url().split('/runs/')[1]!.split('?')[0]!;
}

test.describe('Mission lifecycle (simulated)', () => {
  // Never clicks "Start live mission": this suite must not spend provider quota.
  test('live mode shows server preflight: blockers disable start, readiness names host and payer', async ({ page }) => {
    await page.goto('/missions/new');
    await page.getByPlaceholder(/Add input validation/).fill('Preview a live run without starting it');
    await page.getByRole('radio', { name: /Live/ }).click();
    const ready = page.getByTestId('live-ready');
    const blocked = page.getByTestId('live-blockers');
    await expect(ready.or(blocked)).toBeVisible();
    await expect(page.getByText('Checking hosts…')).toHaveCount(0, { timeout: 10_000 });
    if (await ready.isVisible()) {
      await expect(ready).toContainText(/Paid by:/);
      await expect(ready).toContainText(/Claude Code runs headless .* file tools only/);
      await expect(page.getByRole('button', { name: /Start live mission/ })).toBeEnabled();
    } else {
      await expect(blocked.locator('li').first()).toBeVisible();
      await expect(page.getByRole('button', { name: /Start live mission/ })).toBeDisabled();
    }
    // Only the read-only plan workflow is offered live: no implement/review role pickers.
    await expect(page.getByText('Implement (isolated worktree)')).toHaveCount(0);
  });

  test('submit → parallel branches → approval gate → approve once → succeeded, durable after reload', async ({ page }) => {
    const runId = await startMission(page, `E2E approve path ${Date.now()}`);
    await expect(page.getByText('Needs approval').first()).toBeVisible({ timeout: 90_000 });
    // Both build branches ran in their own worktrees before the gate.
    await page.getByRole('button', { name: /Implement/ }).first().click();
    await expect(page.locator("dd").getByText(`wt-${runId}-implementation`)).toBeVisible();

    await page.getByRole('tab', { name: /Approvals/ }).click();
    await page.getByRole('button', { name: 'Approve once' }).click();
    await page.getByRole('button', { name: 'Confirm approve once' }).click();
    await expect(page.getByText('Succeeded').first()).toBeVisible({ timeout: 60_000 });

    await page.reload();
    await expect(page.getByText('Succeeded').first()).toBeVisible();
    await page.getByRole('tab', { name: /Artifacts/ }).click();
    await expect(page.getByText('pr-proposal.md')).toBeVisible();
  });

  test('deny blocks the external write and records the decision', async ({ page }) => {
    await startMission(page, `E2E deny path ${Date.now()}`);
    await expect(page.getByText('Needs approval').first()).toBeVisible({ timeout: 90_000 });
    await page.getByRole('tab', { name: /Approvals/ }).click();
    await page.getByRole('button', { name: 'Deny' }).click();
    await page.getByLabel('Reason (optional, audited)').fill('e2e: not now');
    await page.getByRole('button', { name: 'Confirm deny' }).click();
    await expect(page.getByText('Cancelled').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/approval\.decide/).first()).toBeVisible();
    // The PR step never started.
    await expect(page.getByRole('button', { name: /Propose PR/ })).toContainText('Not reached');
  });
});

test.describe('Proxy security (negative)', () => {
  test('cross-origin mutation is refused', async ({ request }) => {
    const res = await request.post('/api/v1/missions', {
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      data: { goal: 'cross origin attempt here', projectId: 'proj_disposable_demo', executionMode: 'simulated' },
    });
    expect(res.status()).toBe(403);
  });

  test('host-daemon endpoints are not reachable through the browser proxy', async ({ request }) => {
    expect((await request.post('/api/v1/hosts/enroll', { data: {} })).status()).toBe(403);
    expect((await request.post('/api/v1/hosts/host_x/heartbeat', { data: {} })).status()).toBe(403);
    expect((await request.post('/api/v1/hosts/host_x/jobs/claim', { data: {} })).status()).toBe(403);
    expect((await request.post('/api/v1/hosts/host_x/jobs/job_x/finish', { data: {} })).status()).toBe(403);
  });

  test('the control plane rejects requests without the owner credential', async ({ request }) => {
    expect((await request.get('http://127.0.0.1:4000/api/v1/runs')).status()).toBe(401);
  });
});
