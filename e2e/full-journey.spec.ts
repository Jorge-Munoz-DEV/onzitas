import { devices, expect, test, type Page } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

const BOGOTA_TIME_ZONE = 'America/Bogota';
const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function bogotaWeekdayIndex(): number {
  const dateLabel = new Intl.DateTimeFormat('en-CA', {
    timeZone: BOGOTA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [year, month, day] = dateLabel.split('-').map(Number);
  return new Date(Date.UTC(year ?? 2026, (month ?? 1) - 1, day ?? 1)).getUTCDay();
}

function queuePositionValue(page: Page) {
  return page.locator('section div[aria-live] p').nth(1);
}

test('Recorrido E2E móvil completo: onboarding → landing → reserva → QR con cola en vivo → atención con extra → pago → cancelación desde /t/{token}', async ({
  page,
  context,
  baseURL,
}) => {
  const browser = context.browser()!;
  const mobileContextOptions = { ...devices['Pixel 7'], baseURL };
  const suffix = `${Date.now().toString().slice(-7)}-full`;
  const email = `full-${suffix}@test.local`;
  const businessName = `Estudio ${suffix}`;

  // 1. Login con enlace mágico + onboarding completo.
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  await page.goto(await waitForMagicLink(email));
  const slug = await completeOnboarding(page, suffix);

  // 2. Catálogo: sumar un servicio extra para añadirlo en un toque durante la atención.
  await page.goto('/servicios');
  await page.getByRole('button', { name: /Nuevo servicio|Agregar servicio/ }).click();
  const editorForm = page.locator('form[aria-labelledby="service-editor-title"]');
  await editorForm.getByLabel('Nombre del servicio').fill('Perfilado E2E');
  await editorForm.getByLabel('Precio (COP enteros)').fill('15000');
  await editorForm.getByLabel('Duración (minutos)').fill('15');
  await editorForm.locator('button[type="submit"]').click();
  await expect(page.getByRole('heading', { name: 'Perfilado E2E' })).toBeVisible();

  // 3. Landing pública → reserva pública en día futuro → token privado /t/{token}.
  const bookingContext = await browser.newContext(mobileContextOptions);
  const bookingPage = await bookingContext.newPage();
  let bookingToken = '';
  try {
    await bookingPage.goto(`/${slug}`);
    await expect(bookingPage.getByRole('heading', { name: businessName, level: 1 })).toBeVisible();
    await bookingPage.getByRole('link', { name: 'Reservar' }).click();
    await expect(bookingPage).toHaveURL(new RegExp(`/${slug}/reservar$`));
    await expect(bookingPage.getByRole('heading', { name: 'Reservar cita' })).toBeVisible();

    await bookingPage.getByRole('button', { name: /Corte clásico/ }).click();
    await bookingPage.getByRole('button', { name: 'Continuar' }).click();

    const futureDayWithSlots = bookingPage
      .locator('[data-testid^="booking-day-"][data-has-slots="true"]')
      .nth(1);
    await expect(futureDayWithSlots).toBeVisible({ timeout: 20_000 });
    await futureDayWithSlots.click();

    const firstSlot = bookingPage.locator('[data-testid^="booking-slot-"]').first();
    await expect(firstSlot).toBeVisible();
    await firstSlot.click();
    await bookingPage.getByRole('button', { name: 'Continuar' }).click();

    await expect(
      bookingPage.getByRole('heading', { name: 'Tus datos de contacto' }),
    ).toBeVisible();
    await bookingPage.getByLabel('Nombre completo').fill('Cliente Reserva E2E Full');
    await bookingPage.getByLabel('Celular').fill('+573009990101');
    await bookingPage
      .getByRole('checkbox', { name: /Autorizo el tratamiento de mis datos/ })
      .check();
    await bookingPage.getByRole('button', { name: 'Confirmar cita' }).click();

    await expect(bookingPage).toHaveURL(/\/t\/[0-9a-f]{32,128}$/, { timeout: 20_000 });
    await expect(bookingPage.getByText('Programada', { exact: true })).toBeVisible();
    const bookingTokenValue = new URL(bookingPage.url()).pathname.split('/').pop()!;
    expect(bookingTokenValue).toMatch(/^[0-9a-f]{32,128}$/);
    bookingToken = bookingTokenValue;
  } finally {
    await bookingContext.close();
  }

  // 4. Dejar el día actual abierto 00:00-23:59 para que el ingreso público por QR
  //    no dependa de la hora ni del día de la semana en que corra el test.
  await page.goto('/perfil');
  const schedule = page.getByRole('region', { name: 'Horario semanal' });
  const todayGroup = schedule.getByRole('group', { name: WEEKDAYS[bogotaWeekdayIndex()] });
  const workingCheckbox = todayGroup.getByRole('checkbox');
  await expect(workingCheckbox).toBeVisible();
  if (!(await workingCheckbox.isChecked())) {
    await workingCheckbox.check();
  }
  await todayGroup.getByLabel('Apertura').fill('00:00');
  await todayGroup.getByLabel('Cierre').fill('23:59');
  const breakStart = todayGroup.getByLabel('Inicio del descanso');
  if ((await breakStart.count()) > 0) {
    await breakStart.fill('');
  }
  const breakEnd = todayGroup.getByLabel('Fin del descanso');
  if ((await breakEnd.count()) > 0) {
    await breakEnd.fill('');
  }
  await schedule.getByRole('button', { name: 'Guardar horario' }).click();
  await expect(schedule.getByRole('status')).toContainText('Horario actualizado.');

  // 5. Dos clientes entran a la cola de hoy por QR; la posición del segundo se
  //    actualiza en vivo sin recargar cuando el profesional inicia al primero (DT-023-E2E-LIVE).
  const firstQueueContext = await browser.newContext(mobileContextOptions);
  const secondQueueContext = await browser.newContext(mobileContextOptions);
  const firstQueuePage = await firstQueueContext.newPage();
  const secondQueuePage = await secondQueueContext.newPage();
  try {
    async function joinQueueFromQr(
      targetPage: Page,
      name: string,
      phone: string,
    ): Promise<string> {
      await targetPage.goto(`/${slug}/cola?origin=qr`);
      await expect(
        targetPage.getByRole('heading', { name: 'Entrar a la fila de hoy' }),
      ).toBeVisible();
      await targetPage.getByLabel('Nombre completo').fill(name);
      await targetPage.getByLabel('Celular').fill(phone);
      await targetPage
        .getByRole('checkbox', { name: /Autorizo el tratamiento de mis datos/ })
        .check();
      await targetPage.getByRole('button', { name: 'Tomar turno ahora' }).click();
      await expect(targetPage).toHaveURL(/\/t\/[0-9a-f]{32,128}$/, { timeout: 20_000 });
      await expect(
        targetPage.getByRole('heading', { name: 'Tu turno está en la fila' }),
      ).toBeVisible();
      return new URL(targetPage.url()).pathname.split('/').pop()!;
    }

    const firstQueueToken = await joinQueueFromQr(
      firstQueuePage,
      'Cliente Fila QR',
      '+573009990102',
    );
    expect(firstQueueToken).toMatch(/^[0-9a-f]{32,128}$/);
    await expect(queuePositionValue(firstQueuePage)).toHaveText(/^1$/);

    await joinQueueFromQr(secondQueuePage, 'Cliente Fila Dos', '+573009990103');
    await expect(queuePositionValue(secondQueuePage)).toHaveText(/^2$/);

    await page.goto('/hoy');
    const nextTurnCard = page.getByRole('region', { name: 'Siguiente en silla' });
    await expect(nextTurnCard).toContainText('Cliente Fila QR');
    await nextTurnCard.getByRole('button', { name: 'Iniciar corte' }).click();

    // 6. Iniciar atención: el segundo cliente ve su puesto pasar de 2 a 1 sin reload.
    await expect(page).toHaveURL(/\/hoy\/sesion$/, { timeout: 20_000 });
    await expect(queuePositionValue(secondQueuePage)).toHaveText(/^1$/, { timeout: 15_000 });
    await expect(firstQueuePage.getByText('En atención').first()).toBeVisible({
      timeout: 15_000,
    });

    // 7. Atención en curso: sumar extra, cerrar, confirmar pago y volver a Hoy.
    await expect(page.getByRole('heading', { name: 'Cliente Fila QR' })).toBeVisible();
    await expect(page.getByTestId('session-subtotal-display')).toHaveText('$ 25.000');
    await page.getByRole('button', { name: /Perfilado E2E/ }).click();
    await expect(page.getByTestId('session-subtotal-display')).toHaveText('$ 40.000');

    await page.getByRole('button', { name: 'Terminar corte' }).click();
    await page.waitForURL('**/hoy/recibo/*', { timeout: 20_000 });
    await expect(page.getByTestId('receipt-subtotal-display')).toHaveText('$ 40.000');
    await expect(page.getByText('Perfilado E2E')).toBeVisible();

    await page.getByRole('button', { name: 'Nequi' }).click();
    await expect(page.getByRole('button', { name: /✓ Nequi/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: /Confirmar pago recibido/ }).click();
    await page.waitForURL('**/hoy', { timeout: 20_000 });
    await expect(page.getByRole('region', { name: 'Pago por confirmar' })).toHaveCount(0);

    // El primer cliente ve su turno atendido en vivo tras cerrar la atención.
    await expect(firstQueuePage.getByRole('heading', { name: 'Atendido' })).toBeVisible({
      timeout: 15_000,
    });
  } finally {
    await firstQueueContext.close();
    await secondQueueContext.close();
  }

  // 8. Cancelar desde el enlace privado /t/{token} de la cita reservada al inicio.
  const cancellationContext = await browser.newContext(mobileContextOptions);
  const cancellationPage = await cancellationContext.newPage();
  try {
    await cancellationPage.goto(`/t/${bookingToken}`);
    await cancellationPage.getByRole('button', { name: 'Cancelar cita' }).click();
    await expect(
      cancellationPage.getByText('¿Seguro que quieres cancelar tu cita?'),
    ).toBeVisible();
    await cancellationPage.getByRole('button', { name: 'Sí, cancelar' }).click();
    await expect(
      cancellationPage.getByText('Tu cita quedó cancelada. Puedes reservar otra cuando quieras.'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(cancellationPage.getByText('Cancelada', { exact: true })).toBeVisible();
    await cancellationPage.reload();
    await expect(cancellationPage.getByText('Cancelada', { exact: true })).toBeVisible();
  } finally {
    await cancellationContext.close();
  }
});
