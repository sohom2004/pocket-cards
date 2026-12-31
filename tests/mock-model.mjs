// Stand-in AI model. It notes every request and when the caller hangs up. What it answers is set per
// model name in `server.answers`; a model without an answer keeps the request open for ever.
import http from "node:http";

const say = (message, finish_reason = "stop") => ({ status: 200, json: { choices: [{ finish_reason, message: { role: "assistant", ...message } }] } });
const direction = (idea, by) => ({ idea, name: `by ${by}`, rationale: "Fits the trade", title: "Baker" });

/** Replies to pick from. Each is called with the request's JSON and may return a promise. */
export const reply = {
  good: (body) => say({ content: JSON.stringify({ subject: "bakery", feel: ["warm"], lead: "phone", variants: ["lettering", "drawing", "colour"].map((r) => direction(r, body.model)) }) }),
  /** A full card spec, what custom shapes and photo backgrounds ask for. */
  goodSpec: (body) => say({ content: JSON.stringify({ variants: ["stacked", "split", "centered"].map((layout) => ({ name: `by ${body.model}`, spec: { layout } })) }) }),
  text: (content) => () => say({ content }),
  thinkingOnly: () => say({ content: null, reasoning_content: "Let me think about bread" }, "length"),
  status: (status, headers = {}) => () => ({ status, headers, json: { error: "no" } }),
  /** The first answers in turn, then the last one again and again. */
  inTurn: (...list) => { let i = 0; return (body) => list[Math.min(i++, list.length - 1)](body); },
  after: (ms, next) => (body) => new Promise((r) => setTimeout(() => r(next(body)), ms)),
};

export function startMockModel(port) {
  const calls = []; // { body, open }, readable at /__calls
  const waiting = new Set();
  const server = http.createServer((req, res) => {
    if (req.url === "/__calls") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(calls));
    }
    const chunks = [];
    req.on("data", (d) => chunks.push(d)).on("end", async () => {
      const call = { body: Buffer.concat(chunks).toString(), open: true };
      calls.push(call);
      waiting.add(res);
      res.on("close", () => { call.open = false; waiting.delete(res); });
      const body = JSON.parse(call.body);
      const answer = await server.answers[body.model]?.(body);
      if (!answer || !call.open) return;
      res.writeHead(answer.status, { "content-type": "application/json", ...answer.headers });
      res.end(JSON.stringify(answer.json));
    });
  });
  server.answers = {};
  server.calls = calls;
  /** Drops the requests that are still open. */
  server.hangUp = () => { for (const res of waiting) res.destroy(); };
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
