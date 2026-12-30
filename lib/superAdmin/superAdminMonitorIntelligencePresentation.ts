/**
 * Super Admin Monitor Intelligence presentation helpers.
 * Display formatting only — stored timestamps, identifiers, and metric values stay unchanged.
 */

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const CAPABILITY_LABELS: Record<string, string> = {
  BESTSELLER_INTELLIGENCE: "Bestseller Intelligence",
};

const STATUS_LABELS: Record<string, string> = {
  queued: "Queued",
  processing: "Processing",
  completed: "Completed",
  partial: "Partial",
  failed: "Failed",
  blocked: "Blocked",
  cancelled: "Cancelled",
  unknown: "Unknown",
};

export function formatSuperAdminMonitorUtcDateTime(
  value: string | null | undefined,
  emptyLabel = "Unavailable",
): string {
  if (!value) return emptyLabel;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const day = date.getUTCDate();
  const month = MONTHS[date.getUTCMonth()] ?? "";
  const year = date.getUTCFullYear();
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hour}:${minute} UTC`;
}

export function formatSuperAdminMonitorCapability(value: string | null | undefined): string {
  if (!value) return "Unavailable";
  if (CAPABILITY_LABELS[value]) return CAPABILITY_LABELS[value];
  return value
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

export function formatSuperAdminMonitorStatus(value: string | null | undefined): string {
  if (!value) return "Unknown";
  if (STATUS_LABELS[value]) return STATUS_LABELS[value];
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function formatSuperAdminMonitorPercent(
  value: number | null,
  emptyLabel: string | null,
): string {
  if (emptyLabel) return emptyLabel;
  if (value == null) return "Unavailable";
  return `${Math.round(value * 1000) / 10}%`;
}

export function formatSuperAdminMonitorParticipation(input: {
  numerator: number;
  denominator: number;
  rate: number | null;
}): { value: string; detail: string } {
  const analysisWord = input.denominator === 1 ? "analysis" : "analyses";
  const detail = `${input.numerator} of ${input.denominator} eligible ${analysisWord}`;
  if (input.rate == null) {
    return { value: "Unavailable", detail };
  }
  return {
    value: formatSuperAdminMonitorPercent(input.rate, null),
    detail,
  };
}

export function formatSuperAdminMonitorCount(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function superAdminMonitorStatusTone(
  status: string | null | undefined,
  neverAnalyzed = false,
): "success" | "warning" | "danger" | "muted" {
  if (neverAnalyzed) return "muted";
  if (status === "completed") return "success";
  if (status === "partial" || status === "blocked") return "warning";
  if (status === "failed" || status === "cancelled") return "danger";
  return "muted";
}
