/**
 * GATE M11.6D Super Admin Monitor Intelligence presentation.
 * Display formatting, hierarchy, and identifier-preserving filters.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  formatSuperAdminMonitorCapability,
  formatSuperAdminMonitorCount,
  formatSuperAdminMonitorParticipation,
  formatSuperAdminMonitorPercent,
  formatSuperAdminMonitorStatus,
  formatSuperAdminMonitorUtcDateTime,
} from "../../lib/superAdmin/superAdminMonitorIntelligencePresentation";

const ROOT = process.cwd();

function read(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

describe("GATE M11.6D Super Admin Monitor Intelligence presentation", () => {
  it("formats UTC timestamps, capability labels, statuses, and participation without changing values", () => {
    assert.equal(
      formatSuperAdminMonitorUtcDateTime("2026-12-30T22:22:00.000Z"),
      "30 Dec 2026, 22:22 UTC",
    );
    assert.equal(formatSuperAdminMonitorUtcDateTime(null), "Unavailable");
    assert.equal(formatSuperAdminMonitorUtcDateTime(null, "None"), "None");
    assert.equal(formatSuperAdminMonitorCapability("BESTSELLER_INTELLIGENCE"), "Bestseller Intelligence");
    assert.equal(formatSuperAdminMonitorCapability(null), "Unavailable");
    assert.equal(formatSuperAdminMonitorStatus("completed"), "Completed");
    assert.equal(formatSuperAdminMonitorStatus("partial"), "Partial");
    assert.equal(formatSuperAdminMonitorStatus("unknown"), "Unknown");
    assert.equal(formatSuperAdminMonitorStatus(null), "Unknown");
    assert.equal(formatSuperAdminMonitorPercent(0.025, null), "2.5%");
    assert.equal(formatSuperAdminMonitorPercent(null, "No feedback"), "No feedback");
    assert.deepEqual(
      formatSuperAdminMonitorParticipation({ numerator: 1, denominator: 40, rate: 0.025 }),
      { value: "2.5%", detail: "1 of 40 eligible analyses" },
    );
    assert.deepEqual(
      formatSuperAdminMonitorParticipation({ numerator: 0, denominator: 0, rate: null }),
      { value: "Unavailable", detail: "0 of 0 eligible analyses" },
    );
    assert.equal(formatSuperAdminMonitorCount(1, "feedback record", "feedback records"), "1 feedback record");
    assert.equal(formatSuperAdminMonitorCount(2, "feedback record", "feedback records"), "2 feedback records");
  });

  it("keeps overview metrics, identifier filters, pagination, and inspect analysis", () => {
    const section = read("components/superAdmin/SuperAdminMonitorIntelligenceSection.tsx");
    assert.match(section, /From \(UTC\)/);
    assert.match(section, /To \(UTC, exclusive\)/);
    assert.match(section, /00:00 UTC on the From date/);
    assert.match(section, /Current inventory/);
    assert.match(section, /organizationsWithMonitors/);
    assert.match(section, /configuredMonitors/);
    assert.match(section, /organizationsWithMonitorsButNoCompletedAnalysis/);
    assert.match(section, /organizationsWithAnalysisActivity/);
    assert.match(section, /overview\.analysis\.completed/);
    assert.match(section, /overview\.analysis\.partial/);
    assert.match(section, /overview\.analysis\.failed/);
    assert.match(section, /overview\.analysis\.blocked/);
    assert.match(section, /overview\.analysis\.cancelled/);
    assert.match(section, /ParticipationMetric/);
    assert.match(section, /organizationId=\$\{encodeURIComponent\(organizationId\)\}/);
    assert.match(section, /monitorId=\$\{encodeURIComponent\(monitorId\)\}/);
    assert.match(section, /pageSize=25/);
    assert.match(section, /Inspect analysis/);
    assert.match(section, /whitespace-pre-wrap/);
    assert.match(section, /data-feedback-comment/);
    assert.match(section, /ThumbsUp/);
    assert.match(section, /ThumbsDown/);
    assert.match(section, /Never analyzed/);
    assert.match(section, /does not impersonate the customer/);
    assert.doesNotMatch(section, /dangerouslySetInnerHTML/);
    assert.doesNotMatch(section, /Inclusive UTC start|Exclusive UTC end/);
    assert.doesNotMatch(section, /<option[^>]*>\{row\.organizationName\}/);
  });

  it("keeps account users, monitor creators, and technical identifiers available", () => {
    const section = read("components/superAdmin/SuperAdminMonitorIntelligenceSection.tsx");
    assert.match(section, /row\.organizationName/);
    assert.match(section, /associatedUsers/);
    assert.match(section, /Creator: \{monitor\.creatorLabel\}/);
    assert.match(section, /Organization identifier/);
    assert.match(section, /Monitor identifier/);
    assert.match(section, /Recorded creator/);
    assert.match(section, /Intelligence capability/);
    assert.match(section, /Latest analysis date/);
    assert.match(read("lib/superAdmin/superAdminMonitorIntelligencePresentation.ts"), /time UTC|UTC/);
    assert.doesNotMatch(
      read("services/superAdmin/superAdminMonitorIntelligence.ts"),
      /formatSuperAdminMonitorUtcDateTime/,
    );
    assert.doesNotMatch(read("app/api/super/monitor/overview/route.ts"), /From \(UTC\)/);
  });
});
