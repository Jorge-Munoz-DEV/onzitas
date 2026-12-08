import { expect, type Page } from '@playwright/test';

export async function completeOnboarding(page: Page, suffix: string): Promise<string> {
  const slug = `estudio-${suffix}`;
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Cuéntanos sobre tu espacio' })).toBeVisible();

  await page.getByLabel('Nombre del negocio').fill(`Estudio ${suffix}`);
  await page.getByLabel('Tu nombre profesional').fill(`Profesional ${suffix}`);
  await expect(page.getByLabel('Enlace público')).toHaveValue(slug);
  await expect(page.getByText('Enlace disponible.')).toBeVisible();
  await page.getByRole('button', { name: 'Continuar' }).click();

  await expect(page.getByRole('heading', { name: 'Define tu horario semanal' })).toBeVisible();
  await page.getByRole('button', { name: 'Continuar' }).click();

  await expect(page.getByRole('heading', { name: 'Agrega tu primer servicio' })).toBeVisible();
  await page.getByRole('button', { name: 'Publicar mi página' }).click();
  await expect(page).toHaveURL(/\/hoy$/);
  return slug;
}
