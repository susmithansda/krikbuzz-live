import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fresh, deliver } from "../src/cricket.js";
test("invented model statistics are discarded, unsupported questions refused, invalid moderation fails closed", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "krikbuzz-ai-"));
  process.env.DATA_DIR = dir;
  const provider = createServer((req, res) => {
    req.resume();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [{ message: { content: "The batter scored 9999 runs." } }],
      }),
    );
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  process.env.AI_BASE_URL = "http://127.0.0.1:" + provider.address().port;
  const { answer, commentary, moderate, summary } = await import(
    "../src/ai.js"
  );
  const { db } = await import("../src/db.js");
  t.after(async () => {
    await new Promise((r) => provider.close(r));
    db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const b = deliver(fresh(), "4");
  const line = await commentary(b);
  assert.equal(line.commentarySource, "rules");
  assert.doesNotMatch(line.commentary, /9999/);
  const q = await answer("What is the score?", b.score);
  assert.equal(q.source, "rules");
  assert.match(q.answer, /4 runs for 0/);
  assert.equal(
    (await answer("What is the score in another tournament?", b.score)).source,
    "guardrail",
  );
  await assert.rejects(() => moderate("Great cricket!"), { status: 503 });
  let end = b.score;
  for (let i = 0; i < 29; i++) end = deliver(end, "0").score;
  const recap = await summary(end);
  assert.equal(recap.highlights.length, 3);
  assert.equal(recap.source, "rules");
});
