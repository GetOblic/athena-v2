import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";

const ROOT = process.cwd();
const BRIDGE_SOURCE = join(ROOT, "prototype/monitor/chrome-companion/src/bridge.ts");
const BRIDGE_BUNDLE = join(ROOT, "prototype/monitor/chrome-companion/bridge.js");

function sendRuntimeSource(): string {
  const source = readFileSync(BRIDGE_SOURCE, "utf8");
  const start = source.indexOf("async function sendRuntime");
  const end = source.indexOf("function publish");
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

type Posted = { message: { type?: string; reason?: string | null; connected?: boolean }; origin: string };

function runBundle(): Promise<Posted[]> {
  const posted: Posted[] = [];
  const windowListeners: Array<(event: { origin: string; source: unknown; data: unknown }) => void> = [];
  const page = {
    location: { href: "http://localhost:3000/monitor?surface=network" },
    addEventListener(_type: string, listener: (event: { origin: string; source: unknown; data: unknown }) => void) {
      windowListeners.push(listener);
    },
    postMessage(message: Posted["message"], origin: string) {
      posted.push({ message, origin });
    },
  };
  const sandbox = vm.createContext({ URL, console, window: page });
  vm.runInContext(
    `chrome = { get runtime() { return { get sendMessage() { throw new Error("Extension context invalidated."); } }; } };`,
    sandbox,
  );
  vm.runInContext(readFileSync(BRIDGE_BUNDLE, "utf8"), sandbox, { filename: "bridge.js" });
  const listener = windowListeners[0];
  assert.equal(typeof listener, "function");
  listener({
    origin: "http://localhost:3000",
    source: page,
    data: { source: "athena-monitor-companion", type: "status", language: "en" },
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("bridge status did not settle")), 1000);
    const finish = () => {
      clearTimeout(timer);
      resolve(posted);
    };
    setImmediate(() => setImmediate(finish));
  });
}

describe("companion bridge invalidated context", () => {
  it("reads runtime.sendMessage inside the same guarded call", () => {
    const source = sendRuntimeSource();
    const tryAt = source.indexOf("try {");
    const checkAt = source.indexOf("typeof runtime.sendMessage");
    const catchAt = source.indexOf("} catch (error)");
    assert.ok(tryAt >= 0 && tryAt < checkAt && checkAt < catchAt);
    assert.equal(source.indexOf("typeof runtime.sendMessage", checkAt + 1), -1);
  });

  it("classifies a throwing runtime.sendMessage property as invalidated context", async () => {
    const rejections: unknown[] = [];
    const onRejection = (error: unknown) => {
      rejections.push(error);
    };
    process.on("unhandledRejection", onRejection);
    try {
      const posted = await runBundle();
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.deepEqual(rejections, []);
      assert.equal(posted.length, 1);
      assert.equal(posted[0]?.origin, "http://localhost:3000");
      assert.equal(posted[0]?.message.type, "status");
      assert.equal(posted[0]?.message.connected, false);
      assert.equal(posted[0]?.message.reason, "context-invalidated");
    } finally {
      process.off("unhandledRejection", onRejection);
    }
  });
});
