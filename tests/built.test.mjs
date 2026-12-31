// The production build as files: every name a chunk uses has to exist in it. The minifier once left a loop asking for
// a constant it had folded away: the page worked in development and in every test that runs the source, and crashed online.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Linter } from "eslint";
import globals from "globals";

const BUILD = new URL("../.next/", import.meta.url).pathname;
/** Names that code from packages looks for with `typeof` or in a `try`, and that the bundler provides. */
const PROVIDED = ["TURBOPACK", "TURBOPACK_CHUNK_BASE_PATH", "TURBOPACK_NEXT_CHUNK_URLS", "__turbopack_context__", "__nccwpck_require__", "define", "ActiveXObject", "Deno", "Bun", "EdgeRuntime", "scheduler", "__REACT_DEVTOOLS_GLOBAL_HOOK__"];
const known = { ...globals.browser, ...globals.node, ...globals.es2025, ...globals.worker, ...globals.serviceworker, ...Object.fromEntries(PROVIDED.map((n) => [n, false])) };

/** Names used in a script that nothing in it declares. */
function missing(source) {
  const found = new Linter().verify(source, [{ languageOptions: { ecmaVersion: 2026, sourceType: "script", globals: known }, rules: { "no-undef": "error" }, linterOptions: { noInlineConfig: true } }]);
  // A script that can't be read at all is no good either. The rest are remarks on comments.
  return [...new Set(found.filter((m) => m.fatal || m.ruleId).map((m) => m.message))];
}

test("the check sees a name that is gone", () => {
  assert.deepEqual(missing("(()=>{for(let s=5;;s=Math.max(MIN_TYPE,s-.3))if(s<3)return s})()"), ["'MIN_TYPE' is not defined."]);
  assert.deepEqual(missing("(()=>{const a=2;return typeof nowhere+Math.max(a,1)})()"), []);
});

for (const [what, folder] of [["browser", "static/chunks"], ["server", "server/chunks"]]) test(`no ${what} chunk uses a name that does not exist`, () => {
  const dir = path.join(BUILD, folder);
  assert.ok(existsSync(dir), "no build here: run `npm run build` first");
  const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".js"));
  assert.ok(files.length > 5, `${files.length} files`);
  assert.deepEqual(files.flatMap((f) => missing(readFileSync(path.join(dir, f), "utf8")).map((m) => `${f}: ${m}`)), []);
});
