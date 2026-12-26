import test from "node:test";
import assert from "node:assert/strict";
import { fresh, deliver, openPick, points, bucket } from "../src/cricket.js";
test("wides and no-balls add extras and lock an over without consuming a legal ball", () => {
  let s = fresh();
  assert.equal(openPick(s).over, 1);
  for (const outcome of ["Wd", "Nb"]) s = deliver(s, outcome).score;
  assert.equal(s.runs, 2);
  assert.equal(s.overs, "0.0");
  assert.equal(openPick(s).over, 2);
  assert.deepEqual(s.batting, Array(11).fill(0));
  for (const outcome of ["1", "2", "0", "4", "6", "W"])
    s = deliver(s, outcome).score;
  assert.equal(s.runs, 15);
  assert.equal(s.wickets, 1);
  assert.equal(s.overs, "1.0");
  assert.equal(s.runRate, 15);
  assert.equal(s.history[0].runs, 15);
  assert.equal(
    s.faced.reduce((a, b) => a + b),
    6,
  );
});
test("end an innings, finish a chase on an extra, then loop with global sequence intact", () => {
  let s = fresh();
  for (let i = 0; i < 30; i++) s = deliver(s, "0").score;
  assert.ok(s.ended);
  assert.equal(s.seq, 30);
  assert.deepEqual(openPick(s), { round: 1, innings: 2, over: 1 });
  s = deliver(s, "Wd").score;
  assert.equal(s.target, 1);
  assert.ok(s.ended);
  assert.equal(s.innings, 2);
  s = deliver(s, "1").score;
  assert.equal(s.round, 2);
  assert.equal(s.seq, 32);
  assert.equal(s.innings, 1);
});
test("all out settles the partial over and changes sides", () => {
  let b,
    s = fresh();
  for (let i = 0; i < 10; i++) {
    b = deliver(s, "W");
    s = b.score;
  }
  assert.equal(s.wickets, 10);
  assert.ok(s.ended);
  assert.equal(b.completedRuns, 0);
  assert.equal(s.history.length, 2);
  assert.equal(deliver(s, "0").score.team, 1 - s.team);
});
test("prediction boundary values and adjacent buckets", () => {
  assert.deepEqual([0, 5, 6, 10, 11, 30].map(bucket), [
    "0-5",
    "0-5",
    "6-10",
    "6-10",
    "11+",
    "11+",
  ]);
  assert.deepEqual(
    ["0-5", "6-10", "11+"].map((v) => points(v, "11+")),
    [0, 3, 10],
  );
});
