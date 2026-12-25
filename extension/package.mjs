// What goes into the browser extension. Used by scripts/build-extension.mjs and by the download in
// TimeWise, so both always give people the same thing.
export const VERSION = "1.0.0";

const ICON_SIZES = [16, 32, 48, 128];

/** Files in this folder that are part of the extension. The manifest is added to them. */
export const FILES = [
  "background.js",
  "resource-management.js",
  "timewise.js",
  "HOW-TO-INSTALL.txt",
  ...ICON_SIZES.map((size) => `icons/${size}.png`),
];

/** Reads site addresses separated by commas, such as "https://a.example, https://b.example". */
export const toOrigins = (/** @type {string} */ value) =>
  value.split(",").map((url) => new URL(url.trim()).origin);

/** @param {{ resourceManagement: string[], timewise: string[] }} sites */
export function buildManifest({ resourceManagement, timewise }) {
  const icons = Object.fromEntries(ICON_SIZES.map((size) => [size, `icons/${size}.png`]));
  const manifest = {
    manifest_version: 3,
    name: "TimeWise Attendance Sync",
    version: VERSION,
    description: "Connects TimeWise to your own Resource Management attendance.",
    minimum_chrome_version: "116",
    icons,
    permissions: ["storage"],
    background: { service_worker: "background.js" },
    // background.js reads the two site lists from here, in this order
    content_scripts: [
      { matches: resourceManagement.map((o) => `${o}/*`), js: ["resource-management.js"] },
      { matches: timewise.map((o) => `${o}/*`), js: ["timewise.js"] },
    ],
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
