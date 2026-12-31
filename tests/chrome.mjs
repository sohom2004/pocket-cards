// A real browser for tests that need one: finds an installed Chrome (or CHROME_PATH) and returns a page as it stands after its scripts ran.
import { execFile, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { connect } from "node:net";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const findChrome = () => [process.env.CHROME_PATH, "google-chrome", "chromium", "chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
  .find((c) => { try { return !!c && !!execFileSync(c, ["--version"], { stdio: "pipe" }); } catch { return false; } });

/** The document at `url` as it stands after its scripts ran. */
export const dumpDom = async (chrome, base, url, own) => (await visit(chrome, base, url, own, ["--window-size=900,900", "--dump-dom"])).toString();

/** The same for a page whose work the hurried clock below never lets finish: it is read when its load event comes, which a picture that is still on its way holds back. */
export const dumpLoadedDom = async (chrome, base, url, own) => (await visit(chrome, base, url, own, ["--dump-dom"], [])).toString();

/** A picture (PNG) of the page at `url`, one CSS pixel to a pixel. */
export async function shoot(chrome, base, url, own, { width, height }) {
  const dir = mkdtempSync(path.join(tmpdir(), "chrome-shot-")), file = path.join(dir, "page.png");
  try {
    await visit(chrome, base, url, own, [`--window-size=${width},${height}`, "--hide-scrollbars", "--force-device-scale-factor=1", `--screenshot=${file}`]);
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Opens `url`, read through a small proxy of the app at `base`: fonts load only from the page's own address.
 * `own` maps addresses to a function that gives the page instead, from what the app sent.
 */
async function visit(chrome, base, url, own, args, clock = ["--virtual-time-budget=20000"]) {
  const server = createServer(async (req, res) => {
    try {
      const r = await fetch(base + req.url);
      const mine = own[req.url];
      if (mine) return res.setHeader("content-type", "text/html; charset=utf-8").end(await mine(await r.text()));
      res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "" }).end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { res.writeHead(502).end(String(e)); }
  });
  // A development server talks to its pages over a web socket, and they do not start without it.
  server.on("upgrade", (req, socket, head) => {
    const { hostname, port } = new URL(base), app = connect(Number(port) || 80, hostname, () => {
      app.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries({ ...req.headers, host: `${hostname}:${port}`, origin: base }).map(([k, v]) => `${k}: ${v}\r\n`).join("")}\r\n`);
      app.write(head);
      app.pipe(socket).pipe(app);
    });
    for (const [one, other] of [[app, socket], [socket, app]]) one.on("error", () => other.destroy());
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = mkdtempSync(path.join(tmpdir(), "chrome-test-"));
  try {
    return await new Promise((ok, no) => execFile(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", `--user-data-dir=${profile}`, ...clock, ...args, `http://127.0.0.1:${server.address().port}${url}`], { maxBuffer: 1 << 28, encoding: "buffer" }, (e, out) => (e ? no(e) : ok(out))));
  } finally {
    server.close();
    server.closeAllConnections();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
