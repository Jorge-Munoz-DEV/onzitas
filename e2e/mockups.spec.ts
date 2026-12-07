import { expect, test, type Locator } from '@playwright/test';

async function assertVisibleInteractiveTargetsMeetTouchSize(root: Locator) {
  const targets = root.locator('button:visible, a:visible');
  const count = await targets.count();
  expect(count).toBeGreaterThan(0);

  for (let idx = 0; idx < count; idx += 1) {
    const box = await targets.nth(idx).boundingBox();
    expect(box, `Interactive target #${idx} must have a bounding box`).not.toBeNull();
    expect(
      box!.height,
      `Interactive target #${idx} height must be >= 48px`,
    ).toBeGreaterThanOrEqual(47.5);
  }
}

test('navigates all 5 interactive mockups, verifies >= 48px touch zones, empty/skeleton states, and live vertical switching', async ({
  page,
}) => {
  await page.goto('/admin/maquetas');

  const root = page.getByTestId('mockups-root');
  await expect(root).toBeVisible();

  const initialVertical = await root.getAttribute('data-vertical');
  const initialAccentVar = await root.evaluate((el) =>
    getComputedStyle(el).getPropertyValue('--color-accent').trim(),
  );
  const initialMainCopy = await root.locator('main').textContent();

  const tabs = [
    '1. Hoy',
    '2. Cola',
    '3. Atención en curso',
    '4. Landing pública',
    '5. Reservar',
  ] as const;

  for (const tabLabel of tabs) {
    await page.getByRole('tab', { name: tabLabel }).click();
    await assertVisibleInteractiveTargetsMeetTouchSize(root);
  }

  // Verify empty state and skeleton modes work without blank screens
  await page.getByRole('tab', { name: '1. Hoy' }).click();
  await page.getByRole('button', { name: 'Vacío' }).click();
  await expect(root.locator('main h2')).toBeVisible();

  await page.getByRole('button', { name: 'Skeleton' }).click();
  await expect(page.getByRole('status', { name: 'Cargando contenido' }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Con datos' }).click();

  // Switch vertical to demo_minimal and verify copy + CSS theme variables transform live
  await page.locator('[data-vertical-option="demo_minimal"]').click();

  await expect(root).toHaveAttribute('data-vertical', 'demo_minimal');
  expect(initialVertical).not.toBe('demo_minimal');

  const switchedAccentVar = await root.evaluate((el) =>
    getComputedStyle(el).getPropertyValue('--color-accent').trim(),
  );
  const switchedMainCopy = await root.locator('main').textContent();

  expect(switchedAccentVar).not.toBe(initialAccentVar);
  expect(switchedMainCopy).not.toBe(initialMainCopy);
});
