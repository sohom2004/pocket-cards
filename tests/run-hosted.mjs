// Hosted-storage tests: starts a stand-in Supabase and TWO copies of the production build that
// share it (`npm run build` first), the way separate serverless instances do, plus a third copy
// whose AI is a stand-in model (the other two keep the AI off), then runs tests/hosted.test.mjs
// against them. Usage: npm run test:hosted
import { spawn } from "node:child_process";
import path from "node:path";
import { startMockModel } from "./mock-model.mjs";
import { startMockSupabase } from "./mock-supabase.mjs";

const base = Number(process.env.TEST_PORT ?? "3110");
const ports = [base, base + 1, base + 3];
const mockPort = base + 2;
const modelPort = base + 4;
const urls = ports.map((p) => `http://localhost:${p}`);

const mock = await startMockSupabase(mockPort);
const model = await startMockModel(modelPort);
const nextBin = path.join("node_modules", "next", "dist", "bin", "next");
const env = {
  ...process.env,
  NODE_ENV: "production",
  SUPABASE_URL: `http://127.0.0.1:${mockPort}`,
  SUPABASE_SECRET_KEY: "sb_secret_test",
  APP_URL: urls[0],
  LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "",
  RESEND_API_KEY: "", SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "", EMAIL_FROM: "",
};
const aiEnv = { ...env, LLM_BASE_URL: `http://127.0.0.1:${modelPort}/v1`, LLM_API_KEY: "test", LLM_MODEL: "test", LLM_VISION: "1" };
const logs = ports.map(() => "");
const servers = ports.map((p, i) => {
  const s = spawn(process.execPath, [nextBin, "start", "-p", String(p)], { env: i === 2 ? aiEnv : env, stdio: ["ignore", "pipe", "pipe"] });
  s.stdout.on("data", (d) => { logs[i] += d; });
  s.stderr.on("data", (d) => { logs[i] += d; });
  return s;
});
const stop = () => {
  for (const s of servers) { try { s.kill(); } catch { /* already gone */ } }
  mock.close();
  model.close();
};
process.on("exit", stop);

async function waitFor(url) {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${url}/api/me`)).ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server at ${url} did not start`);
}

let code = 1;
try {
  await Promise.all(urls.map(waitFor));
  const t = spawn(process.execPath, ["--test", "--test-reporter=spec", path.join("tests", "hosted.test.mjs")], {
    env: { ...process.env, INSTANCE_URLS: urls.join(","), MOCK_URL: `http://127.0.0.1:${mockPort}`, MODEL_URL: `http://127.0.0.1:${modelPort}` },
    stdio: "inherit",
  });
  code = await new Promise((r) => t.on("exit", (c) => r(c ?? 1)));
} catch (e) {
  console.error(e);
} finally {
  if (code !== 0) logs.forEach((l, i) => console.error(`--- instance ${ports[i]} log ---\n${l}`));
  stop();
  await new Promise((r) => setTimeout(r, 300));
  process.exit(code);
}
