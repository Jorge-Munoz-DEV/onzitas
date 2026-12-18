import { Buffer } from 'node:buffer';
import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

test('professional magic link sign-in, private route guard, and sign-out', async ({ page }) => {
  const email = `pro-${Date.now()}@test.local`;

  await page.goto('/hoy');
  await expect(page).toHaveURL(/\/login\?next=%2Fhoy$/);

  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();

  await expect(page.getByRole('status')).toContainText(email);

  const magicLink = await waitForMagicLink(email);
  await page.goto(magicLink);

  const slug = await completeOnboarding(page, String(Date.now()).slice(-8));
  await expect(page).toHaveURL(/\/hoy$/);
  await expect(page.getByRole('heading', { name: 'Hoy en la silla' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();

  await page.goto(`/${slug}`);
  await expect(page.getByRole('heading', { name: `Estudio ${slug.slice('estudio-'.length)}` })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Corte clásico' })).toBeVisible();

  await page.goto('/perfil');
  await page.getByLabel('Nombre del negocio').fill(`Estudio ${slug.slice('estudio-'.length)} actualizado`);
  await page.getByLabel('Tu nombre profesional').fill('Profesional actualizado');
  await page.getByLabel('Presentación').fill('Atención cercana con agenda digital.');
  await page.getByLabel('Dirección').fill('Calle 10 # 5-20');
  await page.getByLabel('Latitud').fill('4.65');
  await page.getByLabel('Longitud').fill('-74.05');
  await page.getByLabel('Usuario de Instagram').fill('estudio.actualizado');
  await page.getByLabel('Usuario de TikTok').fill('estudio_actualizado');
  await page.getByLabel('Efectivo').uncheck();
  await page.getByLabel('Foto de perfil', { exact: true }).setInputFiles({
    name: 'profile.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  });
  await page.getByRole('button', { name: 'Guardar perfil' }).click();
  await expect(page.getByRole('status')).toHaveText('Perfil actualizado.');
  await expect(page.getByAltText('Imagen de perfil o trabajo: Profesional actualizado')).toBeVisible();
  await page.getByRole('button', { name: 'Mostrar QR' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Descargar QR' })).toHaveAttribute('download', `${slug}-qr.png`);
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.goto(`/${slug}`);
  await expect(page.getByRole('heading', { name: `Estudio ${slug.slice('estudio-'.length)} actualizado` })).toBeVisible();
  await expect(page.getByText('Atención cercana con agenda digital.')).toBeVisible();
  await expect(page.getByText('Calle 10 # 5-20')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', 'https://www.instagram.com/estudio.actualizado');
  await expect(page.getByRole('heading', { name: 'Medios de pago aceptados' })).toBeVisible();
  await expect(page.getByText('Efectivo')).toHaveCount(0);
  await expect(page.getByText('Nequi')).toBeVisible();
  await page.goto('/hoy');

  await page.goto('/login');
  await expect(page).toHaveURL(/\/hoy$/);

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/hoy');
  await expect(page).toHaveURL(/\/login\?next=%2Fhoy$/);
});
