import { expect, test } from '@playwright/test';

test('home page loads in a mobile viewport and /api/health confirms Supabase connection', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await expect(page.locator('body')).toBeVisible();
  await expect(page.locator('h1')).toBeVisible();

  const healthRes = await request.get('/api/health');
  expect(healthRes.status()).toBe(200);
  const healthJson = (await healthRes.json()) as {
    ok: boolean;
    brand: string;
    supabaseConnected: boolean;
  };
  expect(healthJson.ok).toBe(true);
  expect(healthJson.brand).toBe('OnZitas');
  expect(healthJson.supabaseConnected).toBe(true);
});
