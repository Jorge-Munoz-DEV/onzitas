import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

function parseTimerSeconds(label: string): number {
  const parts = label.trim().split(':').map(Number);
  if (parts.length === 2) {
    return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
  }
  return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
}

test('Iniciar atención activa el cronómetro persistente tras recargar y permite terminar el turno', async ({
  page,
}) => {
  const suffix = `${Date.now().toString().slice(-7)}-ses`;
  const email = `session-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);
  await page.goto(await waitForMagicLink(email));
  await completeOnboarding(page, suffix);

  await page.goto('/hoy');
  await page.getByRole('button', { name: 'Sumar a fila' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Nombre del/).fill('Mateo Sesión');
  await dialog.getByLabel('Celular').fill('+573005550303');
  await dialog.getByRole('button', { name: 'Agregar a la fila' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  const nextTurnCard = page.getByRole('region', { name: 'Siguiente en silla' });
  await expect(nextTurnCard).toContainText('Mateo Sesión');
  await nextTurnCard.getByRole('button', { name: 'Iniciar corte' }).click();

  await page.waitForURL('**/hoy/sesion', { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Mateo Sesión' })).toBeVisible();

  const timerDisplay = page.getByTestId('session-timer-display');
  await expect(timerDisplay).toHaveText(/^\d{2}:\d{2}$/);
  await page.waitForTimeout(1_200);
  const beforeReloadSec = parseTimerSeconds((await timerDisplay.textContent()) ?? '00:00');
  expect(beforeReloadSec).toBeGreaterThanOrEqual(1);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Mateo Sesión' })).toBeVisible();
  const afterReloadSec = parseTimerSeconds((await timerDisplay.textContent()) ?? '00:00');
  expect(afterReloadSec).toBeGreaterThanOrEqual(beforeReloadSec);

  await page.goto('/hoy');
  const activeBanner = page.getByRole('region', { name: 'Corte en curso' });
  await expect(activeBanner).toContainText('Mateo Sesión');
  await activeBanner.getByRole('link', { name: 'Volver al corte' }).click();

  await page.waitForURL('**/hoy/sesion', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Terminar corte' }).click();

  await page.waitForURL('**/hoy', { timeout: 20_000 });
  await expect(page.getByRole('region', { name: 'Corte en curso' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Aún no hay nadie en fila' })).toBeVisible();
});

test('Chips de servicios extra suman y restan del total al instante y persisten al recargar', async ({
  page,
}) => {
  const suffix = `${Date.now().toString().slice(-7)}-ext`;
  const email = `extras-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);
  await page.goto(await waitForMagicLink(email));
  await completeOnboarding(page, suffix);

  await page.goto('/servicios');
  await page.getByRole('button', { name: /Nuevo servicio|Agregar servicio/ }).click();
  const editorForm = page.locator('form[aria-labelledby="service-editor-title"]');
  await editorForm.getByLabel('Nombre del servicio').fill('Perfilado Extra');
  await editorForm.getByLabel('Precio (COP enteros)').fill('15000');
  await editorForm.getByLabel('Duración (minutos)').fill('15');
  await editorForm.locator('button[type="submit"]').click();
  await expect(page.getByRole('heading', { name: 'Perfilado Extra' })).toBeVisible();

  await page.goto('/hoy');
  await page.getByRole('button', { name: 'Sumar a fila' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Nombre del/).fill('Sofía Extra');
  await dialog.getByLabel('Celular').fill('+573005550404');
  await dialog.getByRole('button', { name: 'Agregar a la fila' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  const nextTurnCard = page.getByRole('region', { name: 'Siguiente en silla' });
  await expect(nextTurnCard).toContainText('Sofía Extra');
  await nextTurnCard.getByRole('button', { name: 'Iniciar corte' }).click();

  await page.waitForURL('**/hoy/sesion', { timeout: 20_000 });
  const subtotal = page.getByTestId('session-subtotal-display');
  await expect(subtotal).toHaveText('$ 25.000');

  const extraChip = page.getByRole('button', { name: /\+ Perfilado Extra/ });
  await extraChip.click();
  await expect(subtotal).toHaveText('$ 40.000');
  await expect(page.getByRole('button', { name: /✓ Perfilado Extra/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('session-subtotal-display')).toHaveText('$ 40.000');
  await expect(page.getByRole('button', { name: /✓ Perfilado Extra/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: /✓ Perfilado Extra/ }).click();
  await expect(page.getByTestId('session-subtotal-display')).toHaveText('$ 25.000');
  await expect(page.getByRole('button', { name: /\+ Perfilado Extra/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
