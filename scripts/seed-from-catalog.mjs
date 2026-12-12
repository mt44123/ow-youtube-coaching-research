#!/usr/bin/env node
/**
 * Extract id + url from the Kitsune research catalog into data/known-*.json
 * Usage:
 *   node scripts/seed-from-catalog.mjs [path-to-catalog.md]
 * Default catalog path (sibling repo):
 *   ../ow-kitsune-guide/research/ow-youtube-coaching-catalog.md
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeUrl } from "./lib/urls.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const defaultCatalog = path.resolve(
  ROOT,
  "..",
  "ow-kitsune-guide",
  "research",
  "ow-youtube-coaching-catalog.md"
);
const catalogPath = path.resolve(process.argv[2] || defaultCatalog);

if (!fs.existsSync(catalogPath)) {
  console.error(`Catalog not found: ${catalogPath}`);
  console.error("Pass an explicit path: node scripts/seed-from-catalog.mjs <catalog.md>");
  process.exit(1);
}

const text = fs.readFileSync(catalogPath, "utf8");
const ids = new Set();
const urls = new Set();

// Table rows: | id | value |  or | url | value |
for (const line of text.split(/\r?\n/)) {
  const idMatch = line.match(/^\|\s*id\s*\|\s*(.+?)\s*\|$/i);
  if (idMatch) {
    const id = idMatch[1].trim();
    // Skip header-ish compact tables
    if (id && id !== "channel" && !id.includes(" | ")) ids.add(id);
    continue;
  }
  const urlMatch = line.match(/^\|\s*url\s*\|\s*(.+?)\s*\|$/i);
  if (urlMatch) {
    const n = normalizeUrl(urlMatch[1]);
    if (n) urls.add(n);
  }
}

const now = new Date().toISOString();
const idsPath = path.join(ROOT, "data", "known-ids.json");
const urlsPath = path.join(ROOT, "data", "known-urls.json");

const idsPayload = {
  updated_at: now,
  source: path.relative(ROOT, catalogPath).replace(/\\/g, "/"),
  ids: [...ids].sort(),
};
const urlsPayload = {
  updated_at: now,
  source: path.relative(ROOT, catalogPath).replace(/\\/g, "/"),
  urls: [...urls].sort(),
};

fs.writeFileSync(idsPath, JSON.stringify(idsPayload, null, 2) + "\n");
fs.writeFileSync(urlsPath, JSON.stringify(urlsPayload, null, 2) + "\n");

console.log(`Seeded ${idsPayload.ids.length} ids, ${urlsPayload.urls.length} urls`);
console.log(`  from ${catalogPath}`);
console.log(`  -> ${idsPath}`);
console.log(`  -> ${urlsPath}`);
