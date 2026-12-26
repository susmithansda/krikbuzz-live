// Run against an isolated fixture, including real WebSockets, a sign-up, and a warm offline reload.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
const dir = await mkdtemp(join(tmpdir(), "krikbuzz-browser-"));
const server = spawn(process.execPath, ["src/server.js"], {
  env: {
    ...process.env,
    PORT: "0",
    DATA_DIR: dir,
    AI_BASE_URL: "",
    REDIS_URL: "",
    BIND_HOST: "127.0.0.1",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  const port = await new Promise((res, rej) => {
    server.stdout.on("data", (b) => {
      const m = String(b).match(/listening on (\d+)/);
      if (m) res(m[1]);
    });
    server.once("error", rej);
    server.once("exit", () => rej(Error("Fixture exited")));
  });
  browser = await chromium.launch({
    headless: true,
    ...(process.env.BROWSER_CHANNEL
      ? { channel: process.env.BROWSER_CHANNEL }
      : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + port);
  await page.waitForSelector(".delivery");
  await page.locator("#account").click();
  await page.locator("#switch").click();
  await page.locator("#name").fill("Test fan");
  await page.locator("#email").fill("ui@example.test");
  await page.locator("#password").fill("browser-test-pass");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page.waitForSelector("dialog:not([open])", { state: "attached" });
  await page.locator('[data-bucket="6-10"]').click();
  await page.locator("#predict").click();
  await page.waitForFunction(() =>
    document.querySelector("#predict").textContent.includes("locked"),
  );
  await page.locator("#navLeaders").click();
  assert.match(await page.locator("#dialogbody").innerText(), /Test fan/);
  await page.keyboard.press("Escape");
  await page.locator("#chatText").fill("Great over!");
  await page.getByRole("button", { name: "Send chat message" }).click();
  await page.waitForSelector(".message");
  assert.match(await page.locator("#messages").innerText(), /Great over!/);
  await page.locator('[data-fan="ask"]').click();
  await page.getByRole("button", { name: "Who is the top scorer?" }).click();
  await page.waitForFunction(() =>
    document.querySelector("#answer").textContent.includes("Ball log #"),
  );
  // Exercise the recognition callback without recording the tester's microphone.
  await page.evaluate(() => {
    window.SpeechRecognition = class {
      start() {
        this.onresult({results: [[{transcript: "What is the run rate?"}]]});
      }
    };
  });
  await page.locator("#voice").click();
  await page.waitForFunction(() => document.querySelector("#answer").textContent.includes("runs per over"));
  await page.locator('[data-view="score"]').click();
  assert.ok((await page.locator(".statline").count()) > 1);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector(".teamrow");
  await page.locator('[data-view="score"]').click();
  assert.match(await page.locator("#score").innerText(), /Total/);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Mobile signup, prediction, ranking, chat, question, scorecard and offline reload passed.",
  );
} finally {
  await browser?.close();
  const done = once(server, "exit");
  server.kill();
  await done;
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
