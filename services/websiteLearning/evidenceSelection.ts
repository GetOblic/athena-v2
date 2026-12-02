/**
 * Language-agnostic evidence selection for Deep Scrape.
 * Collapses repeated tokens and tiles, then keeps the opening, the most
 * specific middle facts, and the ending inside an existing character budget.
 * No industry word lists and no model call.
 */

const MAX_PHRASE_TOKENS = 12;
const LONG_SEGMENT_CHARS = 320;
const SHORT_LABEL_TOKENS = 4;
const SHORT_LABEL_CHARS = 48;
const MIN_PACK_CHARS = 40;

function sameToken(left: string, right: string): boolean {
  return left.localeCompare(right, undefined, { sensitivity: "accent" }) === 0;
}

function phraseRepeats(tokens: string[], start: number, size: number, reps: number): boolean {
  const origin = start + reps * size;
  if (origin + size > tokens.length) return false;
  for (let offset = 0; offset < size; offset += 1) {
    if (!sameToken(tokens[start + offset]!, tokens[origin + offset]!)) return false;
  }
  return true;
}

function collapseRepeatedTokens(tokens: string[]): string[] {
  const once: string[] = [];
  for (const token of tokens) {
    const previous = once[once.length - 1];
    if (previous && sameToken(previous, token)) continue;
    once.push(token);
  }

  let current = once;
  let changed = true;
  while (changed) {
    changed = false;
    const next: string[] = [];
    let index = 0;
    while (index < current.length) {
      let folded = false;
      const maxSize = Math.min(
        MAX_PHRASE_TOKENS,
        Math.floor((current.length - index) / 2),
      );
      for (let size = maxSize; size >= 2; size -= 1) {
        if (!phraseRepeats(current, index, size, 1)) continue;
        let reps = 2;
        while (phraseRepeats(current, index, size, reps)) reps += 1;
        next.push(...current.slice(index, index + size));
        index += reps * size;
        folded = true;
        changed = true;
        break;
      }
      if (!folded) {
        next.push(current[index]!);
        index += 1;
      }
    }
    current = next;
  }
  return current;
}

function prepareEvidence(text: string): string {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return "";
  return collapseRepeatedTokens(tokens).join(" ");
}

function splitEvidenceSegments(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const segments: string[] = [];
  for (const part of parts) {
    if (part.length <= LONG_SEGMENT_CHARS) {
      segments.push(part);
      continue;
    }
    const words = part.split(/\s+/);
    let buffer: string[] = [];
    let length = 0;
    for (const word of words) {
      const nextLength = length + word.length + (buffer.length ? 1 : 0);
      if (buffer.length > 0 && nextLength > LONG_SEGMENT_CHARS) {
        segments.push(buffer.join(" "));
        buffer = [];
        length = 0;
      }
      buffer.push(word);
      length += word.length + (buffer.length > 1 ? 1 : 0);
    }
    if (buffer.length > 0) segments.push(buffer.join(" "));
  }
  return segments;
}

