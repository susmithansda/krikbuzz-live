import { db } from "../src/db.js";
const email = process.argv[2]?.trim().toLowerCase();
if (
  !email ||
  !db.prepare("UPDATE users SET role='admin' WHERE email=?").run(email).changes
) {
  console.error("Sign up first, then run npm run admin -- your-email");
  process.exitCode = 1;
} else console.log("Admin role granted.");
