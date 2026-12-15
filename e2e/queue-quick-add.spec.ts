import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

test('El (+) agrega un cliente presencial a la fila y avisa el duplicado sin crear otra fila', async ({
  page,
}) => {
  const suffix = `${Date.now().toString().slice(-7)}-qad`;
  const email = `quickadd-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);
  await page.goto(await waitForMagicLink(email));
  await completeOnboarding(page, suffix);

  await page.goto('/hoy');
  const addCustomer = async () => {
    await page.getByRole('button', { name: 'Sumar a fila' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Nombre del/).fill('Andrés Presencial');
    await dialog.getByLabel('Celular').fill('+573005550101');
    await dialog.getByRole('button', { name: 'Agregar a la fila' }).click();
    return dialog;
  };

  await addCustomer();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 20_000 });
  const queueItems = page.getByRole('region', { name: 'Fila de hoy' }).getByRole('listitem');
  await expect(queueItems).toHaveCount(1);
  await expect(queueItems.first()).toContainText('Andrés Presencial');

  const dialog = await addCustomer();
  await expect(dialog.getByRole('alert')).toContainText('No se duplicó');
  await dialog.getByRole('button', { name: 'Cerrar' }).click();
  await expect(queueItems).toHaveCount(1);
});
