import { describe, expect, it } from 'vitest';
import { MESSAGE_TEMPLATE_KEYS } from '@/core';
import {
  DEFAULT_VERTICAL_KEY,
  getContrastRatio,
  getVertical,
  isRegisteredVerticalKey,
  listVerticalKeys,
  listVerticals,
  renderWhatsappTemplate,
  REQUIRED_TEMPLATE_VARIABLES,
  resolveVerticalOrDefault,
  THEME_CSS_VARIABLE_MAP,
  themeToCssVariables,
  WHATSAPP_OPT_OUT_KEYWORD,
} from './index';

function collectLeafStrings(node: unknown, prefix: string = ''): Array<{ path: string; value: string }> {
  if (typeof node === 'string') {
    return [{ path: prefix, value: node }];
  }
  if (node && typeof node === 'object') {
    return Object.entries(node as Record<string, unknown>).flatMap(([key, child]) =>
      collectLeafStrings(child, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [];
}

const SAMPLE_TEMPLATE_VALUES: Readonly<Record<string, string>> = {
  customerName: 'Camila',
  businessName: 'Estudio Norte',
  dateTimeLabel: 'mañana 3:30 p. m.',
  servicesLabel: 'Servicio principal',
  addressLabel: 'Calle 85 # 15-20',
  tokenUrl: 'https://onzitas.co/t/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  position: '2',
  slotTimeLabel: '4:15 p. m.',
  slotOneLabel: 'hoy 5:00 p. m.',
  slotTwoLabel: 'mañana 10:30 a. m.',
  bookingUrl: 'https://onzitas.co/estudio-norte/reservar',
  itemsSummary: 'Servicio principal ($ 35.000)',
  totalCopLabel: '$ 35.000',
};

describe('VerticalDefinition contract suite', () => {
  const verticals = listVerticals();

  it('registers at least two verticals including default and demo_minimal with unique snake_case keys', () => {
    expect(verticals.length).toBeGreaterThanOrEqual(2);
    const keys = listVerticalKeys();
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain(DEFAULT_VERTICAL_KEY);
    expect(keys).toContain('demo_minimal');

    for (const key of keys) {
      expect(key).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(isRegisteredVerticalKey(key)).toBe(true);
      expect(getVertical(key).manifest.key).toBe(key);
    }

    expect(() => getVertical('non_existent_vertical')).toThrow(/Vertical no registrada/);
    expect(resolveVerticalOrDefault('non_existent_vertical').manifest.key).toBe(
      DEFAULT_VERTICAL_KEY,
    );
  });

  for (const vertical of verticals) {
    describe(`vertical "${vertical.manifest.key}"`, () => {
      it('defines valid manifest metadata and integer COP suggested services', () => {
        expect(vertical.manifest.displayName.trim().length).toBeGreaterThan(2);
        expect(vertical.manifest.description.trim().length).toBeGreaterThan(10);
        expect(vertical.manifest.defaultSessionTargetMin).toBeGreaterThanOrEqual(15);
        expect(vertical.manifest.suggestedServices.length).toBeGreaterThanOrEqual(1);

        for (const service of vertical.manifest.suggestedServices) {
          expect(service.name.trim().length).toBeGreaterThan(1);
          expect(Number.isInteger(service.durationMin)).toBe(true);
          expect(service.durationMin).toBeGreaterThanOrEqual(5);
          expect(service.durationMin).toBeLessThanOrEqual(480);
          expect(Number.isInteger(service.suggestedPriceCop)).toBe(true);
          expect(service.suggestedPriceCop).toBeGreaterThan(0);
        }
      });

      it('provides non-empty Spanish copy across every dictionary entry', () => {
        const entries = collectLeafStrings(vertical.copy);
        expect(entries.length).toBeGreaterThanOrEqual(55);

        for (const entry of entries) {
          expect(entry.value.trim().length, `Empty copy at ${entry.path}`).toBeGreaterThan(0);
          expect(entry.value, `Untrimmed whitespace at ${entry.path}`).toBe(entry.value.trim());
        }
      });

      it('interpolates all 6 WhatsApp templates with required variables and mandatory BAJA opt-out', () => {
        for (const templateKey of MESSAGE_TEMPLATE_KEYS) {
          const rawTemplate = vertical.copy.whatsappTemplates[templateKey];
          expect(rawTemplate).toContain(WHATSAPP_OPT_OUT_KEYWORD);

          for (const requiredVar of REQUIRED_TEMPLATE_VARIABLES[templateKey]) {
            expect(
              rawTemplate,
              `Template "${templateKey}" must include {{${requiredVar}}}`,
            ).toContain(`{{${requiredVar}}}`);
          }

          const rendered = renderWhatsappTemplate(
            vertical.copy,
            templateKey,
            SAMPLE_TEMPLATE_VALUES,
          );
          expect(rendered).not.toMatch(/\{\{.*\}\}/);
          expect(rendered).toContain(WHATSAPP_OPT_OUT_KEYWORD);
        }
      });

      it('exports valid CSS variables and meets WCAG AA contrast (>= 4.5:1) on text/surface pairs', () => {
        const cssVars = themeToCssVariables(vertical.theme);
        expect(cssVars['--radius-card']).toMatch(/^[0-9.]+rem$/);

        for (const cssVarName of Object.values(THEME_CSS_VARIABLE_MAP)) {
          expect(cssVars[cssVarName], `Invalid hex in ${cssVarName}`).toMatch(/^#[0-9A-Fa-f]{6}$/);
        }

        const { colors } = vertical.theme;
        expect(getContrastRatio(colors.ink, colors.canvas)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.ink, colors.surface)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.ink, colors.surfaceMuted)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.inkMuted, colors.canvas)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.inkMuted, colors.surface)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.inkMuted, colors.surfaceMuted)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.inkMuted, colors.accentSoft)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.primaryForeground, colors.primary)).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(getContrastRatio(colors.accentForeground, colors.accent)).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(getContrastRatio(colors.accent, colors.surface)).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.accent, colors.accentSoft)).toBeGreaterThanOrEqual(4.5);
        expect(
          getContrastRatio(colors.statusWaitingInk, colors.statusWaiting),
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          getContrastRatio(colors.statusActiveInk, colors.statusActive),
        ).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(colors.statusDoneInk, colors.statusDone)).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(getContrastRatio(colors.statusLateInk, colors.statusLate)).toBeGreaterThanOrEqual(
          4.5,
        );
      });
    });
  }

  it('differentiates palette and copy cleanly when switching between default vertical and demo_minimal', () => {
    const primary = getVertical(DEFAULT_VERTICAL_KEY);
    const minimal = getVertical('demo_minimal');

    expect(primary.theme.colors.canvas).not.toBe(minimal.theme.colors.canvas);
    expect(primary.theme.colors.accent).not.toBe(minimal.theme.colors.accent);
    expect(primary.copy.terms.professionalSingular).not.toBe(
      minimal.copy.terms.professionalSingular,
    );
    expect(primary.copy.today.startSessionCta).not.toBe(minimal.copy.today.startSessionCta);
  });
});
