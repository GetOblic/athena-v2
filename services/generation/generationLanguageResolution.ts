/**
 * Loads the target organization's language for a durable or interactive request.
 * Callers pass an organization id already authorized for that request.
 */

import {
  resolveGenerationLanguage,
  type GenerationLanguage,
} from "@/services/generation/generationLanguage";
import { resolveOrganizationLanguage } from "@/services/organizationService";

export async function resolveGenerationLanguageForOrganization(
  organizationId: string,
): Promise<GenerationLanguage> {
  const id = organizationId.trim();
  if (!id) return resolveGenerationLanguage(undefined);
  return resolveGenerationLanguage(await resolveOrganizationLanguage(id));
}
