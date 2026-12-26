import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";
import { createClient } from "redis";
test(
  "two hubs relay chat over Redis and share one ordered simulator",
  { skip: !process.env.TEST_REDIS_URL, timeout: 20000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "krikbuzz-cluster-")),
      channel = "krikbuzz:test:" + crypto.randomUUID();
    const children = [],
      ports = [],
      inboxes = [],
      sockets = [];
    const observer = createClient({ url: process.env.TEST_REDIS_URL });
    await observer.connect();
    t.after(async () => {
      sockets.forEach((s) => s.terminate());
      await Promise.all(
        children.map(async (c) => {
          const done = once(c, "exit");
          c.kill();
          await done;
        }),
      );
      await observer.quit();
      await rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    });
    for (let i = 0; i < 2; i++) {
      const proc = spawn(process.execPath, ["src/server.js"], {
        env: {
          ...process.env,
          DATA_DIR: dir,
          BIND_HOST: "127.0.0.1",
          PORT: "0",
          REDIS_URL: process.env.TEST_REDIS_URL,
          REDIS_CHANNEL: channel,
          BALL_INTERVAL_MS: "450",
          AI_BASE_URL: "",
        },
        stdio: ["ignore", "pipe", "inherit"],
      });
      children.push(proc);
      const port = await new Promise((res, rej) => {
        proc.stdout.on("data", (b) => {
          const m = String(b).match(/listening on (\d+)/);
          if (m) res(m[1]);
        });
        proc.once("error", rej);
        proc.once("exit", () => rej(Error("Hub exited")));
      });
      ports.push(port);
      const ws = new WebSocket(
        "ws://127.0.0.1:" + port + "/ws?matchId=demo&since=0",
      );
      sockets.push(ws);
      const inbox = [];
      inboxes.push(inbox);
      ws.on("message", (buf) => inbox.push(JSON.parse(buf)));
      await once(ws, "open");
    }
    for (let attempt = 0; attempt < 30; attempt++) {
      if (Number((await observer.pubSubNumSub(channel))[channel]) === 2) break;
      await delay(100);
    }
    assert.equal(Number((await observer.pubSubNumSub(channel))[channel]), 2);
    async function post(path, body, token) {
      const res = await fetch("http://127.0.0.1:" + ports[0] + "/api/" + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(body),
      });
      assert.ok(res.ok);
      return res.json();
    }
    const u = await post("auth/signup", {
      name: "Relay test",
      email: "relay@example.test",
      password: "relay-test-pass",
    });
    await post("matches/demo/chat", { text: "Testing the relay" }, u.token);
    await delay(1600);
    for (const inbox of inboxes) {
      assert.equal(inbox.filter((e) => e.type === "chat").length, 1);
      const balls = inbox.filter((e) => e.type === "ball");
      assert.ok(balls.length >= 3);
      assert.deepEqual(
        balls.map((b) => b.seq),
        balls.map((b, i) => i + 1),
      );
      for (let i = 1; i < balls.length; i++)
        assert.ok(balls[i].at - balls[i - 1].at >= 445);
    }
  },
);
