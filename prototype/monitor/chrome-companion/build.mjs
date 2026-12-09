/**
 * Bundle the Browser Assistant from one canonical source.
 * Does not start Chrome and does not touch the deployed Athena application.
 *
 * Development, preserving the unpacked extension directory:
 *   node prototype/monitor/chrome-companion/build.mjs
 *
 * Commercial distribution candidate:
 *   node prototype/monitor/chrome-companion/build.mjs --target commercial
 *
 * The commercial command builds twice, requires identical loadable checksums,
 * and writes prototype/monitor/chrome-companion/dist/commercial.
 * It does not overwrite the unpacked development files.
 */
import * as esbuild from "esbuild";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, "../../..");

export const LOADABLE_FILES = [
  "manifest.json",
  "popup.html",
  "popup.css",
  "popup.js",
  "background.js",
  "bridge.js",
  "content.js",
  "presence.js",
];

export const COMMERCIAL_ICON_FILES = [
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png",
];

const COMMERCIAL_ICONS = {
  "16": "icons/icon-16.png",
  "32": "icons/icon-32.png",
  "48": "icons/icon-48.png",
  "128": "icons/icon-128.png",
};

export const COMMERCIAL_DIST_DIR = path.join(dir, "dist", "commercial");

const RETAILER_HOST_PERMISSIONS = [
  "https://bonoboplanet.com/*",
  "https://www.bonoboplanet.com/*",
  "https://breal.net/*",
  "https://www.breal.net/*",
  "https://cache-cache.fr/*",
  "https://www.cache-cache.fr/*",
];

const PRODUCTION_MATCH = "https://athena-v2.getoblic.com/*";

export function readCompanionIdentity() {
  const source = fs.readFileSync(path.join(root, "lib/monitor/companionCommandProtocol.ts"), "utf8");
  const version = source.match(/export const COMPANION_VERSION = "(\d+\.\d+\.\d+)";/);
  const protocol = source.match(/export const COMPANION_PROTOCOL_VERSION = (\d+);/);
  if (!version || !protocol) throw new Error("Companion protocol identity is missing");
  return { version: version[1], protocol: Number(protocol[1]) };
}

export function manifestFor(target) {
  const commercial = target === "commercial";
  const athena = commercial ? [PRODUCTION_MATCH] : ["http://localhost/*", "http://127.0.0.1/*", PRODUCTION_MATCH];
  return {
    manifest_version: 3,
    name: "Athena Browser Assistant",
    version: readCompanionIdentity().version,
    description: "Athena Browser Assistant collects market intelligence for Athena and keeps the retailer tab open while it works.",
    action: {
      default_popup: "popup.html",
      default_title: "Athena Browser Assistant",
      ...(commercial
        ? {
            default_icon: {
              "16": COMMERCIAL_ICONS["16"],
              "32": COMMERCIAL_ICONS["32"],
              "48": COMMERCIAL_ICONS["48"],
            },
          }
        : {}),
    },
    ...(commercial ? { icons: COMMERCIAL_ICONS } : {}),
    background: {
      service_worker: "background.js",
    },
    permissions: commercial ? ["alarms", "storage", "scripting"] : ["activeTab", "alarms", "storage", "scripting"],
    host_permissions: [...athena, ...RETAILER_HOST_PERMISSIONS],
    content_scripts: [
      {
        matches: athena,
        js: ["bridge.js"],
        run_at: "document_start",
      },
      {
        matches: athena,
        js: ["presence.js"],
        run_at: "document_start",
        world: "MAIN",
      },
    ],
  };
}

function checksumFiles(directory, names) {
  const checksums = {};
  for (const name of names) {
    const bytes = fs.readFileSync(path.join(directory, name));
    checksums[name] = crypto.createHash("sha256").update(bytes).digest("hex");
  }
  return checksums;
}

export function loadableChecksums(directory) {
  return checksumFiles(directory, LOADABLE_FILES);
}

export function commercialAssetChecksums(directory) {
  return checksumFiles(directory, [...LOADABLE_FILES, ...COMMERCIAL_ICON_FILES]);
}

function commercialPopupHtml() {
  const html = fs.readFileSync(path.join(dir, "popup.html"), "utf8");
  const titled = html.replaceAll("Athena Intelligence Companion", "Athena Browser Assistant");
  if (!titled.includes("<title>Athena Browser Assistant</title>")) {
    throw new Error("Commercial popup document title was not normalized");
  }
  if (titled.includes("Athena Intelligence Companion")) {
    throw new Error("Commercial popup still contains the prototype document title");
  }
  return titled;
}

function commercialDistributionPlugin() {
  const commercialProfile = path.join(dir, "src/distributionProfile.commercial.ts");
  return {
    name: "commercial-distribution",
    setup(build) {
      build.onResolve({ filter: /distributionProfile(?:\.ts)?$/ }, (args) => {
        if (args.path.includes(".commercial")) return null;
        return { path: commercialProfile };
      });
    },
  };
}

