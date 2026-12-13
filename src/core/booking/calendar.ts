/**
 * Minimal, dependency-free iCalendar (RFC 5545) builder for the
 * "Agregar al calendario" action in the private appointment view (T-019).
 * Pure: receives the event data and a `Clock` instant, returns the `.ics` text.
 */

import type { Clock } from '../ports/clock';

export interface CalendarEventInput {
  /** Stable UID; the appointment UUID is used so re-imports update instead of duplicate. */
  readonly uid: string;
  readonly startsAtIso: string;
  readonly endsAtIso: string;
  readonly summary: string;
  readonly description: string;
  readonly location: string | null;
  /** Producer name and slug shown by calendar apps, always passed from `config/brand.ts`. */
  readonly producerName: string;
  readonly producerSlug: string;
}

const ICS_LINE_BREAK = '\r\n';

function toUtcStamp(isoInstant: string): string | null {
  const ms = Date.parse(isoInstant);
  if (!Number.isFinite(ms)) {
    return null;
  }
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * Returns a calendar with a single event. Throws on malformed instants because a
 * silent broken download is worse than an explicit failure caught by the UI.
 */
export function buildAppointmentCalendarIcs(
  clock: Clock,
  input: CalendarEventInput,
): string {
  const startsAt = toUtcStamp(input.startsAtIso);
  const endsAt = toUtcStamp(input.endsAtIso);
  const stamp = toUtcStamp(clock.now().toISOString());
  if (!startsAt || !endsAt || !stamp) {
    throw new Error('Evento de calendario inválido: fechas no parseables.');
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${escapeIcsText(input.producerName)}//Citas//ES`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(input.uid)}@${escapeIcsText(input.producerSlug)}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${startsAt}`,
    `DTEND:${endsAt}`,
    `SUMMARY:${escapeIcsText(input.summary)}`,
    `DESCRIPTION:${escapeIcsText(input.description)}`,
    ...(input.location ? [`LOCATION:${escapeIcsText(input.location)}`] : []),
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join(ICS_LINE_BREAK)}${ICS_LINE_BREAK}`;
}
