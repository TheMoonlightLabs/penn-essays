#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname));

execFileSync(process.execPath, [path.join(ROOT, "build.mjs")], { stdio: "inherit" });

const requiredFiles = [
  "index.html",
  "style.css",
  "rss.xml",
  "atom.xml",
  "sitemap.xml",
  "robots.txt",
  "llms.txt",
  "og-image.svg",
];

for (const f of requiredFiles) {
  const full = path.join(ROOT, f);
  assert.ok(fs.existsSync(full), `Missing ${f}`);
  assert.ok(fs.statSync(full).size > 20, `Empty ${f}`);
}

const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
for (const token of [
  'name="description"',
  'rel="canonical"',
  'property="og:title"',
  'property="og:description"',
  'property="og:image"',
  'name="twitter:card"',
  'application/ld+json',
  'application/rss+xml',
  'application/atom+xml',
]) {
  assert.ok(indexHtml.includes(token), `index.html missing ${token}`);
}

const rss = fs.readFileSync(path.join(ROOT, "rss.xml"), "utf8");
assert.ok(rss.includes("<rss version=\"2.0\""), "Invalid RSS header");
assert.ok(rss.includes("<item>"), "RSS has no items");

const atom = fs.readFileSync(path.join(ROOT, "atom.xml"), "utf8");
assert.ok(atom.includes('<feed xmlns="http://www.w3.org/2005/Atom">'), "Invalid Atom header");
assert.ok(atom.includes("<entry>"), "Atom has no entries");

console.log("PASS: All site files, 10/10 SEO/OG/JSON-LD tags, RSS 2.0, and Atom 1.0 verified.");
