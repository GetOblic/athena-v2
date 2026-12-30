/**
 * Monitor customer date presentation.
 * Uses the existing tenant short-month convention from lib/tenantI18n/format.ts.
 * Stored timestamps are unchanged.
 */

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
};

const DATETIME_FORMAT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

function formatMonitorValue(
  value: string | Date,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, options).format(date);
}

export function formatMonitorDate(value: string | Date, locale: string): string {
  return formatMonitorValue(value, locale, DATE_FORMAT);
}

export function formatMonitorDateTime(value: string | Date, locale: string): string {
  return formatMonitorValue(value, locale, DATETIME_FORMAT);
}
