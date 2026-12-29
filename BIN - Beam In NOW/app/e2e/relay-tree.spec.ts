import { expect, test, type Browser, type Page } from '@playwright/test';

const RELAY = 'relays=ws://localhost:7777';

async function openViewer(browser: Browser, title: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/?${RELAY}`);
  await page.getByRole('link', { name: new RegExp(title) }).first().click();
  await expect(page).toHaveURL(/watch\.html#/);
  return page;
}

const videoWidth = (page: Page) => page.locator('#video').evaluate((v: HTMLVideoElement) => v.videoWidth);

test('a viewer relays the stream to a second viewer', async ({ browser }) => {
  const title = `E2E ${Date.now()}`;
  const host = await (await browser.newContext()).newPage();
  // bcap=1: the broadcaster serves a single viewer, so the second one must come through the first.
  await host.goto(`/broadcast.html?${RELAY}&bcap=1&broadcast=1`);
  await host.locator('#title').fill(`${title} #test`);
  await expect(host.locator('#go-live')).toBeEnabled({ timeout: 15_000 });
  await expect(host.locator('#loc-chip')).toContainText('On map');
  await host.locator('#go-live').click();
  await host.locator('[data-type="protest"]').click();
  // No TURN on the dev setup, so the app asks before going live unprotected.
  await host.locator('#unprotected-go').click();
  await expect(host.locator('#live-pill')).toBeVisible({ timeout: 15_000 });

  const first = await openViewer(browser, title);
  await expect.poll(() => videoWidth(first), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(first.locator('#react')).toContainText('\u{1F4AA}');
  await first.locator('#react').click();
  await expect(host.locator('#reaction-count')).toHaveText('1', { timeout: 15_000 });

  const second = await openViewer(browser, title);
  await expect.poll(() => videoWidth(second), { timeout: 40_000 }).toBeGreaterThan(0);
  await expect(first.locator('#relaying')).toContainText('Sharing with 1 viewer');
  await expect(host.locator('#viewer-count')).toHaveText('2', { timeout: 20_000 });

  await host.locator('#end').click();
  await host.locator('#end-confirm').click();
  await expect(host.locator('#ended-sheet')).toBeVisible();
  await expect(first.locator('#overlay')).toContainText('ended', { timeout: 20_000 });
});
