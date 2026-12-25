// Builds the browser extension into extension/dist, to load in your own browser, and a zip to
// send to other people. The site addresses come from the environment, .env.local or .env, so they
// stay out of this public repository.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strToU8, zipSync } from "fflate";

import { buildManifest, FILES, toOrigins } from "../extension/package.mjs";

// The first one that has a setting counts, as in Next.js
for (const file of [".env.local", ".env"]) if (existsSync(file)) process.loadEnvFile(file);

const read = (name, fallback) => {
  const value = process.env[name] || fallback;
  if (!value) {
    console.error(`Set ${name} in .env or .env.local first. See "Browser extension" in README.md.`);
    process.exit(1);
  }
  return toOrigins(value);
};

const resourceManagement = read("RESOURCE_MANAGEMENT_SITE_URL");
const timewise = read("TIMEWISE_URLS", "http://localhost:9002");
const source = "extension";
const output = process.argv[2] ?? path.join(source, "dist");

for (const file of FILES) {
  mkdirSync(path.dirname(path.join(output, file)), { recursive: true });
  cpSync(path.join(source, file), path.join(output, file));
}
writeFileSync(path.join(output, "manifest.json"), buildManifest({ resourceManagement, timewise }));
console.log(`Extension built in ${output} for ${timewise.join(", ")}`);

// The zip only runs on the live site, not on a developer's computer
const live = timewise.filter((origin) => origin.startsWith("https://"));
if (live.length > 0) {
  const files = Object.fromEntries(
    FILES.map((file) => [file, new Uint8Array(readFileSync(path.join(source, file)))])
  );
  files["manifest.json"] = strToU8(buildManifest({ resourceManagement, timewise: live }));
  // Beside the folder, not in it
  const zip = `${output}/../timewise-extension.zip`;
  writeFileSync(zip, zipSync(files));
  console.log(`Zip to share saved as ${path.normalize(zip)}`);
}
