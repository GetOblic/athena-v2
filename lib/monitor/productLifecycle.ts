/**
 * Customer-facing product lifecycle observations.
 * First observation is not a launch date.
 * Observed span is elapsed retained presence, not continuous availability.
 */

export type CustomerProductLifecycleReading = {
  firstObservedAt: string | null;
  latestObservedAt: string | null;
  /** Elapsed UTC calendar days between earliest and latest genuine observations. Null when longevity is not established. */
  observedSpanDays: number | null;
};
