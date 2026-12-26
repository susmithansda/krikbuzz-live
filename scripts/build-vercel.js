import { cpSync, readFileSync, writeFileSync } from "node:fs";

const config = JSON.parse(readFileSync("vercel.json", "utf8"));
const upstream = config.rewrites.find((rule) => rule.source === "/api/:path*");
const socketHost = new URL(upstream.destination).host;

cpSync("public", "dist", { recursive: true });
const index = readFileSync("public/index.html", "utf8").replace(
  "<head>",
  `<head>\n    <meta name="match-socket-host" content="${socketHost}" />`,
);
writeFileSync("dist/index.html", index);
