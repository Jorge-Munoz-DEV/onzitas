import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

function bogotaDateOffset(daysFromToday: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Date.now() + daysFromToday * 24 * 60 * 60 * 1000));
}

test('edits the weekly schedule and manages punctual time off blocks', async ({ page }) => {
  const suffix = `${Date.now().toString().slice(-7)}-sch`;
  const email = `sch-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  const magicLink = await waitForMagicLink(email);
  await page.goto(magicLink);
  const slug = await completeOnboarding(page, suffix);

  // 1. Weekly schedule: Monday opens 10:00-18:00 with a 12:00-13:00 break.
  await page.goto('/perfil');
  const schedule = page.getByRole('region', { name: 'Horario semanal' });
  const monday = schedule.getByRole('group', { name: 'Lunes' });
  await monday.getByLabel('Apertura').fill('10:00');
  await monday.getByLabel('Cierre').fill('18:00');
  await monday.getByLabel('Inicio del descanso').fill('12:00');
  await monday.getByLabel('Fin del descanso').fill('13:00');
  await schedule.getByRole('button', { name: 'Guardar horario' }).click();
  await expect(schedule.getByRole('status')).toContainText('Horario actualizado.');

  // 2. Public landing reflects the new hours, Monday first.
  await page.goto(`/${slug}`);
  const hoursSection = page.locator('section[aria-labelledby="hours-heading"]');
  const mondayRow = hoursSection.locator('li', { hasText: 'Lunes' });
  await expect(mondayRow).toContainText('10:00–18:00');
  await expect(mondayRow).toContainText('12:00–13:00');

  // 3. Punctual block in Agenda for tomorrow, then delete it.
  await page.goto('/agenda');
  const timeOff = page.getByRole('region', { name: 'Bloqueos puntuales' });
  const tomorrow = bogotaDateOffset(1);
  await timeOff.getByLabel('Fecha de inicio').fill(tomorrow);
  await timeOff.getByLabel('Hora de inicio').fill('10:00');
  await timeOff.getByLabel('Fecha de fin').fill(tomorrow);
  await timeOff.getByLabel('Hora de fin').fill('11:00');
  await timeOff.getByLabel('Motivo (opcional)').fill('Prueba E2E');
  await timeOff.getByRole('button', { name: 'Agregar bloqueo' }).click();
  await expect(timeOff.getByRole('status')).toContainText('Bloqueo agregado.');
  await expect(
    timeOff.getByRole('list', { name: 'Bloqueos puntuales programados' }),
  ).toContainText('Prueba E2E');

  await timeOff.getByRole('button', { name: /^Quitar bloqueo:/ }).click();
  await expect(timeOff.getByRole('status')).toContainText('Bloqueo eliminado.');
  await expect(timeOff.getByText('Sin bloqueos programados')).toBeVisible();
});
