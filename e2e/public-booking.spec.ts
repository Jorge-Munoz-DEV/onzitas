import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

test('public booking wizard books a slot and the private /t/{token} view confirms, exports calendar, and cancels it on mobile', async ({
  page,
  context,
}) => {
  const suffix = `${Date.now().toString().slice(-7)}-book`;
  const email = `booking-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  const magicLink = await waitForMagicLink(email);
  await page.goto(magicLink);

  const slug = await completeOnboarding(page, suffix);
  const businessName = `Estudio ${suffix}`;

  const customerPage = await context.browser()!.newPage();
  try {
    // Public privacy policy (Ley 1581) and custom Spanish 404 screen resolve cleanly.
    await customerPage.goto('/privacy');
    await expect(
      customerPage.getByRole('heading', { name: 'Política de tratamiento de datos personales' }),
    ).toBeVisible();

    await customerPage.goto(`/${slug}`);
    const reserveLink = customerPage.getByRole('link', { name: 'Reservar' });
    await expect(reserveLink).toBeVisible();
    await reserveLink.click();

    await expect(customerPage).toHaveURL(new RegExp(`/${slug}/reservar$`));
    await expect(customerPage.getByRole('heading', { name: 'Reservar cita' })).toBeVisible();

    // Step 1: pick the service created during onboarding.
    const serviceButton = customerPage.getByRole('button', { name: /Corte clásico/ });
    await expect(serviceButton).toBeVisible();
    await serviceButton.click();
    await expect(serviceButton).toHaveAttribute('aria-pressed', 'true');
    await expect(customerPage.getByRole('definition').filter({ hasText: '$ 25.000' })).toBeVisible();
    await expect(customerPage.getByRole('definition').filter({ hasText: '40 min' })).toBeVisible();
    await customerPage.getByRole('button', { name: 'Continuar' }).click();

    // Step 2: pick a future day with real availability (>= tomorrow so the slot is
    // always > 60 min away and customer cancellation in /t/{token} is allowed at any hour).
    const futureDayWithSlots = customerPage
      .locator('[data-testid^="booking-day-"][data-has-slots="true"]')
      .nth(1);
    await expect(futureDayWithSlots).toBeVisible({ timeout: 20_000 });
    await futureDayWithSlots.click();

    const firstSlot = customerPage.locator('[data-testid^="booking-slot-"]').first();
    await expect(firstSlot).toBeVisible();
    await firstSlot.click();
    await expect(firstSlot).toHaveAttribute('aria-pressed', 'true');
    await customerPage.getByRole('button', { name: 'Continuar' }).click();

    // Step 3: contact details, mandatory data-policy consent (unchecked by default) and optional WhatsApp.
    await expect(customerPage.getByRole('heading', { name: 'Tus datos de contacto' })).toBeVisible();
    await customerPage.getByLabel('Nombre completo').fill('Cliente Reserva E2E');
    await customerPage.getByLabel('Celular').fill('+573001234567');

    const policyCheckbox = customerPage.getByRole('checkbox', {
      name: /Autorizo el tratamiento de mis datos/,
    });
    const whatsappCheckbox = customerPage.getByRole('checkbox', {
      name: /Quiero recibir avisos de mi turno por WhatsApp/,
    });
    await expect(policyCheckbox).not.toBeChecked();
    await expect(whatsappCheckbox).not.toBeChecked();
    await expect(customerPage.getByRole('link', { name: 'Leer la política de datos' })).toHaveAttribute(
      'href',
      '/privacy',
    );

    // Submitting without accepting Ley 1581 must fail client-side with an accessible alert.
    await customerPage.getByRole('button', { name: 'Confirmar cita' }).click();
    await expect(
      customerPage.getByText('Debes aceptar la política de datos para reservar.'),
    ).toBeVisible();

    await policyCheckbox.check();
    await customerPage.getByRole('button', { name: 'Confirmar cita' }).click();

    // Redirect to the private token view and persist token in localStorage.
    await expect(customerPage).toHaveURL(/\/t\/[0-9a-f]{32,128}$/, { timeout: 20_000 });
    await expect(
      customerPage.getByRole('heading', { name: businessName, level: 1 }),
    ).toBeVisible();
    await expect(customerPage.getByText('Cliente Reserva E2E')).toBeVisible();
    await expect(customerPage.getByText('Programada', { exact: true })).toBeVisible();
    await expect(customerPage.getByText('$ 25.000').first()).toBeVisible();

    const token = new URL(customerPage.url()).pathname.split('/').pop()!;
    expect(token).toMatch(/^[0-9a-f]{32,128}$/);

    const storedTokens = await customerPage.evaluate(() =>
      window.localStorage.getItem('onzitas:appointment-tokens'),
    );
    expect(storedTokens).not.toBeNull();
    expect(JSON.parse(storedTokens!)).toContain(token);

    // Export .ics calendar event.
    const downloadPromise = customerPage.waitForEvent('download');
    await customerPage.getByRole('button', { name: 'Agregar al calendario' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^cita-[0-9a-f]{8}\.ics$/);

    // Confirm attendance and verify badge updates to Confirmada.
    await customerPage.getByRole('button', { name: 'Confirmar asistencia' }).click();
    await expect(customerPage.getByText('Asistencia confirmada. Te esperamos.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(customerPage.getByText('Confirmada', { exact: true })).toBeVisible();

    // Cancel with the inline confirmation, then verify the private view reflects it.
    await customerPage.getByRole('button', { name: 'Cancelar cita' }).click();
    await expect(customerPage.getByText('¿Seguro que quieres cancelar tu cita?')).toBeVisible();
    await customerPage.getByRole('button', { name: 'Sí, cancelar' }).click();

    await expect(
      customerPage.getByText('Tu cita quedó cancelada. Puedes reservar otra cuando quieras.'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(customerPage.getByText('Cancelada', { exact: true })).toBeVisible();
    await expect(customerPage.getByRole('button', { name: 'Cancelar cita' })).toHaveCount(0);

    // Reloading proves the cancellation was persisted, not only optimistic UI.
    await customerPage.reload();
    await expect(customerPage.getByText('Cancelada', { exact: true })).toBeVisible();
    await expect(
      customerPage.getByText('Tu cita quedó cancelada. Puedes reservar otra cuando quieras.'),
    ).toBeVisible();
  } finally {
    await customerPage.close();
  }
});
