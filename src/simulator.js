import { db, atomic, leaders } from "./db.js";
import { deliver, roll, bucket, points, BUCKETS } from "./cricket.js";
import { commentary, lines, summary } from "./ai.js";
import { notifyWicket } from "./push.js";
import { broadcast } from "./hub.js";
export const interval = Math.max(
  100,
  Math.min(2850, Number(process.env.BALL_INTERVAL_MS) || 2500),
);
export function tick(force = false) {
  const now = Date.now();
  if (!force && db.prepare("SELECT due FROM state WHERE id=1").get().due > now)
    return;
  const saved = atomic(() => {
    const row = db.prepare("SELECT data,due FROM state WHERE id=1").get();
    if (!force && row.due > now) return null;
    const b = deliver(JSON.parse(row.data), roll(), now);
    b.commentary = lines(b).batter;
    b.commentarySource = "delivery";
    db.prepare("INSERT INTO balls VALUES(?,?,?,?)").run(
      b.seq,
      b.round,
      b.innings,
      JSON.stringify(b),
    );
    db.prepare("UPDATE state SET data=?,due=? WHERE id=1").run(
      JSON.stringify(b.score),
      now + interval,
    );
    if (b.completedRuns !== null) {
      const actual = bucket(b.completedRuns);
      for (const pick of BUCKETS)
        db.prepare(
          "UPDATE predictions SET points=? WHERE round=? AND innings=? AND over=? AND bucket=? AND points IS NULL",
        ).run(points(pick, actual), b.round, b.innings, b.over, pick);
      if (b.score.ended)
        db.prepare(
          "DELETE FROM predictions WHERE round=? AND innings=? AND over>? AND points IS NULL",
        ).run(b.round, b.innings, b.over);
    }
    return b;
  });
  if (!saved) return;
  broadcast(saved);
  if (saved.completedRuns !== null)
    broadcast({ type: "leaderboard", entries: leaders() });
  if (saved.wicket) notifyWicket(saved);
  void commentary(saved)
    .then((result) => {
      const enriched = { ...saved, ...result };
      db.prepare("UPDATE balls SET data=? WHERE seq=?").run(
        JSON.stringify(enriched),
        saved.seq,
      );
      broadcast({ type: "commentary", seq: saved.seq, ...result });
    })
    .catch((e) => console.error("Commentary update failed", e.message));
  if (saved.score.ended)
    void summary(saved.score)
      .then((data) => {
        db.prepare("INSERT OR REPLACE INTO summaries VALUES(?,?,?)").run(
          saved.round,
          saved.innings,
          JSON.stringify(data),
        );
        broadcast({ type: "summary", data });
      })
      .catch((e) => console.error("Summary failed", e.message));
  return saved;
}
