/**
 * Routes that must render without an Athena session.
 * The browser-assistant privacy policy is one of them.
 */
export function isPublicAthenaPath(path: string): boolean {
  return (
    path === "/login" ||
    path === "/licensee/login" ||
    path === "/super/login" ||
    path.startsWith("/auth/callback") ||
    path.startsWith("/api/ingestion") ||
    path.startsWith("/api/licensee/origin") ||
    path.startsWith("/_next") ||
    path === "/favicon.ico" ||
    path === "/browser-assistant/privacy" ||
    path.startsWith("/browser-assistant/privacy/")
  );
}
