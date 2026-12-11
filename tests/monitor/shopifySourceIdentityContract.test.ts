/**
 * SOURCE CONTRACT ONLY.
 * Reads the Shopify identity migration as text.
 * Does not open a PostgreSQL connection, apply SQL, or create source rows.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const ROOT = process.cwd();
const ORIGINAL_NAME = "20261124000001_create_athena_monitors.sql";
const MIGRATION_NAME = "20261211011000_extend_athena_monitor_sources_identity.sql";
const ORIGINAL_SHA256 = "6a4865a833a5f62f95ba1bb5d5feafc9fb0105dd29ff705341f152c99b8d6529";

const PRESERVED_PREDICATES = [
  "registered_source_id ~ '^[a-z0-9-]{1,64}$'",
  "adapter_id = platform",
  "char_length(adapter_version) between 1 and 32",
] as const;

const IDENTITY_CASES = [
  ["solusquare", "solusquare", true],
  ["sfra", "sfra", true],
  ["shopify", "shopify", true],
  ["shopify", "sfra", false],
  ["sfra", "shopify", false],
  ["unknown", "unknown", false],
] as const;

function read(name: string): string {
  return readFileSync(join(ROOT, "supabase/migrations", name), "utf8");
}

function checkBody(sql: string, marker: string): string {
  const at = sql.indexOf(marker);
  assert.notEqual(at, -1, marker);
  const checkAt = sql.indexOf("check (", at);
  assert.notEqual(checkAt, -1, "check");
  const open = sql.indexOf("(", checkAt);
  let depth = 0;
  for (let index = open; index < sql.length; index += 1) {
    const character = sql[index];
    if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return sql.slice(open + 1, index).trim();
    }
  }
  throw new Error(`unclosed check body after ${marker}`);
}

function normalize(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

function quotedPlatforms(body: string): string[] {
  return [...body.matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1] ?? "");
}

function identityAllows(body: string, platform: string, adapterId: string): boolean {
  assert.match(body, /adapter_id = platform/);
  return quotedPlatforms(body).includes(platform) && adapterId === platform;
}

describe("Shopify source identity contract — not a PostgreSQL runtime test", () => {
  const original = read(ORIGINAL_NAME);
  const migration = read(MIGRATION_NAME);
  const originalBody = checkBody(original, "constraint athena_monitor_sources_identity_chk check (");
  const replacementBody = checkBody(migration, "add constraint athena_monitor_sources_identity_chk");

  it("keeps the original migration and every existing identity predicate", () => {
    assert.equal(createHash("sha256").update(original).digest("hex"), ORIGINAL_SHA256);
    assert.equal(
      normalize(replacementBody),
      normalize(originalBody).replace(
        "platform in ('solusquare', 'sfra')",
        "platform in ('solusquare', 'sfra', 'shopify')",
      ),
    );
    for (const predicate of PRESERVED_PREDICATES) {
      assert.ok(originalBody.includes(predicate), predicate);
      assert.ok(replacementBody.includes(predicate), predicate);
    }
    assert.deepEqual(quotedPlatforms(originalBody), ["solusquare", "sfra"]);
    assert.deepEqual(quotedPlatforms(replacementBody), ["solusquare", "sfra", "shopify"]);
    assert.match(original, /constraint athena_monitor_sources_host_chk check/);
    assert.match(original, /constraint athena_monitor_sources_config_chk check/);
    assert.match(original, /normalized_host text not null/);
    assert.match(original, /platform text not null/);
    assert.match(original, /adapter_id text not null/);
    assert.match(original, /extraction_config jsonb not null/);
    assert.doesNotMatch(migration, /athena_monitor_sources_host_chk/);
    assert.doesNotMatch(migration, /athena_monitor_sources_config_chk/);
    assert.doesNotMatch(migration, /athena_monitor_sources_status_chk/);
    assert.doesNotMatch(migration, /\balter column\b/i);
  });

  it("accepts matching platform identities and rejects mismatched or unknown pairs", () => {
    for (const [platform, adapterId, expected] of IDENTITY_CASES) {
      assert.equal(
        identityAllows(replacementBody, platform, adapterId),
        expected,
        `${platform}/${adapterId}`,
      );
    }
    assert.equal(identityAllows(originalBody, "shopify", "shopify"), false);
    assert.equal(identityAllows(originalBody, "solusquare", "solusquare"), true);
    assert.equal(identityAllows(originalBody, "sfra", "sfra"), true);
  });

  it("replaces only the identity check inside one validating transaction", () => {
    assert.match(migration, /^begin;/m);
    assert.match(migration, /^commit;$/m);
    assert.match(migration, /set local lock_timeout = '5s';/);
    assert.match(migration, /set local statement_timeout = '15s';/);
    assert.match(migration, /lock table public\.athena_monitor_sources in access exclusive mode;/);
    assert.match(migration, /convalidated/);
    assert.match(migration, /unexpected token/);
    assert.doesNotMatch(migration, /\bnot\s+valid\b/i);
    assert.deepEqual(
      [...migration.matchAll(/\bdrop constraint\s+([a-z_]+)/gi)].map((match) => match[1]),
      ["athena_monitor_sources_identity_chk"],
    );
    assert.deepEqual(
      [...migration.matchAll(/\badd constraint\s+([a-z_]+)/gi)].map((match) => match[1]),
      ["athena_monitor_sources_identity_chk"],
    );
    assert.deepEqual(
      [...migration.matchAll(/\balter table\s+((?:public\.)?[a-z_]+)/gi)].map((match) => match[1]),
      ["public.athena_monitor_sources", "public.athena_monitor_sources"],
    );
    assert.doesNotMatch(migration, /\b(insert|update|delete|truncate|grant|revoke)\b/i);
    assert.doesNotMatch(migration, /\bcreate\s+(table|policy|function|role)\b/i);
    assert.doesNotMatch(migration, /\benable\s+row\s+level\s+security\b/i);
    assert.doesNotMatch(migration, /postgres:\/\//i);
    assert.match(migration, /Do not apply this file to production from application code/i);
  });
});
