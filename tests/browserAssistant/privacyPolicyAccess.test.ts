import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { privacyPolicyCopy, privacyPolicyLanguage } from "../../lib/browserAssistant/privacyPolicyCopy";
import { isPublicAthenaPath } from "../../lib/supabase/publicPaths";
import { resolvePrivilegedUxMarkerGate } from "../../lib/supabase/privilegedUxMarkerGates";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";

const ROOT = process.cwd();

describe("browser assistant privacy policy access", () => {
  it("allows the policy without a session and keeps product routes gated", () => {
    assert.equal(isPublicAthenaPath("/browser-assistant/privacy"), true);
    assert.equal(isPublicAthenaPath("/browser-assistant/privacy/"), true);
    assert.equal(isPublicAthenaPath("/monitor"), false);
    assert.equal(isPublicAthenaPath("/login"), true);
  });

  it("does not redirect a privileged session away from the public policy", () => {
    const result = resolvePrivilegedUxMarkerGate({
      path: "/browser-assistant/privacy",
      isPublicPath: isPublicAthenaPath("/browser-assistant/privacy"),
      isApiPath: false,
      isSuperPath: false,
      isLicenseePath: false,
      hasSuperMarker: true,
      hasMasterMarker: false,
      hasOriginCookie: false,
    });
    assert.equal(result.kind, "next");
  });

  it("wires the middleware exemption and does not import the extension prototype", () => {
    const middleware = readFileSync(join(ROOT, "lib/supabase/middleware.ts"), "utf8");
    const page = readFileSync(join(ROOT, "app/browser-assistant/privacy/page.tsx"), "utf8");
    assert.match(middleware, /isPublicAthenaPath\(path\)/);
    assert.equal(page.includes("prototype/monitor"), false);
    assert.equal(page.includes("chrome-companion"), false);
  });

  it("publishes the same sections in every organization language", () => {
    const english = privacyPolicyCopy("en");
    assert.equal(privacyPolicyLanguage("nope"), "en");
    for (const language of ORGANIZATION_LANGUAGES) {
      const copy = privacyPolicyCopy(language);
      assert.equal(copy.language, language);
      assert.deepEqual(
        copy.sections.map((section) => section.id),
        english.sections.map((section) => section.id),
      );
      assert.deepEqual(
        copy.sections.map((section) => section.paragraphs.length),
        english.sections.map((section) => section.paragraphs.length),
      );
      const text = [
        ...copy.sections.flatMap((section) => section.paragraphs),
        ...copy.operatorParagraphs,
      ].join(" ");
      assert.match(text, /Cloudways/);
      assert.match(text, /Supabase/);
      assert.match(text, /GetOblic Inc/);
      assert.match(text, /support@getoblic\.com/);
      assert.doesNotMatch(text, /\b\d+\s+(days|jours|días|giorni|Tage|dias)\b/i);
    }

    const englishText = english.sections.flatMap((section) => section.paragraphs).join(" ");
    assert.match(englishText, /account identifier/);
    assert.match(englishText, /workspace identifier/);
    assert.match(englishText, /time of that observation/);
    assert.match(englishText, /does not sell/);
    assert.match(englishText, /Limited Use requirements/);
  });
});
