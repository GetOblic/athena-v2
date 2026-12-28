"use client";

import {
  cataloguePositionHasDisclosure,
  type CustomerCataloguePositionReading,
} from "@/lib/monitor/cataloguePosition";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

export type CataloguePositionPresentationCopy = TenantMessages["monitor"]["intelligence"]["catalogue"];

function positionLabel(
  position: number,
  denominator: number | null,
  copy: CataloguePositionPresentationCopy,
): string {
  if (denominator != null) {
    return interpolateTenantMessage(copy.positionOf, {
      position: String(position),
      denominator: String(denominator),
    });
  }
  return interpolateTenantMessage(copy.positionOnly, { position: String(position) });
}

export function CataloguePositionIndicators({
  reading,
  copy,
}: {
  reading: CustomerCataloguePositionReading;
  copy: CataloguePositionPresentationCopy;
}) {
  if (!cataloguePositionHasDisclosure(reading)) return null;
  return (
    <details className="rounded-2xl border border-white/10 px-3 py-2 text-xs text-white/60" data-catalogue-position>
      <summary className="cursor-pointer text-white/70">{copy.details}</summary>
      <ul className="mt-2 space-y-1">
        {reading.positions.map((item) => (
          <li
            key={`${item.scopeKey}:${item.observedAt}`}
            data-catalogue-scope={item.scopeKey}
            data-catalogue-rank={item.position}
            data-catalogue-denominator={item.denominator ?? ""}
          >
            {copy.defaultPosition}: {positionLabel(item.position, item.denominator, copy)}
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-[11px] leading-4 text-white/45">{copy.qualification}</p>
    </details>
  );
}
