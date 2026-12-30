"use client";

import { useId, useState, type ReactNode } from "react";
import { Info } from "lucide-react";

import { availabilitySentences } from "@/lib/monitor/commercialLanguage";
import type { CommercialColourAvailability, CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { formatMonitorDateTime } from "@/lib/monitor/monitorDate";
import { popularityUnsupportedCopyForReading } from "@/lib/monitor/worthWatchingSummary";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import {
  monitorFocus,
  monitorInfoHeadingClass,
  monitorInfoIconClass,
  monitorInfoPanelClass,
} from "@/components/monitor/monitorInteraction";

type CommercialCopy = TenantMessages["monitor"]["commercial"];

const readable = "hyphens-none break-normal";

function money(amount: string | null, currency: string | null): string {
  return [amount, currency].filter(Boolean).join(" ");
}

function observedLine(reading: CommercialReading, copy: CommercialCopy, locale: string): string {
  if (!reading.observedAt || reading.evidence === "missing" || reading.evidence === "failed") return "";
  const date = formatMonitorDateTime(reading.observedAt, locale);
  if (!date || date === "Invalid Date") return "";
  return `${copy.observedOn} ${date}`;
}

function priceDelta(current: string | null, prior: string | null): string | null {
  if (current == null || prior == null) return null;
  const next = Number(current);
  const previous = Number(prior);
  if (!Number.isFinite(next) || !Number.isFinite(previous)) return null;
  const delta = next - previous;
  if (delta === 0) return null;
  const text = delta.toFixed(2);
  return delta > 0 ? `+${text}` : text;
}

function rangeChangeLabel(reading: CommercialReading, copy: CommercialCopy): string | null {
  if (reading.assortment.status !== "changed") return null;
  const added = reading.assortment.added ?? 0;
  const removed = reading.assortment.removed ?? 0;
  if (added > 0 && removed > 0) {
    const addedLabel = interpolateTenantMessage(added === 1 ? copy.rangeAddedOne : copy.rangeAddedMany, {
      count: String(added),
    });
    const removedLabel = interpolateTenantMessage(removed === 1 ? copy.rangeRemovedOne : copy.rangeRemovedMany, {
      count: String(removed),
    });
    return `${addedLabel} · ${removedLabel}`;
  }
  if (added > 0) {
    return interpolateTenantMessage(added === 1 ? copy.rangeAddedOne : copy.rangeAddedMany, {
      count: String(added),
    });
  }
  if (removed > 0) {
    return interpolateTenantMessage(removed === 1 ? copy.rangeRemovedOne : copy.rangeRemovedMany, {
      count: String(removed),
    });
  }
  return null;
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

function colourHasName(colour: CommercialColourAvailability): boolean {
  return Boolean(colour.label?.trim());
}

function colourAvailabilityLine(
  colour: CommercialColourAvailability,
  name: string,
  copy: CommercialCopy,
): string | null {
  if (colour.availableOfTotal) {
    return interpolateTenantMessage(copy.colourAvailabilityEstablished, {
      colour: name,
      available: String(colour.availableOfTotal.available),
      total: String(colour.availableOfTotal.total),
    });
  }
  if (colour.observed > 0) {
    return interpolateTenantMessage(copy.colourAvailabilityObserved, {
      colour: name,
      available: String(colour.available),
      unavailable: String(colour.unavailable),
      unknown: String(colour.unknown),
      conflicting: String(colour.conflicting),
    });
  }
  return null;
}

function unnamedColourAggregate(
  colours: readonly CommercialColourAvailability[],
  copy: CommercialCopy,
): string | null {
  if (colours.length === 0) return null;
  if (colours.every((colour) => colour.availableOfTotal != null)) {
    const available = colours.reduce((sum, colour) => sum + (colour.availableOfTotal?.available ?? 0), 0);
    const total = colours.reduce((sum, colour) => sum + (colour.availableOfTotal?.total ?? 0), 0);
    if (total <= 0) return null;
    return interpolateTenantMessage(
      colours.length === 1 ? copy.unnamedColourAvailabilityEstablishedOne : copy.unnamedColourAvailabilityEstablishedMany,
      { available: String(available), total: String(total), count: String(colours.length) },
    );
  }
  if (colours.every((colour) => colour.observed > 0)) {
    const available = colours.reduce((sum, colour) => sum + colour.available, 0);
    const unavailable = colours.reduce((sum, colour) => sum + colour.unavailable, 0);
    const unknown = colours.reduce((sum, colour) => sum + colour.unknown, 0);
    const conflicting = colours.reduce((sum, colour) => sum + colour.conflicting, 0);
    return interpolateTenantMessage(
      colours.length === 1 ? copy.unnamedColourAvailabilityObservedOne : copy.unnamedColourAvailabilityObservedMany,
      {
        count: String(colours.length),
        available: String(available),
        unavailable: String(unavailable),
        unknown: String(unknown),
        conflicting: String(conflicting),
      },
    );
  }
  return null;
}

function productAvailabilityTotal(reading: CommercialReading): { available: number; total: number } | null {
  const availability = reading.availability;
  if (availability.state !== "observed") return null;
  const counts = [availability.available, availability.unavailable, availability.unknown, availability.conflicting];
  if (counts.some((count) => count == null || !Number.isInteger(count) || count < 0)) return null;
  const total = counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);
  if (total <= 0 || availability.available == null) return null;
  return { available: availability.available, total };
}

function unnamedAggregateDuplicatesProductAvailability(
  reading: CommercialReading,
  colours: readonly CommercialColourAvailability[],
): boolean {
  const product = productAvailabilityTotal(reading);
  if (!product || colours.length === 0 || !colours.every((colour) => colour.availableOfTotal != null)) return false;
  const available = colours.reduce((sum, colour) => sum + (colour.availableOfTotal?.available ?? 0), 0);
  const total = colours.reduce((sum, colour) => sum + (colour.availableOfTotal?.total ?? 0), 0);
  return available === product.available && total === product.total;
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
  explanations,
}: {
  reading: CommercialReading;
  copy: CommercialCopy;
  locale: string;
  layout?: "stack" | "row";
  explanations?: TenantMessages["monitor"]["intelligence"]["explanations"];
}) {
  const panelId = useId();
  const [openInfo, setOpenInfo] = useState<string | null>(null);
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
  const hasComparativePriceEvidence =
    reading.price.status === "comparable" || reading.price.status === "incomparable";
  const priceLabel = hasComparativePriceEvidence ? copy.price : copy.currentPrice;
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
  const infoItems = explanations
    ? {
        breadth: { heading: copy.breadth, text: explanations.coloursAndPatterns },
        availability: { heading: copy.availability, text: explanations.productOptions },
        popularity: { heading: copy.popularity, text: explanations.popularityRank },
      }
    : null;
  const openInfoItem = openInfo && infoItems ? infoItems[openInfo as keyof typeof infoItems] : null;
  const toggleInfo = (key: string) => {
    setOpenInfo((current) => (current === key ? null : key));
  };
  return shell(
    <>
      {observed ? (
        <p className={`text-[11px] text-white/55 ${readable}`} data-commercial-observed>
          {observed}
        </p>
      ) : null}
      <dl className="mt-2 grid grid-cols-2 gap-2">
        <Tile
          label={copy.breadth}
          kind="breadth"
          infoLabel={explanations?.moreInformation}
          infoOpen={openInfo === "breadth"}
          infoPanelId={panelId}
          onToggleInfo={infoItems ? () => toggleInfo("breadth") : undefined}
        >
          {reading.breadth.colorCount != null ? (
            <p className="text-2xl font-semibold leading-none tracking-tight text-white" data-breadth-count={reading.breadth.colorCount}>
              {reading.breadth.colorCount}
            </p>
          ) : null}
          {breadth ? <p className="mt-1 text-[11px] leading-4 text-white/70">{breadth}</p> : null}
        </Tile>
        <Tile label={copy.evolution} kind="evolution" status={reading.assortment.status}>
          {rangeChangeLabel(reading, copy) ? (
            <p className="text-sm font-semibold leading-5 tracking-tight text-[#ff6600]" data-assortment-direction="changed" data-variant-evolution="true">
              {rangeChangeLabel(reading, copy)}
            </p>
          ) : null}
          {evolution ? <p className="mt-1 text-[11px] leading-4 text-white/70">{evolution}</p> : null}
        </Tile>
        <Tile
          label={copy.availability}
          kind="availability"
          status={reading.availability.state}
          confirmed={false}
          infoLabel={explanations?.moreInformation}
          infoOpen={openInfo === "availability"}
          infoPanelId={panelId}
          onToggleInfo={infoItems ? () => toggleInfo("availability") : undefined}
        >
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
          <dt className={`text-[10px] font-medium uppercase leading-4 tracking-wide text-white/45 ${readable}`}>
            {explanations ? (
              <CommercialInfoHeading
                heading={copy.popularity}
                infoLabel={explanations.moreInformation}
                open={openInfo === "popularity"}
                panelId={panelId}
                onToggle={() => toggleInfo("popularity")}
              />
            ) : (
              copy.popularity
            )}
          </dt>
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
                  {item.position != null && item.denominator != null ? (
                    <span
                      className="mt-1 block text-white/55"
                      data-popularity-unit={item.granularity === "product_card" ? "product_card" : "color_card"}
                    >
                      {interpolateTenantMessage(
                        item.granularity === "product_card" ? copy.popularityPositionProduct : copy.popularityPosition,
                        {
                          position: String(item.position),
                          denominator: String(item.denominator),
                        },
                      )}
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
        <Tile label={priceLabel} kind="price" status={reading.price.status} className="col-span-2">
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
      {openInfoItem ? (
        <div
          id={panelId}
          data-commercial-info-panel
          className={`mt-2 w-full rounded-2xl ${monitorInfoPanelClass} ${readable}`}
        >
          <p className={monitorInfoHeadingClass}>{openInfoItem.heading}</p>
          <p className="mt-1">{openInfoItem.text}</p>
        </div>
      ) : null}
      {additionalReadings(reading, copy)}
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

function additionalReadings(reading: CommercialReading, copy: CommercialCopy): ReactNode {
  const lines: { key: string; text: string; heading?: string }[] = [];
  const colours = reading.colourEvolution;
  if (colours?.status === "qualified" && colours.added != null && colours.removed != null) {
    if (colours.added > 0 || colours.removed > 0) {
      lines.push({ key: "colour-changes-heading", text: copy.changesToColours, heading: copy.changesToColours });
    }
    if (colours.added > 0) {
      const addedLabels = colours.addedLabels?.filter((label) => label.trim().length > 0) ?? [];
      lines.push({
        key: "colour-added",
        text:
          addedLabels.length === colours.added
            ? interpolateTenantMessage(colours.added === 1 ? copy.coloursAddedNamedOne : copy.coloursAddedNamedMany, {
                labels: addedLabels.join(", "),
              })
            : interpolateTenantMessage(colours.added === 1 ? copy.coloursAddedOne : copy.coloursAddedMany, {
                count: String(colours.added),
              }),
      });
    }
    if (colours.removed > 0) {
      const removedLabels = colours.removedLabels?.filter((label) => label.trim().length > 0) ?? [];
      lines.push({
        key: "colour-removed",
        text:
          removedLabels.length === colours.removed
            ? interpolateTenantMessage(
                colours.removed === 1 ? copy.coloursRemovedNamedOne : copy.coloursRemovedNamedMany,
                { labels: removedLabels.join(", ") },
              )
            : interpolateTenantMessage(colours.removed === 1 ? copy.coloursRemovedOne : copy.coloursRemovedMany, {
                count: String(colours.removed),
              }),
      });
    }
  }
  if (reading.variantBreadth?.established && reading.variantBreadth.count != null) {
    lines.push({
      key: "variant-breadth",
      text: interpolateTenantMessage(
        reading.variantBreadth.count === 1 ? copy.variantBreadthOne : copy.variantBreadthMany,
        { count: String(reading.variantBreadth.count) },
      ),
    });
  }
  const colourReadings = reading.colourAvailability ?? [];
  if (colourReadings.length > 0) {
    lines.push({ key: "colour-availability-heading", text: copy.availabilityByColour, heading: copy.availabilityByColour });
  }
  const namedColours = colourReadings.filter(colourHasName);
  const unnamedColours = colourReadings.filter((colour) => !colourHasName(colour));
  for (const [index, colour] of namedColours.entries()) {
    const text = colourAvailabilityLine(colour, colour.label!.trim(), copy);
    if (text) lines.push({ key: `colour-availability-named-${index}`, text });
  }
  if (unnamedColours.length > 0) {
    const aggregate = unnamedColourAggregate(unnamedColours, copy);
    const hideDuplicateAggregate =
      namedColours.length === 0 && unnamedAggregateDuplicatesProductAvailability(reading, unnamedColours);
    if (aggregate && !hideDuplicateAggregate) {
      lines.push({ key: "colour-availability-unnamed-aggregate", text: aggregate });
    } else if (!aggregate) {
      for (const [index, colour] of unnamedColours.entries()) {
        if (colour.availableOfTotal) {
          lines.push({
            key: `colour-availability-unnamed-${index}`,
            text: interpolateTenantMessage(copy.unnamedColourReadingEstablished, {
              available: String(colour.availableOfTotal.available),
              total: String(colour.availableOfTotal.total),
            }),
          });
        } else if (colour.observed > 0) {
          lines.push({
            key: `colour-availability-unnamed-${index}`,
            text: interpolateTenantMessage(copy.unnamedColourReadingObserved, {
              available: String(colour.available),
              unavailable: String(colour.unavailable),
              unknown: String(colour.unknown),
              conflicting: String(colour.conflicting),
            }),
          });
        }
      }
    }
    lines.push({ key: "colour-availability-unnamed-names", text: copy.colourNamesUnavailable });
  }
  if ((reading.sizeAvailability ?? []).length > 0) {
    lines.push({ key: "size-availability-heading", text: copy.availabilityBySize, heading: copy.availabilityBySize });
  }
  for (const [index, size] of (reading.sizeAvailability ?? []).entries()) {
    if (size.availableOfTotal) {
      lines.push({
        key: `size-availability-${index}`,
        text: interpolateTenantMessage(copy.sizeAvailabilityEstablished, {
          size: size.label,
          available: String(size.availableOfTotal.available),
          total: String(size.availableOfTotal.total),
        }),
      });
    } else if (size.observed > 0) {
      lines.push({
        key: `size-availability-${index}`,
        text: interpolateTenantMessage(copy.sizeAvailabilityObserved, {
          size: size.label,
          available: String(size.available),
          unavailable: String(size.unavailable),
          unknown: String(size.unknown),
          conflicting: String(size.conflicting),
        }),
      });
    }
  }
  const sizes = reading.sizeEvolution;
  if (sizes?.status === "qualified") {
    if (
      (sizes.addedSizes != null && sizes.addedSizes > 0) ||
      (sizes.removedSizes != null && sizes.removedSizes > 0) ||
      (sizes.changedLabels != null && sizes.changedLabels > 0) ||
      (sizes.changedAvailability != null && sizes.changedAvailability > 0)
    ) {
      lines.push({ key: "size-changes-heading", text: copy.changesToSizes, heading: copy.changesToSizes });
    }
    if (sizes.addedSizes != null && sizes.addedSizes > 0) {
      lines.push({
        key: "size-added",
        text: interpolateTenantMessage(sizes.addedSizes === 1 ? copy.sizesAddedOne : copy.sizesAddedMany, {
          count: String(sizes.addedSizes),
        }),
      });
    }
    if (sizes.removedSizes != null && sizes.removedSizes > 0) {
      lines.push({
        key: "size-removed",
        text: interpolateTenantMessage(sizes.removedSizes === 1 ? copy.sizesRemovedOne : copy.sizesRemovedMany, {
          count: String(sizes.removedSizes),
        }),
      });
    }
    if (sizes.changedLabels != null && sizes.changedLabels > 0) {
      lines.push({
        key: "size-label-changed",
        text: interpolateTenantMessage(
          sizes.changedLabels === 1 ? copy.sizeLabelChangedOne : copy.sizeLabelChangedMany,
          { count: String(sizes.changedLabels) },
        ),
      });
    }
    if (sizes.changedAvailability != null && sizes.changedAvailability > 0) {
      lines.push({
        key: "size-availability-changed",
        text: interpolateTenantMessage(
          sizes.changedAvailability === 1 ? copy.sizeAvailabilityChangedOne : copy.sizeAvailabilityChangedMany,
          { count: String(sizes.changedAvailability) },
        ),
      });
    }
  }
  if (reading.variantPersistence?.unavailableCount) {
    const labels = reading.variantPersistence.labels?.filter((label) => label.trim().length > 0) ?? [];
    lines.push({
      key: "variant-persistence",
      text:
        labels.length === reading.variantPersistence.unavailableCount
          ? interpolateTenantMessage(copy.variantPersistenceNamed, { labels: labels.join(", ") })
          : interpolateTenantMessage(
              reading.variantPersistence.unavailableCount === 1
                ? copy.variantPersistenceOne
                : copy.variantPersistenceMany,
              { count: String(reading.variantPersistence.unavailableCount) },
            ),
    });
  }
  if (reading.repeatedAvailabilityCycles?.variantCount) {
    const labels = reading.repeatedAvailabilityCycles.labels?.filter((label) => label.trim().length > 0) ?? [];
    lines.push({
      key: "repeated-cycles",
      text:
        labels.length === reading.repeatedAvailabilityCycles.variantCount
          ? interpolateTenantMessage(copy.repeatedAvailabilityNamed, {
              labels: labels.join(", "),
              observations: String(reading.repeatedAvailabilityCycles.observationCount),
            })
          : interpolateTenantMessage(
              reading.repeatedAvailabilityCycles.variantCount === 1
                ? copy.repeatedAvailabilityOne
                : copy.repeatedAvailabilityMany,
              {
                count: String(reading.repeatedAvailabilityCycles.variantCount),
                observations: String(reading.repeatedAvailabilityCycles.observationCount),
              },
            ),
    });
  }
  if (reading.prominentRankingPersistence?.topQuartile) {
    lines.push({
      key: "rank-persistence",
      text: copy.topQuartilePersistence,
    });
  }
  if (lines.length === 0) return null;
  return (
    <ul className={`mt-2 space-y-1 text-[11px] leading-4 text-white/70 ${readable}`} data-commercial-weak-signals>
      {lines.map((line) => (
        <li
          key={line.key}
          data-commercial-weak-signal={line.key}
          className={line.heading ? "pt-1 text-[10px] font-semibold uppercase tracking-wide text-white/45" : undefined}
        >
          {line.text}
        </li>
      ))}
    </ul>
  );
}

function CommercialInfoHeading({
  heading,
  infoLabel,
  open,
  panelId,
  onToggle,
}: {
  heading: string;
  infoLabel: string;
  open: boolean;
  panelId: string;
  onToggle: () => void;
}) {
  return (
    <span className="flex items-start justify-between gap-2 whitespace-normal">
      <span className="min-w-0 flex-1">{heading}</span>
      <button
        type="button"
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${monitorInfoIconClass} ${monitorFocus}`}
        aria-label={`${heading}. ${infoLabel}`}
        aria-expanded={open}
        aria-controls={panelId}
        data-commercial-info
        data-monitor-info
        onClick={onToggle}
      >
        <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </span>
  );
}

function Tile({
  label,
  children,
  kind,
  status,
  confirmed,
  className,
  infoLabel,
  infoOpen,
  infoPanelId,
  onToggleInfo,
}: {
  label: string;
  children: ReactNode;
  kind: string;
  status?: string;
  confirmed?: false;
  className?: string;
  infoLabel?: string;
  infoOpen?: boolean;
  infoPanelId?: string;
  onToggleInfo?: () => void;
}) {
  return (
    <div
      data-metric-tile={kind}
      data-commercial-indicator={kind}
      data-indicator-status={status}
      data-availability-confirmed={confirmed === false ? "false" : undefined}
      className={`min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] px-2.5 py-2 ${className ?? ""}`}
    >
      <dt className={`text-[10px] font-medium uppercase leading-4 tracking-wide text-white/45 ${readable}`}>
        {infoLabel && infoPanelId && onToggleInfo ? (
          <CommercialInfoHeading
            heading={label}
            infoLabel={infoLabel}
            open={Boolean(infoOpen)}
            panelId={infoPanelId}
            onToggle={onToggleInfo}
          />
        ) : (
          label
        )}
      </dt>
      <dd className={`mt-1 ${readable}`}>{children}</dd>
    </div>
  );
}
