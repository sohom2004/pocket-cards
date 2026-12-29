// Stand-in AI model that never answers: it keeps each request open and notes when the caller hangs up.
import http from "node:http";

export function startMockModel(port) {
  const calls = []; // { body, open }, readable at /__calls
  const server = http.createServer((req, res) => {
    if (req.url === "/__calls") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(calls));
    }
    const chunks = [];
    req.on("data", (d) => chunks.push(d)).on("end", () => {
      const call = { body: Buffer.concat(chunks).toString(), open: true };
      calls.push(call);
      res.on("close", () => { call.open = false; });
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
