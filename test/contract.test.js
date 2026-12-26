import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { WebSocket } from "ws";
import { bucket, points } from "../src/cricket.js";
test(
  "HTTP contract, auth, prediction races, chat, grounded answers, live replay and restart",
  { timeout: 60000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "krikbuzz-test-"));
    let child, base, db;
    const sockets = [];
    async function start() {
      child = spawn(process.execPath, ["src/server.js"], {
        env: {
          ...process.env,
          PORT: "0",
          BIND_HOST: "127.0.0.1",
          DATA_DIR: dir,
          SIMULATOR: "off",
          AI_BASE_URL: "",
          REDIS_URL: "",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      const port = await new Promise((resolve, reject) => {
        child.stdout.on("data", (buf) => {
          const m = String(buf).match(/listening on (\d+)/);
          if (m) resolve(m[1]);
        });
        child.once("error", reject);
        child.once("exit", (code) => reject(Error("Service exited: " + code)));
      });
      base = "http://127.0.0.1:" + port;
    }
    const stop = async () => {
      if (child?.exitCode === null && child?.signalCode === null) {
        const done = once(child, "exit");
        child.kill();
        await done;
      }
    };
    t.after(async () => {
      sockets.forEach((s) => s.terminate());
      db?.close();
      await stop();
      await rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    });
    await start();
    db = new DatabaseSync(join(dir, "match.sqlite"));
    async function call(path, body, token) {
      const r = await fetch(base + "/api/" + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, ...(await r.json().catch(() => ({}))) };
    }
    const match = (part, body, token) =>
      call("matches/demo/" + part, body, token);
    assert.equal((await call("health")).status, "ok");
    assert.equal((await call("matches")).matches[0].id, "demo");
    assert.equal((await call("matches/other/balls")).status, 404);
    const fan = {
      name: "Boundary fan",
      email: "fan@example.test",
      password: "test-password-123",
      role: "admin",
    };
    const signup = await call("auth/signup", fan);
    assert.ok(signup.token);
    assert.equal(signup.user.role, "fan");
    assert.equal(signup.user.hash, undefined);
    assert.equal((await call("auth/signup", fan)).status, 409);
    assert.equal(
      (await call("auth/login", { ...fan, password: "wrong-pass" })).status,
      401,
    );
    const token = (await call("auth/login", fan)).token;
    assert.ok(token);
    assert.equal((await match("simulate", {})).status, 401);
    assert.equal((await match("simulate", {}, token)).status, 403);
    const admin = await call("auth/signup", {
      ...fan,
      email: "official@example.test",
    });
    db.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.user.id);
    let ws = new WebSocket(
      base.replace("http", "ws") + "/ws?matchId=demo&since=0",
    );
    sockets.push(ws);
    await once(ws, "open");
    let seen = [];
    ws.on("message", (r) => {
      const e = JSON.parse(r);
      if (e.type === "ball") seen.push(e.seq);
    });
    const pick = { innings: 1, over: 1, bucket: "6-10" };
    const race = await Promise.all([
      match("predictions", pick, token),
      match("predictions", pick, token),
    ]);
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
    assert.equal(
      (await match("predictions", { ...pick, bucket: "100" }, token)).status,
      400,
    );
    let b = (await match("simulate", {}, admin.token)).ball;
    assert.equal(b.seq, 1);
    assert.equal((await match("predictions", pick, admin.token)).status, 409);
    while (b.completedRuns === null)
      b = (await match("simulate", {}, admin.token)).ball;
    const rank = (await match("leaderboard")).leaderboard[0];
    assert.equal(rank.points, points("6-10", bucket(b.completedRuns)));
    assert.equal(rank.settled, 1);
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(
      seen,
      Array.from({ length: b.seq }, (_, i) => i + 1),
    );
    const last = b.seq;
    ws.close();
    await once(ws, "close");
    for (let i = 0; i < 4; i++) await match("simulate", {}, admin.token);
    seen = [];
    ws = new WebSocket(
      base.replace("http", "ws") + "/ws?matchId=demo&since=" + last,
    );
    sockets.push(ws);
    ws.on("message", (r) => {
      const e = JSON.parse(r);
      if (e.type === "ball") seen.push(e.seq);
    });
    await once(ws, "open");
    await match("simulate", {}, admin.token);
    await new Promise((r) => setTimeout(r, 80));
    assert.deepEqual(
      seen,
      [1, 2, 3, 4, 5].map((i) => last + i),
    );
    const balls = (await match("balls?since=" + last)).balls;
    assert.deepEqual(
      balls.map((b) => b.seq),
      seen,
    );
    assert.equal((await match("balls?since=-3")).status, 400);
    const refusal = await match("ask", { question: "Who will win tomorrow?" });
    assert.match(refusal.answer, /cannot answer/);
    assert.equal(refusal.source, "guardrail");
    const current = (await call("matches")).matches[0].score;
    assert.match(
      (await match("ask", { question: "What is the score?" })).answer,
      new RegExp(current.runs + " runs for " + current.wickets),
    );
    const top = await match("ask", { question: "Who is the top scorer?" });
    assert.match(top.answer, /runs in this match/);
    assert.equal(
      (await match("chat", { text: "You idiot" }, admin.token)).status,
      422,
    );
    for (let i = 0; i < 5; i++)
      assert.equal(
        (await match("chat", { text: "Great over " + i }, token)).status,
        201,
      );
    assert.equal((await match("chat", { text: "again" }, token)).status, 429);
    assert.equal((await match("chat")).messages.length, 5);
    ws.terminate();
    await stop();
    await start();
    assert.equal((await call("auth/me", undefined, token)).user.name, fan.name);
    assert.equal((await match("chat")).messages.length, 5);
    assert.deepEqual(
      (await match("balls?since=" + last)).balls.map((b) => b.seq),
      seen,
    );
    assert.equal(
      (await match("leaderboard")).leaderboard[0].points,
      rank.points,
    );
    assert.equal((await call("auth/logout", {}, token)).status, 204);
    assert.equal((await call("auth/me", undefined, token)).status, 401);
  },
);
