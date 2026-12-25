import { readFile } from "node:fs/promises";
import path from "node:path";

import { strToU8, zipSync } from "fflate";

import { isResourceManagementEnabled } from "@/services/resource-management";

import { buildManifest, FILES, toOrigins } from "../../extension/package.mjs";

const siteUrl = () => process.env.RESOURCE_MANAGEMENT_SITE_URL?.trim() || null;

/** True when people can download the browser extension here. */
export const isExtensionAvailable = () => isResourceManagementEnabled() && siteUrl() !== null;

/** Where people sign in for the extension, or null when it isn't offered here. */
export const getSignInUrl = () => (isExtensionAvailable() ? toOrigins(siteUrl() ?? "")[0] : null);

/** The extension as a zip, set up for this TimeWise. */
export async function zipExtension(timewiseOrigin: string) {
  const resourceManagement = toOrigins(siteUrl() ?? "");
  const timewise = [
    ...new Set([timewiseOrigin, ...toOrigins(process.env.TIMEWISE_URLS || timewiseOrigin)]),
  ];

  // Not in a folder of their own, because unzipping already makes one from the name of the zip
  const files: Record<string, Uint8Array> = {
    "manifest.json": strToU8(buildManifest({ resourceManagement, timewise })),
  };
  for (const file of FILES) {
    // Copied into a plain array, because fflate doesn't recognise Node's own kind
    files[file] = new Uint8Array(await readFile(path.join(process.cwd(), "extension", file)));
  }
  return zipSync(files);
}