function relativeFiles(directory, prefix = "") {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      return entry.isDirectory() ? relativeFiles(path.join(directory, entry.name), relative) : [relative];
    });
}

function assertCommercialDirectory(directory) {
  const present = relativeFiles(directory).sort();
  const expected = [...LOADABLE_FILES, ...COMMERCIAL_ICON_FILES].sort();
  if (present.join("\n") !== expected.join("\n")) {
    throw new Error(`Commercial directory files mismatch: ${present.join(", ")}`);
  }
}

async function copyCommercialIcons(outdir) {
  const source = path.join(dir, "branding", "icons");
  await fs.promises.mkdir(path.join(outdir, "icons"), { recursive: true });
  for (const name of COMMERCIAL_ICON_FILES) {
    await fs.promises.copyFile(path.join(source, path.basename(name)), path.join(outdir, name));
  }
}

export async function buildCompanionTarget({ target, outdir }) {
  if (target !== "development" && target !== "commercial") {
    throw new Error(`Unknown companion target: ${target}`);
  }
  await fs.promises.mkdir(outdir, { recursive: true });
  await esbuild.build({
    entryPoints: {
      content: path.join(dir, "src/content.ts"),
      popup: path.join(dir, "src/popup.ts"),
      background: path.join(dir, "src/background.ts"),
      bridge: path.join(dir, "src/bridge.ts"),
      presence: path.join(dir, "src/presence.ts"),
    },
    outdir,
    bundle: true,
    platform: "browser",
    target: "chrome120",
    format: "iife",
    legalComments: "none",
    charset: "utf8",
    alias: {
      "@": root,
    },
    plugins: target === "commercial" ? [commercialDistributionPlugin()] : [],
    define: {
      "process.env.COMPANION_DISTRIBUTION": JSON.stringify(target),
    },
    logLevel: "warning",
  });
  if (target !== "commercial") return;
  await fs.promises.writeFile(path.join(outdir, "manifest.json"), `${JSON.stringify(manifestFor(target), null, 2)}\n`);
  await fs.promises.writeFile(path.join(outdir, "popup.html"), commercialPopupHtml());
  await fs.promises.copyFile(path.join(dir, "popup.css"), path.join(outdir, "popup.css"));
  await copyCommercialIcons(outdir);
  assertCommercialDirectory(outdir);
}

export async function buildCommercialCandidate(outdir = COMMERCIAL_DIST_DIR) {
  const left = await fs.promises.mkdtemp(path.join(os.tmpdir(), "athena-commercial-a-"));
  const right = await fs.promises.mkdtemp(path.join(os.tmpdir(), "athena-commercial-b-"));
  try {
    await buildCompanionTarget({ target: "commercial", outdir: left });
    await buildCompanionTarget({ target: "commercial", outdir: right });
    const first = commercialAssetChecksums(left);
    const second = commercialAssetChecksums(right);
    for (const name of [...LOADABLE_FILES, ...COMMERCIAL_ICON_FILES]) {
      if (first[name] !== second[name]) throw new Error(`Commercial build is not reproducible for ${name}`);
    }
    await fs.promises.rm(outdir, { recursive: true, force: true });
    await fs.promises.mkdir(outdir, { recursive: true });
    for (const name of [...LOADABLE_FILES, ...COMMERCIAL_ICON_FILES]) {
      await fs.promises.mkdir(path.dirname(path.join(outdir, name)), { recursive: true });
      await fs.promises.copyFile(path.join(left, name), path.join(outdir, name));
    }
    assertCommercialDirectory(outdir);
    return { outdir, checksums: loadableChecksums(outdir), identity: readCompanionIdentity() };
  } finally {
    await fs.promises.rm(left, { recursive: true, force: true });
    await fs.promises.rm(right, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  let target = "development";
  let outdir = "";
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--target") {
      target = argv[index + 1] ?? "";
      index += 1;
      continue;
    }
    if (arg === "--outdir") {
      outdir = argv[index + 1] ?? "";
      index += 1;
    }
  }
  return { target, outdir };
}

async function main() {
  const { target, outdir } = parseArgs(process.argv.slice(2));
  if (target === "commercial") {
    const published = await buildCommercialCandidate(outdir ? path.resolve(outdir) : COMMERCIAL_DIST_DIR);
    console.log(`[monitor-companion] commercial ${published.identity.version} protocol ${published.identity.protocol}`);
    console.log(`[monitor-companion] ${published.outdir}`);
    return;
  }
  if (outdir) throw new Error("The development target writes only into the unpacked extension directory");
  await buildCompanionTarget({ target: "development", outdir: dir });
  console.log("[monitor-companion] built prototype/monitor/chrome-companion/{content,popup,background,bridge,presence}.js");
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
