/**
 * A reloaded or removed extension invalidates the page's content-script context.
 * A sleeping Manifest V3 service worker is not that condition.
 */

export function extensionContextMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "";
}

export function isExtensionContextInvalidated(error: unknown): boolean {
  return /extension context invalidated/i.test(extensionContextMessage(error));
}
