// Builds the browser extension into extension/dist. The site addresses come from the environment
// or .env.local, so they stay out of this public repository.
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const toOrigins = (name, fallback) => {
  const value = process.env[name] || fallback;
  if (!value) {
    console.error(`Set ${name} in .env.local first. See "Browser extension" in README.md.`);
    process.exit(1);
  }
  return value.split(",").map((url) => new URL(url.trim()).origin);
};

const resourceManagement = toOrigins("RESOURCE_MANAGEMENT_SITE_URL");
const timewise = toOrigins("TIMEWISE_URLS", "http://localhost:9002");
const source = "extension";
const output = process.argv[2] ?? path.join(source, "dist");
const scripts = ["background.js", "resource-management.js", "timewise.js"];

const manifest = {
  manifest_version: 3,
  name: "TimeWise Attendance Sync",
  version: "1.0.0",
  description: "Connects TimeWise to your own Resource Management attendance.",
  minimum_chrome_version: "116",
  permissions: ["storage"],
  background: { service_worker: "background.js" },
  // background.js reads the two site lists from here, in this order
  content_scripts: [
    { matches: resourceManagement.map((o) => `${o}/*`), js: ["resource-management.js"] },
    { matches: timewise.map((o) => `${o}/*`), js: ["timewise.js"] },
  ],
};

mkdirSync(output, { recursive: true });
for (const script of scripts) cpSync(path.join(source, script), path.join(output, script));
writeFileSync(path.join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Extension built in ${output} for ${timewise.join(", ")}`);
