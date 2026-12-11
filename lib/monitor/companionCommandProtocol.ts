/**
 * Canonical companion protocol identity.
 * The Monitor application and the Browser Assistant both use these values.
 * Command envelopes, validation, and retailer rules remain in the assistant.
 */

export const COMPANION_VERSION = "0.4.2";
export const COMPANION_PROTOCOL_VERSION = 1;
/**
 * 0.4.0 remains eligible. 0.4.1 adds optional evidence fields.
 * 0.4.2 uses the same command envelope and may report browser acquisition
 * counts. Older clients omit that object.
 */
export const ACCEPTED_COMPANION_VERSIONS = ["0.4.0", "0.4.1", "0.4.2"] as const;

export function companionVersionAccepted(version: string | null | undefined): boolean {
  return typeof version === "string" && (ACCEPTED_COMPANION_VERSIONS as readonly string[]).includes(version);
}
