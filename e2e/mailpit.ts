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

/**
 * Polls the local Mailpit inbox until the magic-link email for the recipient
 * arrives, then extracts the Supabase verify URL from its body.
 */
export async function waitForMagicLink(recipientEmail: string): Promise<string> {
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
