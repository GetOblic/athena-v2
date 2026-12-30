"use client";

import type { CustomerScoreV2Reading } from "@/lib/monitor/scoreV2Result";
import {
  scoreV2ContradictorySignals,
  scoreV2CoverageLabel,
  scoreV2CustomerLabel,
  scoreV2DepthLabel,
  scoreV2FamilyLabel,
  scoreV2IncomparableSignals,
  scoreV2Interpretation,
  scoreV2IsStale,
  scoreV2ProfileQualification,
  scoreV2QualityLabel,
  scoreV2WithheldSignals,
  scoreV2WithheldSummary,
  type ScoreV2PresentationCopy,
} from "@/lib/monitor/scoreV2Presentation";
import { formatMonitorDateTime } from "@/lib/monitor/monitorDate";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import { MonitorInfoDisclosure } from "@/components/monitor/MonitorInfoDisclosure";

const COMMERCIAL_SIGNAL_COLOR = "#ff6600";
const OFFER_COLOR = "#5eead4";
const UNAVAILABLE_BORDER = "rgba(255,255,255,0.10)";
const UNAVAILABLE_BACKGROUND = "rgba(255,255,255,0.03)";

function observedLabel(reading: CustomerScoreV2Reading, locale: string, copy: ScoreV2PresentationCopy): string | null {
  const acquiredAt = reading.currentFreshness.latestAcquiredAt;
  if (!acquiredAt) return null;
  const parsed = new Date(acquiredAt);
  if (Number.isNaN(parsed.getTime())) return null;
  const date = formatMonitorDateTime(parsed, locale);
  const age =
    reading.currentFreshness.ageDays != null
      ? interpolateTenantMessage(copy.ageDays, { count: String(Math.round(reading.currentFreshness.ageDays)) })
      : "";
  return [date, age].filter(Boolean).join(" · ");
}

function scoreExplanation(reading: CustomerScoreV2Reading, copy: ScoreV2PresentationCopy): string {
  if (reading.published?.scoreType === "COMMERCIAL_SIGNAL_SCORE") return copy.commercialSignalExplanation;
  if (reading.published?.scoreType === "OFFER_AND_PURCHASABILITY_SCORE") return copy.offerPurchasabilityExplanation;
  return copy.bestsellerExplanation;
}

