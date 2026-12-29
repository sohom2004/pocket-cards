// The Android app's update offer: version comparison, dismissal, and that a release raised every
// version. Needs no server: `node --test tests/app-update.test.mjs`. Also part of `npm test`.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { inflateRawSync } from "node:zlib";
import ts from "typescript";

const SRC = new URL("../src/", import.meta.url).href;
registerHooks({
  load: (url, context, next) => url.startsWith(SRC) && url.endsWith(".ts")
    ? { format: "module", shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText }
    : next(url, context),
});
const { ANDROID_APK_PATH, ANDROID_APP_VERSION } = await import(`${SRC}lib/client/app-links.ts`);
const { isUpdateDismissed, rememberUpdateDismissed, updateStatus } = await import(`${SRC}lib/client/app-update.ts`);
const { appVersionIn } = await import(`${SRC}lib/client/native.ts`);

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url));

/** One file out of a zip, found through the central directory. */
function unzip(zip, name) {
  let at = zip.readUInt32LE(zip.lastIndexOf(Buffer.from("PK\x05\x06")) + 16);
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const nameLength = zip.readUInt16LE(at + 28);
    if (zip.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      return zip.readUInt16LE(at + 10) === 0 ? data : inflateRawSync(data);
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error(`${name} is not in the zip`);
}

describe("update offer", () => {
  test("versions compare number by number", () => {
    for (const [installed, latest] of [["1.0.0", "1.0.1"], ["1.0.9", "1.0.10"], ["1.9.9", "2.0.0"], ["1.0", "1.0.1"]]) {
      assert.equal(updateStatus(installed, latest), "outdated", `${installed} -> ${latest}`);
      assert.equal(updateStatus(latest, installed), "current", `${latest} -> ${installed}`);
    }
    assert.equal(updateStatus("1.0.1", "1.0.1"), "current");
    assert.equal(updateStatus("1.0", "1.0.0"), "current");
  });

  test("test builds and unreadable versions are never offered an update", () => {
    const odd = [undefined, null, "", " ", 1, {}, "1.0.0-debug", "1.0.0-qa", "v1.0.0", "1..0", ".1", "1.", "1,0,0", "-1.0", "1.0.0 ", "१.०.०", "0".repeat(100_000), "1.".repeat(100_000)];
    for (const v of odd) {
      assert.equal(updateStatus(v, "9.9.9"), "unknown", String(v).slice(0, 20));
      assert.equal(updateStatus("0.0.1", v), "unknown", String(v).slice(0, 20));
    }
  });

  test("the version is read from the app's user agent only", () => {
    const chrome = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36";
    assert.equal(appVersionIn(chrome), null);
    assert.equal(appVersionIn(""), null);
    assert.equal(appVersionIn(`${chrome} PocketCardsAndroid/`), null);
    assert.equal(appVersionIn(`${chrome} PocketCardsAndroid/1.0.1`), "1.0.1");
    assert.equal(appVersionIn(`${chrome} PocketCardsAndroid/1.0.1-debug`), "1.0.1-debug");
  });
});

describe("dismissing the notice", () => {
  afterEach(() => { delete globalThis.window; });

  test("holds for that version only", () => {
    const store = new Map();
    globalThis.window = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
    assert.equal(isUpdateDismissed("1.0.2"), false);
    rememberUpdateDismissed("1.0.2");
    assert.equal(isUpdateDismissed("1.0.2"), true);
    assert.equal(isUpdateDismissed("1.0.3"), false);
  });

  test("blocked storage does not break it", (t) => {
    t.mock.method(console, "warn", () => {});
    globalThis.window = { get localStorage() { throw new Error("blocked"); } };
    assert.doesNotThrow(() => rememberUpdateDismissed("1.0.2"));
    assert.equal(isUpdateDismissed("1.0.2"), false);
  });
});

describe("a release raises every version", () => {
  test("the site offers the version the app is built as", () => {
    const versionName = /^\s*versionName\s*=\s*"([^"]+)"/m.exec(read("android/app/build.gradle.kts").toString())?.[1];
    assert.equal(ANDROID_APP_VERSION, versionName);
    assert.equal(updateStatus("0.0.1", ANDROID_APP_VERSION), "outdated", "the published version is readable");
  });

  test("the APK on the site is that version", () => {
    // The compiled manifest keeps its strings as UTF-16 with a length in front and a zero after.
    const manifest = unzip(read(`public${ANDROID_APK_PATH}`), "AndroidManifest.xml");
    const entry = Buffer.from(`${String.fromCharCode(ANDROID_APP_VERSION.length)}${ANDROID_APP_VERSION}\0`, "utf16le");
    assert.ok(manifest.includes(entry), `public${ANDROID_APK_PATH} is not version ${ANDROID_APP_VERSION}`);
  });
});
