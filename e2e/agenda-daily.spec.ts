import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

function todayInBogota(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

test('Agenda daily blocks display web and manual appointments in America/Bogota and reject overlaps', async ({
  page,
  context,
}) => {
  const suffix = `${Date.now().toString().slice(-7)}-agd`;
  const email = `agenda-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  const magicLink = await waitForMagicLink(email);
  await page.goto(magicLink);
  const slug = await completeOnboarding(page, suffix);

  const today = todayInBogota();
  let targetDate = '';
  let bookedWebStartLabel = '';

  // 1. Customer creates a public web appointment on the first future working day.
  const customerPage = await context.browser()!.newPage();
  try {
    await customerPage.goto(`/${slug}/reservar`);
    await customerPage.getByRole('button', { name: /Corte clásico/ }).click();
    await customerPage.getByRole('button', { name: 'Continuar' }).click();

    const dayButtons = customerPage.locator(
      '[data-testid^="booking-day-"][data-has-slots="true"]',
    );
    await expect(dayButtons.first()).toBeVisible({ timeout: 20_000 });

    const count = await dayButtons.count();
    for (let index = 0; index < count; index += 1) {
      const candidate = dayButtons.nth(index);
      const testId = (await candidate.getAttribute('data-testid')) ?? '';
      const dateCode = testId.replace('booking-day-', '');
      if (dateCode > today) {
        targetDate = dateCode;
        await candidate.click();
        break;
      }
    }
    expect(targetDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const firstSlot = customerPage.locator('[data-testid^="booking-slot-"]').first();
    await expect(firstSlot).toBeVisible();
    bookedWebStartLabel = ((await firstSlot.textContent()) ?? '').trim();
    expect(bookedWebStartLabel).toBe('09:00');
    await firstSlot.click();
    await customerPage.getByRole('button', { name: 'Continuar' }).click();

    await customerPage.getByLabel('Nombre completo').fill('Camila Web');
    await customerPage.getByLabel('Celular').fill('+573001112233');
    await customerPage
      .getByRole('checkbox', { name: /Autorizo el tratamiento de mis datos/ })
      .check();
    await customerPage.getByRole('button', { name: 'Confirmar cita' }).click();
    await expect(customerPage).toHaveURL(/\/t\/[0-9a-f]{32,128}$/, { timeout: 20_000 });
  } finally {
    await customerPage.close();
  }

  // 2. Professional opens Agenda on that future America/Bogota date and sees the web appointment + free slots.
  await page.goto(`/agenda?date=${targetDate}`);
  const dailyRegion = page.getByRole('region', { name: 'Bloques del día' });
  await expect(dailyRegion).toBeVisible();
  await expect(dailyRegion.getByText('Jornada: 09:00–19:00')).toBeVisible();

  const timeline = dailyRegion.getByRole('list', { name: 'Bloques horarios del día' });
  await expect(timeline).toContainText('09:00–09:40');
  await expect(timeline).toContainText('Camila Web');
  await expect(timeline).toContainText('Reserva web');
  await expect(timeline).toContainText('Programada');
  await expect(timeline).toContainText('13:00–14:00');
  await expect(timeline).toContainText('Descanso programado');

  // 09:00 is occupied so it is not offered as a free slot; back-to-back 09:40 and afternoon 14:00 are offered.
  await expect(dailyRegion.getByRole('button', { name: 'Agendar 09:00' })).toHaveCount(0);
  await expect(dailyRegion.getByRole('button', { name: 'Agendar 09:40' })).toBeVisible();

  // 3. Tap free slot 14:00 and book a manual appointment with local 10-digit Colombian mobile.
  await dailyRegion.getByRole('button', { name: 'Agendar 14:00' }).click();
  const manualForm = dailyRegion.getByRole('form', { name: 'Agendar cita manual' });
  await expect(manualForm).toBeVisible();
  await expect(manualForm.getByLabel('Hora de inicio')).toHaveValue('14:00');
  await expect(manualForm).toContainText('14:40 · 40 min');

  await manualForm.getByLabel('Nombre del cliente').fill('Andrés Manual');
  await manualForm.getByLabel('Celular').fill('3105554433');
  await manualForm.getByRole('button', { name: 'Guardar cita' }).click();

  await expect(dailyRegion.getByRole('status')).toContainText('Cita manual agendada.');
  await expect(timeline).toContainText('14:00–14:40');
  await expect(timeline).toContainText('Andrés Manual');
  await expect(timeline).toContainText('+573105554433');
  await expect(timeline).toContainText('Manual');
  await expect(dailyRegion.getByRole('button', { name: 'Agendar 14:00' })).toHaveCount(0);

  // 4. Attempting to manually schedule an overlapping slot (09:15 overlaps 09:00-09:40) shows clean alert.
  await dailyRegion.getByRole('button', { name: 'Agendar 09:40' }).click();
  const overlapForm = dailyRegion.getByRole('form', { name: 'Agendar cita manual' });
  await overlapForm.getByLabel('Hora de inicio').fill('09:15');
  await overlapForm.getByLabel('Nombre del cliente').fill('Intento Solape');
  await overlapForm.getByLabel('Celular').fill('+573158887766');
  await overlapForm.getByRole('button', { name: 'Guardar cita' }).click();

  await expect(overlapForm.getByRole('alert')).toContainText(
    'Ese horario se cruza con otra cita activa.',
  );
  await overlapForm.getByRole('button', { name: 'Cancelar' }).click();

  // 5. T-021 lifecycle controls on Agenda cards:
  //    Confirm web appointment (09:00 -> Confirmada), verify future appointments hide premature
  //    "No asistió" (M-3), reschedule it to 10:00 (freeing 09:00), and cancel it in 2 touches
  //    (moving it to "Canceladas o sin asistencia" and freeing 10:00).
  const camilaItem = timeline.locator('li', { hasText: 'Camila Web' });
  await expect(camilaItem.getByRole('button', { name: 'No asistió' })).toHaveCount(0);
  await camilaItem.getByRole('button', { name: 'Confirmar' }).click();
  await expect(dailyRegion.getByRole('status')).toContainText('Cita marcada como confirmada.');
  await expect(camilaItem).toContainText('Confirmada');
  await expect(camilaItem.getByRole('button', { name: 'Confirmar' })).toHaveCount(0);

  // Rescheduling Camila Web into Andrés Manual's 14:00 slot shows overlap alert cleanly.
  await camilaItem.getByRole('button', { name: 'Mover hora' }).click();
  const rescheduleForm = camilaItem.getByRole('form', { name: 'Mover hora de la cita' });
  await rescheduleForm.getByLabel('Nueva hora').fill('14:00');
  await rescheduleForm.getByRole('button', { name: 'Guardar nueva hora' }).click();
  await expect(camilaItem.getByRole('alert')).toContainText(
    'Ese horario se cruza con otra cita activa.',
  );

  // Rescheduling Camila Web to free slot 10:00 succeeds and frees 09:00.
  await rescheduleForm.getByLabel('Nueva hora').fill('10:00');
  await rescheduleForm.getByRole('button', { name: 'Guardar nueva hora' }).click();
  await expect(dailyRegion.getByRole('status')).toContainText('Horario de la cita actualizado.');
  await expect(camilaItem).toContainText('10:00–10:40');
  await expect(dailyRegion.getByRole('button', { name: 'Agendar 09:00' })).toBeVisible();

  // Cancel Camila Web in 2 touches -> moves to inactive section and frees 10:00.
  await camilaItem.getByRole('button', { name: 'Cancelar cita' }).click();
  await camilaItem.getByRole('button', { name: 'Sí, cancelar' }).click();
  await expect(dailyRegion.getByRole('status')).toContainText(
    'Cita cancelada y hueco liberado.',
  );

  const inactiveList = dailyRegion.getByRole('list', { name: 'Citas liberadas del día' });
  await expect(inactiveList).toContainText('Camila Web');
  await expect(inactiveList).toContainText('Cancelada');
  await expect(dailyRegion.getByRole('button', { name: 'Agendar 10:00' })).toBeVisible();
});
