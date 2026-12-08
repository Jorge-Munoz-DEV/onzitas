import { expect, test } from '@playwright/test';
import { completeOnboarding } from './onboarding-helper';

const MAILPIT_API_URL = process.env.MAILPIT_API_URL ?? 'http://127.0.0.1:55324';

interface MailpitMessageSummary {
  readonly ID: string;
  readonly To?: ReadonlyArray<{ readonly Address: string }>;
}

interface MailpitListResponse {
  readonly messages?: ReadonlyArray<MailpitMessageSummary>;
}

interface MailpitMessageDetail {
  readonly Text?: string;
  readonly HTML?: string;
}

async function waitForMagicLink(recipientEmail: string): Promise<string> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const listRes = await fetch(`${MAILPIT_API_URL}/api/v1/messages`);
    if (listRes.ok) {
      const listJson = (await listRes.json()) as MailpitListResponse;
      const match = listJson.messages?.find((msg) =>
        msg.To?.some((to) => to.Address.toLowerCase() === recipientEmail.toLowerCase()),
      );
      if (match) {
        const detailRes = await fetch(`${MAILPIT_API_URL}/api/v1/message/${match.ID}`);
        if (detailRes.ok) {
          const detail = (await detailRes.json()) as MailpitMessageDetail;
          const body = `${detail.Text ?? ''}\n${(detail.HTML ?? '').replaceAll('&amp;', '&')}`;
          const linkMatch = body.match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/);
          if (linkMatch?.[0]) {
            return linkMatch[0];
          }
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error(`Timed out waiting for magic link email to ${recipientEmail}`);
}

test('serves valid PWA manifest, icons, service worker, and mobile panel shell navigation without console errors', async ({
  page,
  request,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    consoleErrors.push(err.message);
  });

  const manifestRes = await request.get('/manifest.webmanifest');
  expect(manifestRes.status()).toBe(200);
  const manifestJson = (await manifestRes.json()) as {
    name: string;
    short_name: string;
    display: string;
    icons: Array<{ src: string; sizes: string; type: string }>;
  };
  expect(manifestJson.name).toBe('OnZitas');
  expect(manifestJson.short_name).toBe('OnZitas');
  expect(manifestJson.display).toBe('standalone');

  for (const icon of manifestJson.icons) {
    const iconRes = await request.get(icon.src);
    expect(iconRes.status()).toBe(200);
    expect(iconRes.headers()['content-type']).toContain('image/png');
  }

  const swRes = await request.get('/sw.js');
  expect(swRes.status()).toBe(200);

  const email = `shell-${Date.now()}@test.local`;
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace de acceso' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  const magicLink = await waitForMagicLink(email);
  await page.goto(magicLink);
  await completeOnboarding(page, String(Date.now()).slice(-8));
  await expect(page).toHaveURL(/\/hoy$/);

  const nav = page.getByRole('navigation', { name: 'Navegación principal del panel' });
  await expect(nav).toBeVisible();

  const plusButton = nav.getByRole('button');
  const plusBox = await plusButton.boundingBox();
  expect(plusBox?.width).toBeGreaterThanOrEqual(48);
  expect(plusBox?.height).toBeGreaterThanOrEqual(48);

  await plusButton.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(dialog).toBeHidden();

  await nav.getByRole('link', { name: 'Agenda' }).click();
  await expect(page).toHaveURL(/\/agenda$/);
  await expect(page.getByRole('heading', { name: 'Agenda' })).toBeVisible();

  await nav.getByRole('link', { name: 'Servicios' }).click();
  await expect(page).toHaveURL(/\/servicios$/);
  await expect(page.getByRole('heading', { name: 'Servicios' })).toBeVisible();

  await nav.getByRole('link', { name: 'Perfil' }).click();
  await expect(page).toHaveURL(/\/perfil$/);
  await expect(page.getByRole('heading', { name: 'Perfil', exact: true })).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
