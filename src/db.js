import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fresh } from "./cricket.js";
const dir = resolve(process.env.DATA_DIR || "data");
mkdirSync(dir, { recursive: true });
export const db = new DatabaseSync(resolve(dir, "match.sqlite"));
db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY, data TEXT NOT NULL,due INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT NOT NULL UNIQUE,name TEXT NOT NULL, hash TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'fan');
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user INTEGER REFERENCES users(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY,round INTEGER,innings INTEGER,data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ball_innings ON balls(round,innings,seq);
CREATE TABLE IF NOT EXISTS predictions(user INTEGER REFERENCES users(id), round INTEGER, innings INTEGER, over INTEGER, bucket TEXT, points INTEGER, PRIMARY KEY(user,round,innings,over));
CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY,user INTEGER REFERENCES users(id),name TEXT,text TEXT,at INTEGER);
CREATE TABLE IF NOT EXISTS attempts(user INTEGER,at INTEGER);
CREATE INDEX IF NOT EXISTS attempt_at ON attempts(at);
CREATE TABLE IF NOT EXISTS summaries(round INTEGER,innings INTEGER,data TEXT,PRIMARY KEY(round,innings));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);
CREATE TABLE IF NOT EXISTS subscriptions(endpoint TEXT PRIMARY KEY, data TEXT);`);
db.prepare("INSERT OR IGNORE INTO state VALUES(1,?,0)").run(
  JSON.stringify(fresh()),
);
export function atomic(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const v = fn();
    db.exec("COMMIT");
    return v;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export const state = () =>
  JSON.parse(db.prepare("SELECT data FROM state WHERE id=1").get().data);
export const past = (since, limit = Number.MAX_SAFE_INTEGER) =>
  db
    .prepare("SELECT data FROM balls WHERE seq>? ORDER BY seq LIMIT ?")
    .all(since, limit)
    .map((r) => JSON.parse(r.data));
export const inningsBalls = (
  round,
  innings,
  through = Number.MAX_SAFE_INTEGER,
) =>
  db
    .prepare(
      "SELECT data FROM balls WHERE round=? AND innings=? AND seq<=? ORDER BY seq",
    )
    .all(round, innings, through)
    .map((r) => JSON.parse(r.data));
export const leaders = () =>
  db
    .prepare(
      `SELECT u.id,u.name,SUM(COALESCE(p.points,0)) AS points,COUNT(p.points) AS settled,SUM(CASE WHEN p.points=10 THEN 1 ELSE 0 END) AS exact FROM predictions p JOIN users u ON u.id=p.user GROUP BY u.id ORDER BY points DESC, exact DESC, u.id`,
    )
    .all();
export const chatHistory = () =>
  db
    .prepare(
      "SELECT * FROM (SELECT id,name,text,at FROM chat ORDER BY id DESC LIMIT 50) ORDER BY id",
    )
    .all();
export const latestSummary = () => {
  const v = db
    .prepare(
      "SELECT data FROM summaries ORDER BY round DESC, innings DESC LIMIT 1",
    )
    .get();
  return v ? JSON.parse(v.data) : null;
};