export function ScoreV2Indicators({
  reading,
  copy,
  locale,
  compact = false,
  infoLabel,
  limitedCoverageNote,
}: {
  reading: CustomerScoreV2Reading;
  copy: ScoreV2PresentationCopy;
  locale: string;
  compact?: boolean;
  infoLabel?: string;
  limitedCoverageNote?: string;
}) {
  const published = reading.published;
  const ranked = published?.scoreType === "COMMERCIAL_SIGNAL_SCORE";
  const offer = published?.scoreType === "OFFER_AND_PURCHASABILITY_SCORE";
  const color = ranked ? COMMERCIAL_SIGNAL_COLOR : offer ? OFFER_COLOR : "rgba(255,255,255,0.55)";
  const label = scoreV2CustomerLabel(reading, copy);
  const interpretation = published ? scoreV2Interpretation(reading, copy) : scoreV2WithheldSummary(reading, copy);
  const stale = scoreV2IsStale(reading);
  const freshness = observedLabel(reading, locale, copy);
  const contributing = reading.contributingFamilies.map((family) => scoreV2FamilyLabel(family, copy));
  const withheldSignals = scoreV2WithheldSignals(reading);
  const incomparable = scoreV2IncomparableSignals(reading);
  const contradictory = scoreV2ContradictorySignals(reading);
  const accessible = published
    ? `${label}. ${published.displayedScore} / ${published.scale}. ${interpretation}`
    : `${copy.unavailable}. ${interpretation}`;

  if (compact) {
    return (
      <p
        className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs leading-4"
        data-score-v2
        data-score-v2-compact="true"
        data-score-v2-type={published?.scoreType ?? "withheld"}
        data-score-v2-withheld={reading.withheld || !published ? "true" : "false"}
        data-score-v2-stale={stale ? "true" : "false"}
        aria-label={accessible}
      >
        {published ? (
          <>
            <span className="font-semibold tabular-nums" style={{ color }} data-score-v2-value={published.displayedScore}>
              {published.displayedScore}
              <span className="ml-0.5 font-medium text-white/50">/ {published.scale}</span>
            </span>
            <span className="text-white/70">{label}</span>
          </>
        ) : (
          <span className="font-medium text-white/60" data-score-v2-unavailable>
            {copy.unavailable}
          </span>
        )}
      </p>
    );
  }

  return (
    <div
      className="rounded-2xl border px-3 py-1.5"
      style={
        published
          ? { borderColor: `${color}66`, background: `${color}14` }
          : { borderColor: UNAVAILABLE_BORDER, background: UNAVAILABLE_BACKGROUND }
      }
      data-score-v2
      data-score-v2-type={published?.scoreType ?? "withheld"}
      data-score-v2-withheld={reading.withheld || !published ? "true" : "false"}
      data-score-v2-stale={stale ? "true" : "false"}
    >
      {published ? (
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color }}>
          {label}
        </p>
      ) : null}
      {published ? (
        <p className="mt-0.5 text-xl font-semibold leading-6 tracking-tight text-white" data-score-v2-value={published.displayedScore}>
          {published.displayedScore}
          <span className="ml-1 text-sm font-medium text-white/55">/ {published.scale}</span>
        </p>
      ) : (
        <p className="text-sm font-semibold text-white/75" data-score-v2-unavailable>
          {copy.unavailable}
        </p>
      )}
      <p className="mt-0.5 text-sm leading-5 text-white/80">{interpretation}</p>
      {published && freshness ? (
        <p className="mt-1 text-xs leading-4 text-white/65" data-score-v2-freshness>
          {[stale ? copy.stale : copy.freshness, freshness].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      <p className="mt-1 text-[11px] leading-4 text-white/45">{copy.notVerifiedSales}</p>
      <details className="mt-1 text-xs text-white/60" data-score-v2-details>
        <summary className="cursor-pointer text-white/70">{copy.details}</summary>
        <ul className="mt-2 space-y-1">
          <li>{scoreExplanation(reading, copy)}</li>
          {published ? (
            <li>
              {copy.evidenceQuality}: {scoreV2QualityLabel(reading, copy)}
            </li>
          ) : null}
          {published ? (
            <li>
              {copy.historicalDepth}: {scoreV2DepthLabel(reading, copy)}
            </li>
          ) : null}
          {contributing.length > 0 ? (
            <li>
              {copy.contributing}: {contributing.join(" · ")}
            </li>
          ) : null}
          <li>
            {copy.methodology}: {copy.methodologyName}
          </li>
          <li>
            {copy.profileQualification}: {scoreV2ProfileQualification(reading, copy)}
          </li>
          <li>
            {infoLabel ? (
              <MonitorInfoDisclosure label={infoLabel} heading={`${copy.coverage}: ${scoreV2CoverageLabel(reading)}`}>
                {copy.coverageNote}
              </MonitorInfoDisclosure>
            ) : (
              <>
                {copy.coverage}: {scoreV2CoverageLabel(reading)}
              </>
            )}
          </li>
          {limitedCoverageNote &&
          Number.isFinite(reading.evidenceQuality.coverage) &&
          reading.evidenceQuality.coverage < 1 ? (
            <li>{limitedCoverageNote}</li>
          ) : null}
          {withheldSignals.length > 0 ? <li>{copy.withheldSignalsPresent}</li> : null}
          {incomparable.length > 0 ? <li>{copy.incomparablePresent}</li> : null}
          {contradictory.length > 0 ? <li>{copy.contradictoryPresent}</li> : null}
        </ul>
      </details>
    </div>
  );
}