function segmentKey(segment: string): string {
  return segment.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

function isShortLabel(segment: string): boolean {
  const tokens = segment.split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.length <= SHORT_LABEL_TOKENS && segment.length <= SHORT_LABEL_CHARS;
}

function dedupeSegments(segments: string[]): string[] {
  const seenExact = new Set<string>();
  const labelCounts = new Map<string, number>();
  for (const segment of segments) {
    if (!isShortLabel(segment)) continue;
    const key = segmentKey(segment);
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
  }
  const repeatedLabels = new Set(
    [...labelCounts.entries()].filter(([, count]) => count >= 3).map(([key]) => key),
  );
  const seenLabels = new Set<string>();
  const kept: string[] = [];
  for (const segment of segments) {
    const key = segmentKey(segment);
    if (seenExact.has(key)) continue;
    seenExact.add(key);
    if (repeatedLabels.has(key)) {
      if (seenLabels.has(key)) continue;
      seenLabels.add(key);
    }
    kept.push(segment);
  }
  return kept;
}

function evidenceTokens(segment: string): string[] {
  return segment.toLocaleLowerCase().match(/\p{L}[\p{L}\p{N}'’-]*/gu) ?? [];
}

function suffixWithin(segment: string, budget: number): string {
  if (budget <= 0) return "";
  if (segment.length <= budget) return segment;
  const slice = segment.slice(segment.length - budget);
  const space = slice.indexOf(" ");
  const trimmed = (space >= 0 && space < slice.length - 1 ? slice.slice(space + 1) : slice).trim();
  return trimmed.slice(0, budget);
}

function prefixWithin(segment: string, budget: number): string {
  if (budget <= 0) return "";
  if (segment.length <= budget) return segment;
  const slice = segment.slice(0, budget);
  const space = slice.lastIndexOf(" ");
  const trimmed = (space > 0 ? slice.slice(0, space) : slice).trim();
  return trimmed.slice(0, budget);
}

function boundParts(head: string, middle: string, tail: string, maxChars: number): string {
  const parts = [head, middle, tail].map((part) => part.trim()).filter(Boolean);
  let combined = parts.join(" ");
  if (combined.length <= maxChars) return combined;

  const tailPart = tail.trim();
  if (tailPart.length >= maxChars) return suffixWithin(tailPart, maxChars);
  const roomForHead = maxChars - tailPart.length - (tailPart ? 1 : 0);
  const headPart = prefixWithin(head.trim(), Math.max(0, roomForHead));
  const used = headPart.length + (headPart && tailPart ? 1 : 0) + tailPart.length;
  const middleRoom = maxChars - used - (headPart || tailPart ? 1 : 0);
  const middlePart = prefixWithin(middle.trim(), Math.max(0, middleRoom));
  combined = [headPart, middlePart, tailPart].filter(Boolean).join(" ");
  return combined.length <= maxChars ? combined : combined.slice(0, maxChars).trim();
}

function packSegments(segments: string[], maxChars: number): string {
  if (maxChars < MIN_PACK_CHARS) return suffixWithin(segments.join(" "), maxChars);

  const usable = Math.max(0, maxChars - 2);
  const headBudget = Math.floor(usable * 0.5);
  const tailBudget = Math.floor(usable * 0.3);
  const middleBudget = usable - headBudget - tailBudget;

  const head: string[] = [];
  let headLength = 0;
  let headCount = 0;
  for (const segment of segments) {
    const addition = segment.length + (head.length > 0 ? 1 : 0);
    if (headLength + addition > headBudget) break;
    head.push(segment);
    headLength += addition;
    headCount += 1;
  }
  if (head.length === 0 && segments[0] && headBudget > 0) {
    const partial = prefixWithin(segments[0], headBudget);
    if (partial) {
      head.push(partial);
      headLength = partial.length;
      headCount = 1;
    }
  }

  const tail: string[] = [];
  let tailLength = 0;
  let tailStart = segments.length;
  for (let index = segments.length - 1; index >= headCount; index -= 1) {
    const segment = segments[index]!;
    const addition = segment.length + (tail.length > 0 ? 1 : 0);
    if (tailLength + addition > tailBudget) {
      if (tail.length === 0) {
        const partial = suffixWithin(segment, tailBudget);
        if (partial) {
          tail.push(partial);
          tailLength = partial.length;
          tailStart = index + 1;
        }
      }
      break;
    }
    tail.push(segment);
    tailLength += addition;
    tailStart = index;
  }
  tail.reverse();

  const lastSegment = segments[segments.length - 1] ?? "";
  const endingProbe = lastSegment.slice(Math.max(0, lastSegment.length - 48));
  const alreadyKept = `${head.join(" ")} ${tail.join(" ")}`;
  if (
    tail.length === 0 &&
    endingProbe &&
    !alreadyKept.includes(endingProbe) &&
    tailBudget > 0
  ) {
    const partial = suffixWithin(lastSegment, tailBudget);
    if (partial) {
      tail.push(partial);
      tailStart = Math.max(headCount, segments.length - 1);
    }
  }

  const seen = new Set<string>();
  for (const segment of [...head, ...tail]) {
    for (const token of evidenceTokens(segment)) seen.add(token);
  }

  const ranked: Array<{ index: number; segment: string; score: number }> = [];
  for (let index = headCount; index < tailStart; index += 1) {
    const segment = segments[index]!;
    const words = evidenceTokens(segment);
    let novel = 0;
    for (const word of words) {
      if (!seen.has(word)) novel += 1;
    }
    const specification = /\d/.test(segment) ? 3 : 0;
    const contact = /@/.test(segment) ? 3 : 0;
    const score = novel + specification + contact;
    if (score > 0) ranked.push({ index, segment, score });
  }
  ranked.sort((left, right) => right.score - left.score || left.index - right.index);

  const middle: Array<{ index: number; segment: string }> = [];
  let middleLength = 0;
  for (const candidate of ranked) {
    const addition = candidate.segment.length + (middleLength > 0 ? 1 : 0);
    if (middleLength + addition > middleBudget) continue;
    middle.push(candidate);
    middleLength += addition;
    for (const token of evidenceTokens(candidate.segment)) seen.add(token);
  }
  middle.sort((left, right) => left.index - right.index);

  return boundParts(
    head.join(" "),
    middle.map((item) => item.segment).join(" "),
    tail.join(" "),
    maxChars,
  );
}

/**
 * Reduce repeated tiles and keep opening, specific, and ending evidence
 * inside maxChars. Text that already fits is returned with repeats collapsed.
 */
export function selectEvidenceText(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  const trimmed = text.trim();
  if (!trimmed) return "";
  const prepared = prepareEvidence(trimmed);
  const segments = dedupeSegments(splitEvidenceSegments(prepared));
  if (segments.length === 0) return "";
  const joined = segments.join(" ");
  if (joined.length <= maxChars) return joined;
  const packed = packSegments(segments, maxChars);
  return packed.length <= maxChars ? packed : packed.slice(0, maxChars).trim();
}

export function fitLabeledEvidence(
  sections: Array<{ label: string; body: string }>,
  maxChars: number,
): string {
  const cleaned = sections
    .map((section) => ({ label: section.label.trim(), body: section.body.trim() }))
    .filter((section) => section.label && section.body);
  if (cleaned.length === 0 || maxChars <= 0) return "";

  const rendered = cleaned.map((section) => `${section.label}:\n${section.body}`);
  const joined = rendered.join("\n\n");
  if (joined.length <= maxChars) return joined;

  const separatorCost = Math.max(0, cleaned.length - 1) * 2;
  const labelCost = cleaned.reduce((sum, section) => sum + section.label.length + 2, 0);
  const bodyBudget = Math.max(0, maxChars - separatorCost - labelCost);
  const floor = Math.floor(bodyBudget / cleaned.length);
  const selected = cleaned.map((section) =>
    section.body.length <= floor ? section.body : selectEvidenceText(section.body, floor),
  );

  let leftover = bodyBudget - selected.reduce((sum, body) => sum + body.length, 0);
  const expandable = cleaned
    .map((section, index) => ({
      index,
      remaining: section.body.length - selected[index]!.length,
    }))
    .filter((item) => item.remaining > 0)
    .sort((left, right) => right.remaining - left.remaining);

  for (const item of expandable) {
    if (leftover <= 0) break;
    const body = cleaned[item.index]!.body;
    const nextBudget = selected[item.index]!.length + leftover;
    const next =
      body.length <= nextBudget ? body : selectEvidenceText(body, nextBudget);
    const growth = next.length - selected[item.index]!.length;
    if (growth <= 0) continue;
    selected[item.index] = next;
    leftover -= growth;
  }

  let packed = cleaned
    .map((section, index) => `${section.label}:\n${selected[index]}`)
    .join("\n\n");
  if (packed.length <= maxChars) return packed;

  const overflow = packed.length - maxChars;
  let longest = 0;
  for (let index = 1; index < selected.length; index += 1) {
    if (selected[index]!.length > selected[longest]!.length) longest = index;
  }
  const shrunkBudget = Math.max(0, selected[longest]!.length - overflow - 1);
  selected[longest] = selectEvidenceText(cleaned[longest]!.body, shrunkBudget);
  packed = cleaned
    .map((section, index) => `${section.label}:\n${selected[index]}`)
    .join("\n\n");
  return packed.length <= maxChars ? packed : packed.slice(0, maxChars).trim();
}
