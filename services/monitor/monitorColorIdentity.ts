/**
 * Server-side color identity for companion observations.
 * Distinct retailer color ids stay distinct when their labels repeat.
 * Size, length, and duplicate ids do not increase the variation count.
 * The client-supplied count is not used.
 */

import { MonitorOperationError } from "@/services/monitor/monitorErrors";

export type ResolvedColorIdentity = {
  colorPatternIds: string[];
  colorPatternNames: string[];
  distinctVariationCount: number | null;
  repeatedLabels: string[];
};

function invalid(message: string): never {
  throw new MonitorOperationError("INVALID_OBSERVATION", message);
}

function textList(value: unknown, label: string): string[] {
  if (value == null) return [];
  if (!Array.isArray(value)) invalid(`${label} is invalid.`);
  if (value.length > 100) invalid(`${label} exceeds the bound.`);
  return value.map((item) => {
    if (typeof item !== "string") invalid(`${label} is invalid.`);
    const text = item.trim();
    if (!text || text.length > 80) invalid(`${label} is invalid.`);
    if (/<\/?[a-z][\s\S]*>/i.test(text)) invalid(`${label} cannot contain markup.`);
    return text;
  });
}

export function resolveColorIdentity(input: {
  colorPatternIds: unknown;
  colorPatternNames: unknown;
  sizes?: unknown;
  lengths?: unknown;
}): ResolvedColorIdentity {
  const ids = textList(input.colorPatternIds, "Color identifier");
  const names = textList(input.colorPatternNames, "Color name");
  textList(input.sizes, "Size");
  textList(input.lengths, "Length");
  if (names.length > ids.length) invalid("Color name is invalid.");

  const keptIds: string[] = [];
  const keptNames: string[] = [];
  const seenIds = new Set<string>();
  const labelsByKey = new Map<string, number>();
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    const name = names[index]?.trim();
    if (!name) invalid("Color name is invalid.");
    keptIds.push(id);
    keptNames.push(name);
    const key = name.toLocaleLowerCase();
    labelsByKey.set(key, (labelsByKey.get(key) ?? 0) + 1);
  }

  const repeatedLabels = keptNames.filter((name, index) => {
    const key = name.toLocaleLowerCase();
    const count = labelsByKey.get(key) ?? 0;
    return count > 1 && keptNames.findIndex((item) => item.toLocaleLowerCase() === key) === index;
  });

  return {
    colorPatternIds: keptIds,
    colorPatternNames: keptNames,
    distinctVariationCount: keptIds.length > 0 ? keptIds.length : null,
    repeatedLabels,
  };
}
