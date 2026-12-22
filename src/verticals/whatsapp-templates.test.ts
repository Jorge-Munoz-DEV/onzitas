import { describe, expect, it } from 'vitest';
import {
  MESSAGE_TEMPLATE_KEYS,
  formatZonedDateTimeRange,
  getZonedDateLabel,
  getZonedTimeLabel,
} from '@/core';
import {
  getWhatsappTemplateParameterValues,
  listVerticals,
  renderWhatsappTemplate,
  REQUIRED_TEMPLATE_VARIABLES,
  WHATSAPP_OPT_OUT_INSTRUCTION,
  WHATSAPP_OPT_OUT_KEYWORD,
  WHATSAPP_TEMPLATE_PARAMETER_ORDER,
  type VerticalDefinition,
} from './index';

const BOGOTA = 'America/Bogota';
const APPOINTMENT_START_ISO = '2026-12-17T20:30:00.000Z';
const APPOINTMENT_END_ISO = '2026-12-17T21:15:00.000Z';
const TOKEN = '0123456789abcdef0123456789abcdef';

function formatCop(amountCop: number): string {
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amountCop)}`;
}

function formatSlotLabel(startsAtIso: string, timeZone: string): string {
  const date = new Intl.DateTimeFormat('es-CO', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(startsAtIso));
  return `${date} · ${getZonedTimeLabel(startsAtIso, timeZone)}`;
}

function buildRealisticVariables(vertical: VerticalDefinition): Record<string, string> {
  const business = vertical.manifest.suggestedServices[0]?.name ?? 'Servicio';
  return {
    customerName: 'Camila Restrepo',
    businessName: 'Estudio Norte',
    dateTimeLabel: formatZonedDateTimeRange(APPOINTMENT_START_ISO, APPOINTMENT_END_ISO, BOGOTA),
    servicesLabel: `${business} (${
      vertical.manifest.suggestedServices[0]?.suggestedPriceCop ?? 35000
    })`,
    addressLabel: 'Calle 85 # 15-20, Bogotá',
    tokenUrl: `https://onzitas.co/t/${TOKEN}`,
    position: '2',
    slotTimeLabel: getZonedTimeLabel(APPOINTMENT_START_ISO, BOGOTA),
    slotOneLabel: formatSlotLabel('2026-12-18T15:00:00.000Z', BOGOTA),
    slotTwoLabel: formatSlotLabel('2026-12-19T14:30:00.000Z', BOGOTA),
    bookingUrl: 'https://onzitas.co/estudio-norte/reservar',
    itemsSummary: `${business} x1 (${formatCop(
      vertical.manifest.suggestedServices[0]?.suggestedPriceCop ?? 35000,
    )})`,
    totalCopLabel: formatCop(vertical.manifest.suggestedServices[0]?.suggestedPriceCop ?? 35000),
  };
}

describe('T-033: WhatsApp templates render with realistic data in every registered vertical', () => {
  const verticals = listVerticals();

  it('uses a real Bogotá date/time label for the fixture', () => {
    expect(getZonedDateLabel(APPOINTMENT_START_ISO, BOGOTA)).toBe('2026-12-17');
    expect(getZonedTimeLabel(APPOINTMENT_START_ISO, BOGOTA)).toBe('15:30');
  });

  for (const vertical of verticals) {
    it(`renders all 6 templates completely for vertical "${vertical.manifest.key}"`, () => {
      const variables = buildRealisticVariables(vertical);

      for (const templateKey of MESSAGE_TEMPLATE_KEYS) {
        const rendered = renderWhatsappTemplate(
          vertical.copy,
          templateKey,
          variables,
        );

        expect(rendered).not.toContain('{{');
        expect(rendered).not.toContain('}}');
        expect(rendered).toContain(WHATSAPP_OPT_OUT_INSTRUCTION);
        expect(rendered.trim().endsWith(WHATSAPP_OPT_OUT_INSTRUCTION)).toBe(true);
        expect(rendered).toContain(WHATSAPP_OPT_OUT_KEYWORD);
        expect(rendered).toContain(variables.customerName);

        for (const requiredVariable of REQUIRED_TEMPLATE_VARIABLES[templateKey]) {
          expect(
            rendered,
            `Template "${templateKey}" lost required variable "${requiredVariable}"`,
          ).toContain(variables[requiredVariable]);
        }
      }
    });
  }
});

describe('T-052: positional parameters match the templates approved in Meta', () => {
  for (const vertical of listVerticals()) {
    it(`orders the positional values for vertical "${vertical.manifest.key}"`, () => {
      const variables = buildRealisticVariables(vertical);
      for (const templateKey of MESSAGE_TEMPLATE_KEYS) {
        const expected = WHATSAPP_TEMPLATE_PARAMETER_ORDER[templateKey].map(
          (variableName) => variables[variableName],
        );
        expect(
          getWhatsappTemplateParameterValues(templateKey, variables),
          `Template "${templateKey}" positional order drifted`,
        ).toEqual(expected);

        const placeholderNames = [
          ...vertical.copy.whatsappTemplates[templateKey].matchAll(
            /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
          ),
        ].map((match) => match[1]);
        expect(
          placeholderNames,
          `Vertical "${vertical.manifest.key}" copy of "${templateKey}" must follow the approved positional order`,
        ).toEqual([...WHATSAPP_TEMPLATE_PARAMETER_ORDER[templateKey]]);
      }
    });
  }

  it('throws when a required variable is missing', () => {
    expect(() => getWhatsappTemplateParameterValues('queue_turn_near', {})).toThrow(
      /customerName/,
    );
  });

  it('keeps the queue_turn_near copy aligned with the approved Meta wording', () => {
    const vertical = listVerticals()[0]!;
    const rendered = renderWhatsappTemplate(
      vertical.copy,
      'queue_turn_near',
      buildRealisticVariables(vertical),
    );
    expect(rendered).toContain(
      'Hola Camila Restrepo, tu turno en Estudio Norte está por comenzar (puesto 2). Consulta el estado de tu turno aquí: https://onzitas.co/t/0123456789abcdef0123456789abcdef.',
    );
  });
});
