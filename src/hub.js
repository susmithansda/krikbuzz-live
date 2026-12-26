import { WebSocketServer, WebSocket } from "ws";
import { createClient } from "redis";
import { past, state } from "./db.js";
const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
const peers = new Map();
let pub, sub;
const nodeId = crypto.randomUUID(),
  channel = process.env.REDIS_CHANNEL || "krikbuzz:demo:v1";
function send(ws, event) {
  if (ws.readyState !== WebSocket.OPEN) return false;
  if (ws.bufferedAmount > 2_000_000) {
    ws.close(1013, "Reconnect with your last sequence");
    return false;
  }
  ws.send(JSON.stringify(event));
  return true;
}
function catchUp(ws, peer) {
  if (peer.replaying) return;
  peer.replaying = true;
  function page() {
    if (!peers.has(ws)) return;
    if (ws.bufferedAmount > 256_000) {
      setTimeout(page, 15);
      return;
    }
    const rows = past(peer.seq, 96);
    for (const ball of rows) {
      if (!send(ws, ball)) return;
      peer.seq = ball.seq;
    }
    if (rows.length === 96) {
      setImmediate(page);
      return;
    }
    peer.replaying = false;
  }
  page();
}
function dispatch(event) {
  for (const [ws, peer] of peers) {
    if (event.type !== "ball") {
      send(ws, event);
      continue;
    }
    if (event.seq <= peer.seq || peer.replaying) continue;
    if (event.seq !== peer.seq + 1) {
      catchUp(ws, peer);
      continue;
    }
    if (send(ws, event)) peer.seq = event.seq;
  }
}
export function broadcast(event) {
  dispatch(event);
  if (pub?.isReady)
    pub.publish(channel, JSON.stringify({ nodeId, event })).catch(() => {});
}
export function attach(server) {
  if (process.env.REDIS_URL) {
    pub = createClient({ url: process.env.REDIS_URL });
    sub = pub.duplicate();
    for (const client of [pub, sub]) client.on("error", () => {});
    void pub.connect().catch(() => {});
    void sub
      .connect()
      .then(() =>
        sub.subscribe(channel, (msg) => {
          const data = JSON.parse(msg);
          if (data.nodeId !== nodeId) dispatch(data.event);
        }),
      )
      .catch(() => {});
  }
  server.on("upgrade", (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, "http://localhost");
    } catch {
      socket.destroy();
      return;
    }
    const raw = url.searchParams.get("since");
    if (
      url.pathname !== "/ws" ||
      url.searchParams.get("matchId") !== "demo" ||
      (raw !== null &&
        (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))))
    ) {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const tail = state().seq,
        peer = {
          seq: raw === null ? tail : Number(raw),
          replaying: false,
          alive: true,
        };
      if (peer.seq > tail) {
        ws.close(1008, "Sequence is ahead of the match");
        return;
      }
      peers.set(ws, peer);
      ws.on("close", () => peers.delete(ws));
      ws.on("error", () => ws.terminate());
      ws.on("pong", () => (peer.alive = true));
      catchUp(ws, peer);
    });
  });
  setInterval(() => {
    const tail = state().seq;
    for (const [ws, p] of peers) if (p.seq < tail) catchUp(ws, p);
  }, 250).unref();
  setInterval(() => {
    for (const [ws, p] of peers) {
      if (!p.alive) {
        ws.terminate();
        continue;
      }
      p.alive = false;
      ws.ping();
    }
  }, 30000).unref();
}
