/**
 * Generated-prose language contract.
 * Uses organization language codes. Does not load presentation catalogs.
 * Does not infer language from website, nationality, geography, browser, or cookies.
 */

import {
  isOrganizationLanguage,
  organizationLanguageLabel,
  resolveOrganizationLanguageValue,
  type OrganizationLanguage,
} from "@/services/organizationLanguage";

export type GenerationLanguage = OrganizationLanguage;

export type GenerationLanguageSurface =
  | "internal"
  | "public"
  | "conversation"
  | "blueprint";

const EXPLICIT_CONTENT_LANGUAGE_PATTERN =
  /"(?:content_language|preferred_language|communication_language)"\s*:\s*"([A-Za-z-]{2,12})"/;

const PRESERVE_MACHINE_CONTRACT = [
  "Keep JSON property names, canonical asset identifiers, required English structural headings, enum values, and schema contracts in English.",
  "Preserve brand names, product names, URLs, contact information, and verbatim source quotations in their original form.",
  "Do not translate stored source facts solely to match the output language.",
  "English examples in this prompt do not override this output-language instruction.",
].join("\n");

export function resolveGenerationLanguage(value: unknown): GenerationLanguage {
  return resolveOrganizationLanguageValue(value);
}

export function generationLanguageName(language: GenerationLanguage): string {
  return organizationLanguageLabel(language);
}

/**
 * A supported content_language, preferred_language, or communication_language
 * value already present in authoritative context. Other language fields,
 * including website html language, are ignored.
 */
export function readExplicitContentLanguage(
  context: string | null | undefined,
): GenerationLanguage | null {
  if (!context) return null;
  const match = EXPLICIT_CONTENT_LANGUAGE_PATTERN.exec(context);
  const value = match?.[1];
  if (!value || !isOrganizationLanguage(value)) return null;
  return resolveGenerationLanguage(value);
}

export function explicitGenerationLanguage(
  value: unknown,
): GenerationLanguage | null {
  if (value == null) return null;
  if (typeof value === "string" && !value.trim()) return null;
  if (!isOrganizationLanguage(value)) return null;
  return resolveGenerationLanguage(value);
}

export function buildGenerationLanguageInstruction(input: {
  language: unknown;
  surface?: GenerationLanguageSurface;
  explicitLanguage?: unknown;
}): string {
  const workspace = resolveGenerationLanguage(input.language);
  const workspaceName = generationLanguageName(workspace);
  const explicit = explicitGenerationLanguage(input.explicitLanguage);
  const explicitName = explicit ? generationLanguageName(explicit) : null;
  const surface = input.surface ?? "internal";

  const lines = ["OUTPUT LANGUAGE"];

  if (surface === "conversation") {
    lines.push(`Write human-readable prose in ${workspaceName}.`);
    lines.push(
      "If the authenticated user explicitly requests a different language in the conversation, follow that request for the reply.",
    );
  } else if (surface === "public") {
    if (explicitName) {
      lines.push(
        `An explicit recipient, audience, or business-language requirement is ${explicitName}. Write audience-facing prose in ${explicitName}.`,
      );
    } else {
      lines.push(
        `No explicit recipient, audience, or business-language requirement is set. Write audience-facing prose in ${workspaceName}.`,
      );
    }
  } else if (surface === "blueprint") {
    lines.push(`Write explanatory and analytical prose in ${workspaceName}.`);
    lines.push(
      explicitName
        ? `An explicit recipient, audience, or business-language requirement is ${explicitName}. Write audience-facing production copy in ${explicitName}.`
        : `No explicit recipient, audience, or business-language requirement is set. Write audience-facing production copy in ${workspaceName}.`,
    );
    lines.push(
      "Source website language is metadata only. It does not change the explanatory prose language.",
    );
  } else {
    lines.push(`Write human-readable prose in ${workspaceName}.`);
    lines.push(
      "Source website language is metadata only. It does not change this output language.",
    );
  }

  lines.push("Do not infer a language from nationality or geographic location.");
  lines.push(PRESERVE_MACHINE_CONTRACT);
  return lines.join("\n");
}

export function withGenerationLanguage(
  prompt: string,
  input: {
    language: unknown;
    surface?: GenerationLanguageSurface;
    explicitLanguage?: unknown;
  },
): string {
  const instruction = buildGenerationLanguageInstruction(input);
  const body = prompt.trim();
  if (!body) return instruction;
  if (body.startsWith(instruction)) return body;
  return `${instruction}\n\n${body}`;
}

export function appendGenerationLanguageToSystemPrompt(
  systemPrompt: string,
  input: {
    language: unknown;
    surface?: GenerationLanguageSurface;
    explicitLanguage?: unknown;
  },
): string {
  return withGenerationLanguage(systemPrompt, {
    ...input,
    surface: input.surface ?? "conversation",
  });
}
