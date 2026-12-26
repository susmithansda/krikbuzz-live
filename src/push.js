import * as webpush from "web-push";
import { db, atomic } from "./db.js";
import { reject } from "./auth.js";
const keys = atomic(() => {
  let row = db.prepare("SELECT value FROM settings WHERE key='vapid'").get();
  if (row) return JSON.parse(row.value);
  const k = webpush.generateVAPIDKeys();
  db.prepare("INSERT INTO settings VALUES(?,?)").run(
    "vapid",
    JSON.stringify(k),
  );
  return k;
});
webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || "https://example.org/krikbuzz",
  keys.publicKey,
  keys.privateKey,
);
export const publicKey = keys.publicKey;
export function storeSubscription(s) {
  let url;
  try {
    url = new URL(s.endpoint);
  } catch {
    reject(400, "Invalid push endpoint.");
  }
  const host = url.hostname;
  const known =
    host === "fcm.googleapis.com" ||
    host === "updates.push.services.mozilla.com" ||
    host.endsWith(".push.services.mozilla.com") ||
    host === "web.push.apple.com" ||
    host.endsWith(".notify.windows.com");
  if (
    !known ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !/^[-_A-Za-z0-9]{87}=?$/.test(s.keys?.p256dh) ||
    !/^[-_A-Za-z0-9]{22}={0,2}$/.test(s.keys?.auth)
  )
    reject(400, "Unsupported push subscription.");
  db.prepare("INSERT OR REPLACE INTO subscriptions VALUES(?,?)").run(
    url.href,
    JSON.stringify({ endpoint: url.href, keys: s.keys }),
  );
}
export function notifyWicket(b) {
  const payload = JSON.stringify({
    title: "Wicket â€¢ Krikbuzz Live",
    body:
      b.batter +
      " is out. " +
      b.score.runs +
      "/" +
      b.score.wickets +
      " after " +
      b.score.overs +
      " overs.",
    tag: "wicket-" + b.seq,
  });
  for (const row of db.prepare("SELECT * FROM subscriptions").all()) {
    webpush
      .sendNotification(JSON.parse(row.data), payload, {
        TTL: 60,
        timeout: 4000,
      })
      .catch((e) => {
        if ([404, 410].includes(e.statusCode))
          db.prepare("DELETE FROM subscriptions WHERE endpoint=?").run(
            row.endpoint,
          );
      });
  }
}
