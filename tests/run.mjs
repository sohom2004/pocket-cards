// Starts the production build (`npm run build` first) on a spare port with an empty temporary
// data directory and the AI provider switched off, runs the API tests, then stops the server.
// Usage: npm test
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PORT = process.env.TEST_PORT ?? "3100";
const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), "pocket-cards-test-"));
const logFile = path.join(dataDir, "server.log");
const log = createWriteStream(logFile);

const env = {
  ...process.env,
  NODE_ENV: "production",
  POCKET_CARDS_DATA_DIR: dataDir,
  APP_URL: BASE,
  // No AI calls from tests: the generator uses its offline designer.
  LLM_BASE_URL: "",
  LLM_API_KEY: "",
  LLM_MODEL: "",
  RESEND_API_KEY: "",
  SMTP_HOST: "",
  SMTP_USER: "",
  SMTP_PASS: "",
  EMAIL_FROM: "",
};

const nextBin = path.join("node_modules", "next", "dist", "bin", "next");
const server = spawn(process.execPath, [nextBin, "start", "-p", PORT], { env, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.pipe(log);
server.stderr.pipe(log);

const stop = () => {
  try { server.kill(); } catch { /* already gone */ }
};
process.on("exit", stop);

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/me`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server did not start; see ${logFile}`);
}

let code = 1;
try {
  await waitForServer();
  const files = process.argv.slice(2).length ? process.argv.slice(2) : [path.join("tests", "api.test.mjs"), path.join("tests", "app-update.test.mjs")];
  const t = spawn(process.execPath, ["--test", "--test-reporter=spec", ...files], {
    env: { ...process.env, BASE_URL: BASE, SERVER_LOG: logFile },
    stdio: "inherit",
  });
  code = await new Promise((r) => t.on("exit", (c) => r(c ?? 1)));
} catch (e) {
  console.error(e);
} finally {
  stop();
  await new Promise((r) => setTimeout(r, 300));
  if (code === 0) rmSync(dataDir, { recursive: true, force: true });
  else console.error(`Server log kept at ${logFile}`);
  process.exit(code);
}
