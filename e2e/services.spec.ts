import { Buffer } from 'node:buffer';
import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

test('manages service catalog (create with photo, edit, reorder, toggle active) and reflects on /{slug}', async ({
  page,
}) => {
  const suffix = `${Date.now().toString().slice(-7)}-svc`;
  const email = `svc-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  const magicLink = await waitForMagicLink(email);
  await page.goto(magicLink);

  const slug = await completeOnboarding(page, suffix);
  await page.goto('/servicios');

  // 1. Create a second service with photo
  await page.getByRole('button', { name: /Nuevo servicio|Agregar servicio/ }).click();
  const editorForm = page.locator('form[aria-labelledby="service-editor-title"]');
  await editorForm.getByLabel('Nombre del servicio').fill('Combo Especial');
  await editorForm.getByLabel('Precio (COP enteros)').fill('52000');
  await editorForm.getByLabel('Duración (minutos)').fill('55');
  await editorForm.locator('input[type="file"]').setInputFiles({
    name: 'combo.png',
    mimeType: 'image/png',
    buffer: TINY_PNG_BUFFER,
  });
  await editorForm.locator('button[type="submit"]').click();
  await expect(page.getByRole('status')).toContainText(/actualizad/i);
  await expect(page.getByRole('heading', { name: 'Combo Especial' })).toBeVisible();

  // 2. Edit Combo Especial price to 55000
  await page.getByRole('button', { name: 'Editar Combo Especial' }).click();
  await editorForm.getByLabel('Precio (COP enteros)').fill('55000');
  await editorForm.locator('button[type="submit"]').click();
  await expect(page.getByRole('status')).toContainText(/actualizad/i);

  // 3. Reorder Combo Especial above the initial service
  await page.getByRole('button', { name: 'Subir Combo Especial' }).click();
  await expect(page.getByRole('status')).toContainText(/actualizad/i);

  const serviceHeadings = page.getByRole('list', { name: 'Lista de servicios' }).locator('h2');
  await expect(serviceHeadings.first()).toHaveText('Combo Especial');

  // 4. Create a third service and deactivate it in 1 tap
  await page.getByRole('button', { name: /Nuevo servicio|Agregar servicio/ }).click();
  await editorForm.getByLabel('Nombre del servicio').fill('Servicio Temporal');
  await editorForm.getByLabel('Precio (COP enteros)').fill('15000');
  await editorForm.getByLabel('Duración (minutos)').fill('20');
  await editorForm.locator('button[type="submit"]').click();
  await expect(page.getByRole('heading', { name: 'Servicio Temporal' })).toBeVisible();

  await page.getByRole('button', { name: /Desactivar Servicio Temporal|Pausar Servicio Temporal/ }).click();
  await expect(page.getByRole('status')).toContainText(/actualizad/i);

  // 5. Verify public landing /{slug} reflects new order, updated price, photo, and hides deactivated service
  await page.goto(`/${slug}`);
  const publicServiceHeadings = page.locator('section[aria-labelledby="services-heading"] h3');
  await expect(publicServiceHeadings.first()).toHaveText('Combo Especial');
  await expect(page.getByAltText(/Combo Especial/)).toBeVisible();
  await expect(page.getByText('55.000')).toBeVisible();
  await expect(page.getByText('Servicio Temporal')).toHaveCount(0);
});
