/**
 * Bundle the unpacked companion. Does not start Chrome and does not touch production builds.
 * Run from the repository root:
 *   node prototype/monitor/chrome-companion/build.mjs
 */
import * as esbuild from "esbuild";
import path from "path";
import { fileURLToPath } from "url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, "../../..");

await esbuild.build({
  entryPoints: {
    content: path.join(dir, "src/content.ts"),
    popup: path.join(dir, "src/popup.ts"),
    background: path.join(dir, "src/background.ts"),
    bridge: path.join(dir, "src/bridge.ts"),
    presence: path.join(dir, "src/presence.ts"),
  },
  outdir: dir,
  bundle: true,
  platform: "browser",
  target: "chrome120",
  format: "iife",
  legalComments: "none",
  alias: {
    "@": root,
  },
  logLevel: "info",
});

console.log("[monitor-companion] built prototype/monitor/chrome-companion/{content,popup}.js");
