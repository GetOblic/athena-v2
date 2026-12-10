import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";

import { COMPANION_PROTOCOL_VERSION, COMPANION_VERSION } from "../../lib/monitor/companionCommandProtocol";
import {
  COMPANION_PROTOCOL_VERSION as ASSISTANT_PROTOCOL_VERSION,
  COMPANION_VERSION as ASSISTANT_VERSION,
} from "../../prototype/monitor/chrome-companion/src/commandProtocol";

const ROOT = process.cwd();
const RUNTIME_ROOTS = ["app", "components", "lib", "services"];
const IMPORT_PATTERN =
  /(?:import|export)\s*(?:type\s*)?(?:[^"'`]*?\sfrom\s*)?["'`]([^"'`]+)["'`]|import\s*\(\s*["'`]([^"'`]+)["'`]\)|require\s*\(\s*["'`]([^"'`]+)["'`]\)/g;

function runtimeSourceFiles(): string[] {
  const files: string[] = [];
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry);
      const stat = statSync(path);
      if (stat.isDirectory()) {
        if (entry === "node_modules" || entry === ".next") continue;
        visit(path);
        continue;
      }
      if (entry.endsWith(".ts") || entry.endsWith(".tsx")) files.push(path);
    }
  };
  for (const root of RUNTIME_ROOTS) visit(join(ROOT, root));
  return files;
}

function importedSpecifiers(source: string): string[] {
  return [...source.matchAll(IMPORT_PATTERN)].map((match) => match[1] || match[2] || match[3] || "");
}

describe("Monitor production runtime boundary", () => {
  it("keeps one protocol identity for the application and the Browser Assistant", () => {
    assert.equal(COMPANION_VERSION, "0.4.1");
    assert.equal(COMPANION_PROTOCOL_VERSION, 1);
    assert.equal(ASSISTANT_VERSION, COMPANION_VERSION);
    assert.equal(ASSISTANT_PROTOCOL_VERSION, COMPANION_PROTOCOL_VERSION);
    const assistant = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/commandProtocol.ts"), "utf8");
    assert.match(assistant, /from ["']\.\.\/\.\.\/\.\.\/\.\.\/lib\/monitor\/companionCommandProtocol["']/);
    assert.doesNotMatch(assistant, /export const COMPANION_VERSION/);
    assert.doesNotMatch(assistant, /export const COMPANION_PROTOCOL_VERSION/);
  });

  it("does not let production runtime source import prototype or test modules", () => {
    const violations: string[] = [];
    for (const file of runtimeSourceFiles()) {
      const source = readFileSync(file, "utf8");
      for (const specifier of importedSpecifiers(source)) {
        if (specifier.includes("prototype/") || specifier.includes("tests/")) {
          violations.push(`${relative(ROOT, file)} -> ${specifier}`);
        }
      }
    }
    assert.deepEqual(violations, []);
    const collection = readFileSync(join(ROOT, "lib/monitor/companionCollection.ts"), "utf8");
    assert.match(collection, /from ["']@\/lib\/monitor\/companionCommandProtocol["']/);
    assert.doesNotMatch(collection, /prototype\/monitor/);
  });
});
