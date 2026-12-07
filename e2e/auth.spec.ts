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
  await expect(page.getByText('Sesión activa')).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  await page.goto(`/${slug}`);
  await expect(page.getByRole('heading', { name: `Estudio ${slug.slice('estudio-'.length)}` })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Corte clásico' })).toBeVisible();
  await page.goto('/hoy');

  await page.goto('/login');
  await expect(page).toHaveURL(/\/hoy$/);

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/hoy');
  await expect(page).toHaveURL(/\/login\?next=%2Fhoy$/);
});
