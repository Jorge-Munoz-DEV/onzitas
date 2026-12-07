import { z } from 'zod';
import { DEFAULT_VERTICAL_KEY, isRegisteredVerticalKey } from '@/verticals';
import { MockupsShowcase, type MockupScreenId } from './mockups-showcase';
import type { MockupViewState } from './panel-screens';

const previewQuerySchema = z.object({
  vertical: z.string().optional(),
  screen: z.enum(['today', 'queue', 'session', 'landing', 'booking']).optional(),
  state: z.enum(['populated', 'empty', 'loading']).optional(),
});

interface MaquetasPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstString(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MaquetasPreviewPage({ searchParams }: MaquetasPageProps) {
  const raw = await searchParams;
  const parsed = previewQuerySchema.safeParse({
    vertical: firstString(raw.vertical),
    screen: firstString(raw.screen),
    state: firstString(raw.state),
  });

  const requestedVertical = parsed.success ? parsed.data.vertical : undefined;
  const initialVerticalKey =
    requestedVertical && isRegisteredVerticalKey(requestedVertical)
      ? requestedVertical
      : DEFAULT_VERTICAL_KEY;

  const initialScreen: MockupScreenId = (parsed.success && parsed.data.screen) || 'today';
  const initialState: MockupViewState = (parsed.success && parsed.data.state) || 'populated';

  return (
    <MockupsShowcase
      initialVerticalKey={initialVerticalKey}
      initialScreen={initialScreen}
      initialState={initialState}
    />
  );
}
