"use client";

import type { ReactNode } from "react";

import { availabilitySentences } from "@/lib/monitor/commercialLanguage";
import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { popularityUnsupportedCopyForReading } from "@/lib/monitor/worthWatchingSummary";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

type CommercialCopy = TenantMessages["monitor"]["commercial"];

const readable = "hyphens-none break-normal";

function money(amount: string | null, currency: string | null): string {
  return [amount, currency].filter(Boolean).join(" ");
}

function observedLine(reading: CommercialReading, copy: CommercialCopy, locale: string): string {
  if (!reading.observedAt || reading.evidence === "missing" || reading.evidence === "failed") return "";
  const date = new Date(reading.observedAt).toLocaleString(locale);
  if (!date || date === "Invalid Date") return "";
  return `${copy.observedOn} ${date}`;
}

function priceDelta(current: string | null, prior: string | null): string | null {
  if (current == null || prior == null) return null;
  const next = Number(current);
  const previous = Number(prior);
  if (!Number.isFinite(next) || !Number.isFinite(previous)) return null;
  const delta = next - previous;
  const text = delta.toFixed(2);
  return delta > 0 ? `+${text}` : text;
}

function hasDirectionalChange(reading: CommercialReading): boolean {
  if (reading.assortment.status === "changed" || reading.assortment.status === "unchanged") return true;
  if (reading.price.status === "comparable" && reading.price.direction) return true;
  return reading.popularity.some((item) => item.comparable && item.priorPosition != null && item.position != null);
}

function allIndicatorsUnavailable(reading: CommercialReading): boolean {
  const breadth = reading.breadth.colorCount == null;
  const assortment = reading.assortment.status === "missing" || reading.assortment.status === "failed";
  const availability = reading.availability.state === "missing" || reading.availability.state === "failed";
  const popularity =
    reading.popularity.length === 0 ||
    reading.popularity.every((item) => item.state === "missing" || (item.position == null && item.state !== "incomplete" && item.state !== "reported"));
  const price = reading.price.amount == null && (reading.price.status === "missing" || reading.price.status === "failed");
  return breadth && assortment && availability && popularity && price;
}

function unavailableMessage(reading: CommercialReading, copy: CommercialCopy): string {
  const failed =
    reading.evidence === "failed" ||
    reading.breadth.state === "failed" ||
    reading.assortment.status === "failed" ||
    reading.availability.state === "failed" ||
    reading.price.status === "failed";
  return failed ? copy.evidenceFailed : copy.evidenceMissing;
}

function qualificationFooter(reading: CommercialReading, copy: CommercialCopy): string {
  const parts: string[] = [];
  const cached = reading.evidence === "cached" || reading.breadth.state === "cached" || reading.price.origin === "cached";
  if (cached) parts.push(copy.cached);
  if (reading.availability.state === "observed") parts.push(copy.availabilityDisclaimer);
  const reported = reading.popularity.filter((item) => item.state === "reported");
  const units = new Set(reported.map((item) => item.granularity));
  if (units.size === 1 && units.has("product_card")) parts.push(copy.popularityDisclaimerProduct);
  else if (units.size === 1 && units.has("color_card")) parts.push(copy.popularityDisclaimer);
  if (hasDirectionalChange(reading)) parts.push(copy.directionalNote);
  return [...new Set(parts)].join(" · ");
}

function breadthUnit(copy: CommercialCopy): string {
  return copy.breadthCount.replaceAll("{count}", "").replace(/\s+/g, " ").trim();
}

