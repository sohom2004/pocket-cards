// Lets node load the app's TypeScript modules directly ("@/..." paths and imports without a file
// extension), so rules can be tested without starting the server.
// Usage: node --import ./tests/ts-loader.mjs --test tests/generator.test.mjs
// Or import it first in a script, then `await import(`${SRC}lib/...ts`)`.
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const SRC = new URL("../src/", import.meta.url).href;
const NEXT_STUB = `data:text/javascript,${["cookies", "headers", "notFound", "redirect", "after", "connection", "NextResponse", "unstable_rethrow", "unstable_cache", "cacheLife", "cacheTag"].map((n) => `export const ${n}=()=>{throw new Error("next/* is not available in rule tests")}`).join(";")}`;
const EXT = [".ts", ".tsx", "/index.ts"];
const compilerOptions = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };

registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith("@/") ? SRC + specifier.slice(2) : specifier.startsWith(".") && context.parentURL ? new URL(specifier, context.parentURL).href : null;
    if (local?.startsWith(SRC)) {
      for (const e of ["", ...EXT]) if (/\.(tsx?|mjs|js|json|module\.css)$/.test(local + e) && existsSync(fileURLToPath(local + e))) return { url: local + e, format: "module", shortCircuit: true };
    }
    // Request helpers have no meaning outside a server; rules never call them.
    if (/^next(\/|$)/.test(specifier)) return { url: NEXT_STUB, format: "module", shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    // Class names of a CSS module are the names written in it.
    if (url.startsWith(SRC) && url.endsWith(".module.css")) return { format: "module", source: "export default new Proxy({}, { get: (_, name) => String(name) });", shortCircuit: true };
    if (!url.startsWith(SRC) || !/\.tsx?$/.test(url)) return next(url, context);
    // The name tells it whether `<T>` may be JSX.
    const source = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), { compilerOptions, fileName: url }).outputText;
    return { format: "module", source, shortCircuit: true };
  },
});
