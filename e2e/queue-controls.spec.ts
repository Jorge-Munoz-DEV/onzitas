import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

test('Hoy permite mover ±5 min, llamar y marcar ausente un turno de la fila', async ({ page }) => {
  const suffix = `${Date.now().toString().slice(-7)}-qct`;
  const email = `queuectl-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);
  await page.goto(await waitForMagicLink(email));
  await completeOnboarding(page, suffix);

  await page.goto('/hoy');
  await page.getByRole('button', { name: 'Sumar a fila' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Nombre del/).fill('Luis Control');
  await dialog.getByLabel('Celular').fill('+573005550202');
  await dialog.getByRole('button', { name: 'Agregar a la fila' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  const queue = page.getByRole('region', { name: 'Fila de hoy' });
  const item = queue.getByRole('listitem').first();
  await expect(item).toContainText('Luis Control');

  await item.getByRole('button', { name: 'Retrasar 5 minutos' }).click();
  await item.getByRole('button', { name: 'Adelantar 5 minutos' }).click();
  await expect(item.getByRole('alert')).toHaveCount(0);

  await item.getByRole('button', { name: 'Llamar' }).click();
  await expect(item.getByRole('button', { name: 'Llamar' })).toHaveCount(0, { timeout: 20_000 });
  await expect(item).toContainText('Siguiente en silla');

  await item.getByRole('button', { name: 'Ausente' }).click();
  await expect(queue.getByRole('listitem')).toHaveCount(0, { timeout: 20_000 });
});
