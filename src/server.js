import express from "express";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import {
  db,
  atomic,
  state,
  past,
  leaders,
  chatHistory,
  latestSummary,
} from "./db.js";
import { BUCKETS, TEAMS, OVERS, openPick } from "./cricket.js";
import {
  auth,
  viewer,
  issue,
  reject,
  hashPassword,
  verify,
  logout,
} from "./auth.js";
import { answer, moderate, aiConfigured } from "./ai.js";
import { storeSubscription, publicKey } from "./push.js";
import { attach, broadcast } from "./hub.js";
import { tick } from "./simulator.js";
const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy":
      "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "12kb" }));
const str = (v, min, max, label) =>
  typeof v === "string" && v.trim().length >= min && v.length <= max
    ? v.trim()
    : reject(400, "Invalid " + label + ".");
const password = (v) =>
  typeof v === "string" && v.length >= 8 && v.length <= 128
    ? v
    : reject(400, "Use a password between 8 and 128 characters.");
const email = (v) => {
  const e = str(v, 3, 254, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    reject(400, "Enter a valid email address.");
  return e;
};
app.get("/api/health", (_, res) => res.json({ status: "ok" }));
app.post("/api/auth/signup", async (req, res) => {
  const body = req.body || {},
    e = email(body.email),
    pw = password(body.password),
    name = str(body.name, 1, 48, "display name");
  const hash = await hashPassword(pw);
  const row = db
    .prepare(
      "INSERT INTO users(email,name,hash) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING RETURNING *",
    )
    .get(e, name, hash);
  if (!row) reject(409, "This email is already registered.");
  res.status(201).json(issue(row));
});
app.post("/api/auth/login", async (req, res) => {
  const e = email(req.body?.email),
    pw = password(req.body?.password);
  const row = db.prepare("SELECT * FROM users WHERE email=?").get(e);
  if (!(await verify(pw, row?.hash)) || !row)
    reject(401, "Email or password is incorrect.");
  res.json(issue(row));
});
app.post("/api/auth/logout", (req, res) => {
  logout(req);
  res.sendStatus(204);
});
app.get("/api/auth/me", (req, res) => res.json({ user: auth(req) }));
function match() {
  const s = state();
  return {
    id: "demo",
    name: "Mumbai Comets vs Chennai Tide",
    status: "live",
    format: "T5",
    venue: "Harbour Oval, Mumbai",
    teams: TEAMS,
    maxOvers: OVERS,
    score: s,
    nextPrediction: openPick(s),
  };
}
app.get("/api/matches", (_, res) => res.json({ matches: [match()] }));
app.use("/api/matches/:id", (req, res, next) =>
  req.params.id === "demo"
    ? next()
    : res.status(404).json({ error: "Match not found." }),
);
const root = "/api/matches/demo";
app.get(root, (req, res) =>
  res.json(
    atomic(() => {
      const m = match(),
        user = viewer(req),
        pick = m.nextPrediction;
      const prediction =
        user && pick
          ? db
              .prepare(
                "SELECT bucket FROM predictions WHERE user=? AND round=? AND innings=? AND over=?",
              )
              .get(user.id, pick.round, pick.innings, pick.over)
          : null;
      return {
        ...m,
        balls: past(Math.max(0, m.score.seq - 60)),
        chat: chatHistory(),
        leaderboard: leaders(),
        summary: latestSummary(),
        prediction: prediction || null,
        aiConfigured,
      };
    }),
  ),
);
app.get(root + "/balls", async (req, res) => {
  const n = req.query.since ?? "0";
  if (
    typeof n !== "string" ||
    !/^\d+$/.test(n) ||
    !Number.isSafeInteger(Number(n))
  )
    reject(400, "since must be a nonnegative integer.");
  // Freeze the upper bound so a long download terminates while the simulator keeps ticking.
  const high = state().seq;
  let cursor = Number(n),
    first = true;
  res.type("json").write('{"balls":[');
  while (cursor < high && !res.destroyed) {
    const rows = db
      .prepare(
        "SELECT seq,data FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT 128",
      )
      .all(cursor, high);
    if (!rows.length) break;
    const fragment = (first ? "" : ",") + rows.map((row) => row.data).join(",");
    first = false;
    cursor = rows.at(-1).seq;
    if (!res.write(fragment))
      await new Promise((resolve) => {
        const resume = () => {
          res.off("drain", resume);
          res.off("close", resume);
          resolve();
        };
        res.once("drain", resume);
        res.once("close", resume);
      });
    await new Promise((resolve) => setImmediate(resolve));
  }
  if (!res.destroyed) res.end("]}");
});
app.get(root + "/leaderboard", (_, res) =>
  res.json({ leaderboard: leaders() }),
);
app.get(root + "/chat", (_, res) => res.json({ messages: chatHistory() }));
app.post(root + "/predictions", (req, res) => {
  const user = auth(req),
    { round, innings, over, bucket } = req.body || {};
  if (
    !BUCKETS.includes(bucket) ||
    !Number.isInteger(innings) ||
    !Number.isInteger(over)
  )
    reject(400, "Choose a valid innings, over and bucket.");
  const p = atomic(() => {
    const next = openPick(state());
    if (
      !next ||
      next.innings !== innings ||
      next.over !== over ||
      (round !== undefined && round !== next.round)
    )
      reject(409, "Predictions for this over are closed.");
    const ok = db
      .prepare("INSERT OR IGNORE INTO predictions VALUES(?,?,?,?,?,NULL)")
      .run(user.id, next.round, innings, over, bucket);
    if (!ok.changes) reject(409, "Your call is already locked in.");
    return { ...next, bucket };
  });
  broadcast({ type: "leaderboard", entries: leaders() });
  res.status(201).json({ prediction: p });
});
app.post(root + "/chat", async (req, res) => {
  const u = auth(req),
    text = str(req.body?.text, 1, 320, "chat message");
  atomic(() => {
    const now = Date.now();
    db.prepare("DELETE FROM attempts WHERE at<=?").run(now - 10000);
    if (
      db.prepare("SELECT count(*) AS n FROM attempts WHERE user=?").get(u.id)
        .n >= 5
    )
      reject(429, "Five messages per ten seconds. Try again shortly.");
    db.prepare("INSERT INTO attempts VALUES(?,?)").run(u.id, now);
  });
  if (!(await moderate(text)))
    reject(422, "This message was blocked by moderation.");
  const msg = db
    .prepare(
      "INSERT INTO chat(user,name,text,at) VALUES(?,?,?,?) RETURNING id,name,text,at",
    )
    .get(u.id, u.name, text, Date.now());
  broadcast({ type: "chat", message: msg });
  res.status(201).json({ message: msg });
});
app.post(root + "/ask", async (req, res) =>
  res.json(await answer(str(req.body?.question, 1, 240, "question"), state())),
);
app.post(root + "/simulate", (req, res) => {
  if (auth(req).role !== "admin") reject(403, "Admin access required.");
  res.json({ ball: tick(true) });
});
app.get("/api/push/key", (_, res) => res.json({ publicKey }));
app.post("/api/push/subscribe", (req, res) => {
  storeSubscription(req.body || {});
  res.sendStatus(201);
});
app.post("/api/push/unsubscribe", (req, res) => {
  db.prepare("DELETE FROM subscriptions WHERE endpoint=?").run(
    str(req.body?.endpoint, 1, 2048, "endpoint"),
  );
  res.sendStatus(204);
});
app.use("/api", (req, res) =>
  res.status(404).json({ error: "Endpoint not found." }),
);
app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err.message);
  res
    .status(status)
    .json({
      error:
        status === 500 ? "Something went wrong. Please retry." : err.message,
    });
});
const server = createServer(app);
attach(server);
server.listen(
  Number(process.env.PORT ?? 3210),
  process.env.BIND_HOST || "0.0.0.0",
  () => {
    console.log("Krikbuzz listening on " + server.address().port);
    if (process.env.SIMULATOR !== "off") {
      tick();
      setInterval(() => tick(), 75).unref();
    }
  },
);
