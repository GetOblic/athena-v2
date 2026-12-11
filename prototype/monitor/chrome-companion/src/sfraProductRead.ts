/**
 * Shared SFRA product read for assigned collection.
 * Swatch URLs are taken from the page the retailer already rendered.
 * A missing URL stays null. This module does not invent a product path.
 */

import type { SfraAdvertisedColor } from "@/services/monitor/sfraColorRecovery";
import { MONITOR_LIMITS } from "../../limits";
import { parseSfraProduct, parseSfraSelectedColorVariants } from "../../adapters/sfra";
import { accessBlockReason } from "./access";
import { hasExtractableProduct, toObservation, type FamilyObservation } from "./model";
import { readSfraPatternLabels } from "./patternLabels";

export type AssignedSfraProductRead =
  | { ok: false; error: string }
  | {
      observation: FamilyObservation;
      advertisedColors: SfraAdvertisedColor[];
      pageColorId: string | null;
    };

export function registeredSfraSourceId(retailerHost: string): "bonobo" | "breal" | "cache-cache" | null {
  if (retailerHost === "bonoboplanet.com") return "bonobo";
  if (retailerHost === "breal.net") return "breal";
  if (retailerHost === "cache-cache.fr") return "cache-cache";
  return null;
}

function advertisedColors(parsed: ReturnType<typeof parseSfraProduct>): SfraAdvertisedColor[] {
  const colors: SfraAdvertisedColor[] = [];
  const seen = new Set<string>();
  for (const color of parsed.colors) {
    const id = color.id?.trim() ?? "";
    if (!id || seen.has(id)) continue;
    if (color.name && /^longueur[\s-]*\d+$/i.test(color.name)) continue;
    seen.add(id);
    colors.push({ id, name: color.name ?? id, publicUrl: color.publicUrl });
  }
  return colors;
}

export function readAssignedSfraProduct(html: string, pageUrl: string): AssignedSfraProductRead {
  if (html.length > MONITOR_LIMITS.maxHtmlBytes) {
    return { ok: false, error: "This page is too large to extract." };
  }
  const blocked = accessBlockReason(200, html);
  if (blocked) return { ok: false, error: blocked };
  let parsed: ReturnType<typeof parseSfraProduct>;
  try {
    parsed = parseSfraProduct(html, pageUrl, new Date().toISOString());
  } catch {
    return { ok: false, error: "Extraction is unavailable on this page." };
  }
  if (!hasExtractableProduct(parsed.family)) {
    return { ok: false, error: "Extraction is unavailable on this page." };
  }
  const observation = toObservation(parsed.family, readSfraPatternLabels(html));
  const variants = parseSfraSelectedColorVariants(html);
  if (variants.length > 0) observation.variants = variants;
  const colorIds = [...new Set(variants.map((variant) => variant.colorId).filter((id): id is string => Boolean(id)))];
  return {
    observation,
    advertisedColors: advertisedColors(parsed),
    pageColorId: colorIds.length === 1 ? (colorIds[0] ?? null) : null,
  };
}
