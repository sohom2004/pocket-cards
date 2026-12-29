// Stand-in for the two Supabase REST APIs the app uses (see src/lib/server/supabase.ts):
// the one-row state table with optimistic versioned writes, and Storage objects.
import http from "node:http";

export function startMockSupabase(port) {
  let row = null;
  const objects = new Map();
  const calls = []; // state-table requests, readable at /__calls (reading clears them)
  const read = (req) => new Promise((resolve) => {
    const chunks = [];
    req.on("data", (d) => chunks.push(d)).on("end", () => resolve(Buffer.concat(chunks)));
  });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://mock");
    const body = await read(req);
    const json = (status, value) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (url.pathname === "/__calls") return json(200, calls.splice(0));
    if (url.pathname === "/rest/v1/pocket_cards_state") {
      calls.push(`${req.method} ${url.search}`);
      const filter = url.searchParams.get("version") ?? "";
      if (req.method === "GET") {
        const hit = row && !(filter.startsWith("neq.") && Number(filter.slice(4)) === row.version);
        return json(200, hit ? [{ doc: row.doc, version: row.version }] : []);
      }
      if (req.method === "POST") {
        if (!row) row = JSON.parse(body);
        res.writeHead(201);
        return res.end();
      }
      if (req.method === "PATCH") {
        if (!row || row.version !== Number(filter.replace("eq.", ""))) return json(200, []);
        Object.assign(row, JSON.parse(body));
        return json(200, [url.searchParams.get("select") === "version" ? { version: row.version } : row]);
      }
    }
    if (url.pathname.startsWith("/storage/v1/object/")) {
      if (req.method === "POST") {
        objects.set(url.pathname, { body, type: req.headers["content-type"] });
        return json(200, { Key: url.pathname });
      }
      const found = objects.get(url.pathname);
      if (!found) return json(404, { error: "not_found" });
      res.writeHead(200, { "content-type": found.type });
      return res.end(found.body);
    }
    json(404, { error: `unhandled ${req.method} ${req.url}` });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
