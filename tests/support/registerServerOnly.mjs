import Module from "node:module";
import path from "node:path";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

const stub = path.join(path.dirname(fileURLToPath(import.meta.url)), "serverOnlyEmpty.cjs");
const original = Module._resolveFilename;
Module._resolveFilename = function resolveServerOnly(request, parent, isMain, options) {
  if (request === "server-only") return stub;
  return original.call(this, request, parent, isMain, options);
};

register("./serverOnlyLoader.mjs", import.meta.url);
