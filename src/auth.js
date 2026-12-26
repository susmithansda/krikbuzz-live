import {
  randomBytes,
  scrypt as derive,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { db } from "./db.js";
const scrypt = promisify(derive);
const digest = (s) => createHash("sha256").update(s).digest("hex");
export function reject(status, message) {
  throw Object.assign(new Error(message), { status });
}
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await scrypt(password, salt, 64)).toString("hex");
}
const dummy = await hashPassword(randomBytes(32).toString("hex"));
export async function verify(password, hash = dummy) {
  const [salt, key] = hash.split(":");
  return timingSafeEqual(
    await scrypt(password, salt, 64),
    Buffer.from(key, "hex"),
  );
}
export function issue(user) {
  const token = randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
    digest(token),
    user.id,
    Date.now() + 7 * 86400000,
  );
  return {
    token,
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
  };
}
export function viewer(req) {
  const token = req.headers.authorization?.match(
    /^Bearer ([A-Za-z0-9_-]+)$/,
  )?.[1];
  return (
    token &&
    db
      .prepare(
        "SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND expires>?",
      )
      .get(digest(token), Date.now())
  );
}
export const auth = (req) =>
  viewer(req) || reject(401, "Sign in to join the match.");
export const logout = (req) =>
  db
    .prepare("DELETE FROM sessions WHERE token=?")
    .run(digest(req.headers.authorization?.slice(7) || ""));
