import { expect, test } from '@playwright/test';
import { waitForMagicLink } from './mailpit';
import { completeOnboarding } from './onboarding-helper';

test('serves ISR public landing /{slug} with live status, directions CTA, sticky Reservar CTA, and < 2s simulated 4G load', async ({
  page,
  context,
}) => {
  const suffix = `${Date.now().toString().slice(-7)}-isr`;
  const email = `isr-${suffix}@test.local`;

  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  const magicLink = await waitForMagicLink(email);
  await page.goto(magicLink);

  const slug = await completeOnboarding(page, suffix);

  // Add address + coordinates so "Cómo llegar" button renders
  await page.goto('/perfil');
  await page.getByLabel('Dirección').fill('Carrera 13 # 82-15');
  await page.getByLabel('Latitud').fill('4.667');
  await page.getByLabel('Longitud').fill('-74.054');
  await page.getByRole('button', { name: 'Guardar perfil' }).click();
  await expect(page.getByRole('status')).toHaveText('Perfil actualizado.');

  // Open /{slug} as an anonymous customer in a clean browser context under simulated 4G
  const customerPage = await context.browser()!.newPage();
  try {
    // Prime ISR cache first (simulates published cached landing on CDN)
    await customerPage.goto(`/${slug}`);
    await expect(customerPage.getByRole('heading', { name: `Estudio ${suffix}` })).toBeVisible();

    // Emulate 4G network via Chromium CDP (1.6 Mbps down, 750 Kbps up, 150ms RTT)
    const cdp = await customerPage.context().newCDPSession(customerPage);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: Math.floor((1.6 * 1024 * 1024) / 8),
      uploadThroughput: Math.floor((750 * 1024) / 8),
    });

    const startTime = Date.now();
    await customerPage.goto(`/${slug}`, { waitUntil: 'domcontentloaded' });
    await expect(customerPage.getByRole('heading', { name: `Estudio ${suffix}` })).toBeVisible();
    const elapsed4gMs = Date.now() - startTime;
    expect(elapsed4gMs).toBeLessThan(2_000);

    // Disable throttling for remaining functional assertions
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    // Verify live status block hydrated (single lightweight call)
    const liveBlock = customerPage.getByTestId('live-status-block');
    await expect(liveBlock).toBeVisible();
    await expect(liveBlock).toContainText(/disponible|Cerrado|fila|espera/i);

    // Verify "Cómo llegar" button >= 48px and points to Google Maps coordinates
    const directionsLink = customerPage.getByRole('link', { name: 'Cómo llegar' });
    await expect(directionsLink).toHaveAttribute(
      'href',
      /https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=4\.667%2C-74\.054/,
    );
    const directionsBox = await directionsLink.boundingBox();
    expect(directionsBox!.height).toBeGreaterThanOrEqual(47.5);

    // Verify sticky bottom "Reservar" CTA >= 48px
    const stickyBar = customerPage.getByTestId('sticky-booking-bar');
    await expect(stickyBar).toBeVisible();
    const bookCta = stickyBar.getByRole('link', { name: /Reservar|Agendar/i });
    await expect(bookCta).toHaveAttribute('href', `/${slug}/reservar`);
    const bookBox = await bookCta.boundingBox();
    expect(bookBox!.height).toBeGreaterThanOrEqual(47.5);
  } finally {
    await customerPage.close();
  }
});
