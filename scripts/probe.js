// Exercise a public deployment from the machine running this probe.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";
const root = (process.argv[2] || "http://localhost:3210").replace(/\/$/, "");
const count = Number(process.argv[3] || 50),
  deliveries = Number(process.argv[4] || 6);
const url = root.replace(/^http/, "ws") + "/ws?matchId=demo";
const group = [];
function connect(since) {
  const ws = new WebSocket(
    url + (since === undefined ? "" : "&since=" + since),
    { handshakeTimeout: 20000 },
  );
  const client = { ws, rows: [], error: null };
  ws.on("error", (e) => (client.error = e));
  ws.on("message", (raw) => {
    const b = JSON.parse(raw);
    if (b.type === "ball")
      client.rows.push({ seq: b.seq, at: b.at, received: Date.now() });
  });
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve(client));
    ws.once("error", reject);
  });
}
async function until(fn, ms = 30000) {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > ms) throw Error("Timed out awaiting deliveries");
    await delay(30);
  }
}
try {
  // Ramp the handshake in small batches. Start measuring only after all sockets are open.
  for (let i = 0; i < count; i += 5)
    group.push(
      ...(await Promise.all(
        Array.from({ length: Math.min(count - i, 5) }, () => connect()),
      )),
    );
  const start = (await (await fetch(root + "/api/matches")).json()).matches[0]
    .score.seq;
  const end = start + deliveries;
  await until(
    () => group.every((c) => c.rows.at(-1)?.seq >= end),
    deliveries * 3200 + 8000,
  );
  const delays = [];
  for (const c of group) {
    const rows = c.rows.filter((b) => b.seq > start && b.seq <= end);
    assert.deepEqual(
      rows.map((b) => b.seq),
      Array.from({ length: deliveries }, (_, i) => start + i + 1),
    );
    delays.push(...rows.map((b) => b.received - b.at));
  }
  for (const c of group) c.ws.terminate();
  await delay(5400);
  const reconnect = await connect(end);
  group.push(reconnect);
  const target =
    (await (await fetch(root + "/api/matches")).json()).matches[0].score.seq +
    1;
  await until(() => reconnect.rows.at(-1)?.seq >= target);
  assert.deepEqual(
    reconnect.rows.filter((b) => b.seq <= target).map((b) => b.seq),
    Array.from({ length: target - end }, (_, i) => end + i + 1),
  );
  delays.sort((a, b) => a - b);
  const report = {
    url: root,
    clients: count,
    deliveries,
    received: delays.length,
    firstSeq: start + 1,
    lastSeq: end,
    p95Ms: delays[Math.ceil(delays.length * 0.95) - 1],
    maxMs: delays.at(-1),
    replayedThrough: target,
    measuredAt: new Date().toISOString(),
  };
  console.log(JSON.stringify(report, null, 2));
  assert.ok(
    report.maxMs < 1000,
    "One or more deliveries took at least a second",
  );
} finally {
  for (const c of group) c.ws.terminate();
}