export function CommercialIndicators({
  reading,
  copy,
  locale,
  layout = "stack",
}: {
  reading: CommercialReading;
  copy: CommercialCopy;
  locale: string;
  layout?: "stack" | "row";
}) {
  const badge = reading.qaFixture ? (
    <p
      className={`mb-2 inline-flex rounded-full border border-[#ff6600]/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#ff6600] ${readable}`}
      data-qa-fixture-label
    >
      {copy.qaFixture}
    </p>
  ) : null;
  const shell = (children: ReactNode) => (
    <div
      data-commercial-indicators
      data-commercial-cycle={reading.cycle}
      data-evidence={reading.evidence}
      data-qa-fixture={reading.qaFixture ? "true" : undefined}
      data-layout={layout}
    >
      {badge}
      {children}
    </div>
  );
  if (allIndicatorsUnavailable(reading)) {
    return shell(
      <p className={`text-[11px] leading-4 text-white/70 ${readable}`} data-commercial-missing>
        {unavailableMessage(reading, copy)}
      </p>,
    );
  }
  const observed = observedLine(reading, copy, locale);
  const breadth =
    reading.breadth.colorCount == null
      ? reading.breadth.state === "failed"
        ? copy.evidenceFailed
        : copy.evidenceMissing
      : breadthUnit(copy);
  const evolution =
    reading.assortment.status === "changed"
      ? null
      : reading.assortment.status === "initial"
        ? copy.initial
        : reading.assortment.status === "unchanged"
          ? copy.evolutionUnchanged
          : reading.assortment.status === "incomparable"
            ? copy.evolutionIncomparable
            : reading.assortment.status === "failed"
              ? copy.evidenceFailed
              : copy.evidenceMissing;
  const observedAvailability = availabilitySentences(reading, copy).join(" ");
  const availability =
    reading.availability.state === "observed"
      ? observedAvailability || copy.evidenceMissing
      : reading.availability.state === "not_confirmed"
        ? copy.availabilityNotConfirmed
        : reading.availability.state === "failed"
          ? copy.evidenceFailed
          : copy.evidenceMissing;
  const priceStatus =
    reading.price.status === "failed"
      ? copy.evidenceFailed
      : reading.price.status === "range"
        ? null
        : reading.price.status === "missing" || reading.price.amount == null
          ? copy.evidenceMissing
          : reading.price.status === "incomparable"
            ? copy.priceIncomparable
            : null;
  const delta = reading.price.status === "comparable" ? priceDelta(reading.price.amount, reading.price.priorAmount) : null;
  const availabilityParts = [
    { key: "available", count: reading.availability.available ?? 0, className: "bg-[#ff6600]" },
    { key: "unavailable", count: reading.availability.unavailable ?? 0, className: "bg-white/55" },
    { key: "unknown", count: reading.availability.unknown ?? 0, className: "bg-white/20" },
    { key: "conflicting", count: reading.availability.conflicting ?? 0, className: "bg-amber-200/70" },
  ];
  const availabilityTotal = availabilityParts.reduce((sum, part) => sum + part.count, 0);
  const footer = qualificationFooter(reading, copy);
  return shell(
    <>
      {observed ? (
        <p className={`text-[11px] text-white/55 ${readable}`} data-commercial-observed>
          {observed}
        </p>
      ) : null}
      <dl className="mt-2 grid grid-cols-2 gap-2">
        <Tile label={copy.breadth} kind="breadth">
          {reading.breadth.colorCount != null ? (
            <p className="text-2xl font-semibold leading-none tracking-tight text-white" data-breadth-count={reading.breadth.colorCount}>
              {reading.breadth.colorCount}
            </p>
          ) : null}
          {breadth ? <p className="mt-1 text-[11px] leading-4 text-white/70">{breadth}</p> : null}
        </Tile>
        <Tile label={copy.evolution} kind="evolution" status={reading.assortment.status}>
          {reading.assortment.status === "changed" ? (
            <p className="text-xl font-semibold leading-none tracking-tight text-[#ff6600]" data-assortment-direction="changed">
              +{reading.assortment.added ?? 0}
              <span className="px-1 text-white/35">·</span>
              <span className="text-white">−{reading.assortment.removed ?? 0}</span>
            </p>
          ) : null}
          {evolution ? <p className="mt-1 text-[11px] leading-4 text-white/70">{evolution}</p> : null}
        </Tile>
        <Tile label={copy.availability} kind="availability" status={reading.availability.state} confirmed={false}>
          {reading.availability.state === "observed" && availabilityTotal > 0 ? (
            <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-white/10" data-availability-bar aria-hidden="true">
              {availabilityParts.map((part) =>
                part.count > 0 ? (
                  <span key={part.key} className={part.className} style={{ width: `${(part.count / availabilityTotal) * 100}%` }} />
                ) : null,
              )}
            </div>
          ) : null}
          <p className="mt-1 text-[11px] leading-4 text-white/70">{availability}</p>
        </Tile>
        <div
          data-metric-tile="popularity"
          data-commercial-indicator="popularity"
          data-popularity-sales="false"
          className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] px-2.5 py-2"
        >
          <dt className={`text-[10px] font-medium uppercase leading-4 tracking-wide text-white/45 ${readable}`}>{copy.popularity}</dt>
          {reading.popularity.some((item) => item.state === "unsupported") ? (
            <dd className={`mt-1 text-[11px] leading-4 text-white/70 ${readable}`} data-popularity-support="unsupported">
              {popularityUnsupportedCopyForReading(reading, copy)}
            </dd>
          ) : reading.popularity.length === 0 ? (
            <dd className={`mt-1 text-[11px] leading-4 text-white/70 ${readable}`}>{copy.evidenceMissing}</dd>
          ) : (
            reading.popularity.map((item) => {
              const moved = item.state === "reported" && item.comparable && item.priorPosition != null && item.position != null;
              const direction =
                moved && item.position != null && item.priorPosition != null
                  ? item.position < item.priorPosition
                    ? "up"
                    : item.position > item.priorPosition
                      ? "down"
                      : "flat"
                  : null;
              return (
                <dd
                  key={item.category}
                  className={`mt-1 text-[11px] leading-4 text-white/75 ${readable}`}
                  data-popularity-category={item.category}
                  data-popularity-granularity={item.granularity}
                  data-popularity-denominator={item.denominator ?? ""}
                  data-popularity-prior={item.priorPosition ?? ""}
                  data-popularity-direction={direction ?? undefined}
                >
                  {item.position != null ? (
                    <span className="block text-2xl font-semibold leading-none tracking-tight text-white">
                      {item.position}
                      {item.denominator != null ? <span className="text-sm font-medium text-white/55">/{item.denominator}</span> : null}
                    </span>
                  ) : (
                    <span className="block text-white/70">{copy.popularityIncomplete}</span>
                  )}
                  <span className="mt-1 block text-white/70">{item.category}</span>
                  {item.granularity === "product_card" && item.position != null && item.denominator != null ? (
                    <span className="mt-1 block text-white/55" data-popularity-unit="product_card">
                      {interpolateTenantMessage(copy.popularityPositionProduct, {
                        position: String(item.position),
                        denominator: String(item.denominator),
                      })}
                    </span>
                  ) : null}
                  {moved && item.priorPosition != null && item.position != null ? (
                    <span
                      className={`mt-1 block font-medium ${direction === "up" ? "text-[#ff6600]" : "text-white/70"}`}
                      data-popularity-move={`${item.priorPosition}->${item.position}`}
                    >
                      {item.denominator != null
                        ? interpolateTenantMessage(
                            item.granularity === "product_card" ? copy.popularityMoveProduct : copy.popularityMove,
                            {
                              prior: String(item.priorPosition),
                              position: String(item.position),
                              denominator: String(item.denominator),
                            },
                          )
                        : `${item.priorPosition} → ${item.position}`}
                    </span>
                  ) : null}
                </dd>
              );
            })
          )}
        </div>
        <Tile label={copy.price} kind="price" status={reading.price.status} className="col-span-2">
          {reading.price.status === "range" && reading.price.minAmount && reading.price.maxAmount ? (
            <p className="text-lg font-semibold leading-none tracking-tight text-white" data-price-range="true">
              {reading.price.minAmount}–{reading.price.maxAmount}
              {reading.price.currency ? ` ${reading.price.currency}` : ""}
            </p>
          ) : reading.price.amount ? (
            <p className="text-lg font-semibold leading-none tracking-tight text-white">
              {money(reading.price.amount, reading.price.currency)}
            </p>
          ) : null}
          {reading.price.status === "comparable" && reading.price.priorAmount && reading.price.priorAmount !== reading.price.amount ? (
            <p className={`mt-1 text-[11px] leading-4 text-white/55 ${reading.price.direction === "unchanged" ? "" : "line-through"}`}>
              {money(reading.price.priorAmount, reading.price.currency)}
            </p>
          ) : null}
          {delta ? (
            <p className="mt-1 text-[11px] font-medium leading-4 text-[#ff6600]" data-price-delta={delta}>
              {delta}
            </p>
          ) : null}
          {priceStatus ? <p className="mt-1 text-[11px] leading-4 text-white/70">{priceStatus}</p> : null}
        </Tile>
      </dl>
      {footer ? (
        <p
          className={`mt-2 text-[10px] leading-4 text-white/45 ${readable}`}
          data-commercial-footer
          data-directional-note={hasDirectionalChange(reading) ? "" : undefined}
        >
          {footer}
        </p>
      ) : null}
    </>,
  );
}

function Tile({
  label,
  children,
  kind,
  status,
  confirmed,
  className,
}: {
  label: string;
  children: ReactNode;
  kind: string;
  status?: string;
  confirmed?: false;
  className?: string;
}) {
  return (
    <div
      data-metric-tile={kind}
      data-commercial-indicator={kind}
      data-indicator-status={status}
      data-availability-confirmed={confirmed === false ? "false" : undefined}
      className={`min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] px-2.5 py-2 ${className ?? ""}`}
    >
      <dt className={`text-[10px] font-medium uppercase leading-4 tracking-wide text-white/45 ${readable}`}>{label}</dt>
      <dd className={`mt-1 ${readable}`}>{children}</dd>
    </div>
  );
}
