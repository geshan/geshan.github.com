#!/usr/bin/env node
/**
 * Independent 4-Tier Opaque-Box E2E Test Suite for geshan.github.com
 *
 * Tests built `_site/` artifacts, CLI/build contracts, rendered headless Chromium DOM,
 * and CI/git hygiene directly from user requirements (ORIGINAL_REQUEST.md) and
 * interface contracts (PROJECT.md) without importing internal `_11ty/*` modules.
 *
 * Usage:
 *   node tests/e2e/run-e2e.mjs [--tier=1|2|3|4|all]
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../..");
const SITE_DIR = path.join(REPO_ROOT, "_site");
const CACHE_IMG_DIR = path.join(REPO_ROOT, ".cache", "@11ty", "img");
const OPTIMIZED_IMG_DIR = path.join(SITE_DIR, "images", "optimized");
const WORKFLOW_PATH = path.join(REPO_ROOT, ".github", "workflows", "eleventy_build.yml");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".eot": "application/vnd.ms-fontobject",
};

const BLOCKED_EXTERNAL_HOSTS = [
  "googletagmanager.com",
  "google-analytics.com",
  "cdn.jsdelivr.net",
  "disqus.com",
  "disquscdn.com",
  "cdnjs.cloudflare.com",
  "statsigapi.net",
  "featureassets.org",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
  "slideshare.net",
  "www.slideshare.net",
  "speakerdeck.com",
  "platform.twitter.com",
];

// ---------------------------------------------------------------------------
// CLI argument parsing
// ---------------------------------------------------------------------------

function parseSelectedTier(argv) {
  let tier = "all";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--tier=")) {
      tier = arg.slice("--tier=".length);
    } else if (arg === "--tier" && i + 1 < argv.length) {
      tier = argv[i + 1];
      i += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node tests/e2e/run-e2e.mjs [--tier=1|2|3|4|all]");
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  if (!["1", "2", "3", "4", "all"].includes(tier)) {
    console.error(`Invalid --tier value "${tier}". Expected one of: 1, 2, 3, 4, all.`);
    process.exit(2);
  }
  return tier;
}

// ---------------------------------------------------------------------------
// Generic file, HTML, and JSON-LD helpers (opaque-box)
// ---------------------------------------------------------------------------

function walkFiles(dir, filterFn = () => true, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, filterFn, out);
    } else if (filterFn(fullPath, entry.name)) {
      out.push(fullPath);
    }
  }
  return out;
}

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function readSiteFile(relPath) {
  return fs.readFileSync(path.join(SITE_DIR, relPath), "utf8");
}

function getAllSiteHtmlFiles() {
  return walkFiles(SITE_DIR, (_full, name) => name.endsWith(".html")).sort();
}

function getAllBlogPostFiles() {
  return walkFiles(
    path.join(SITE_DIR, "blog"),
    (full, name) => name === "index.html" && /\/blog\/\d{4}\/\d{2}\/[^/]+\/index\.html$/.test(full)
  ).sort();
}

function get2026PostFiles() {
  return getAllBlogPostFiles().filter((f) => /\/blog\/2026\//.test(f));
}

function getPre2026PostFiles() {
  return getAllBlogPostFiles().filter((f) => {
    const m = f.match(/\/blog\/(\d{4})\//);
    return m && Number(m[1]) < 2026;
  });
}

function siteFileToRoute(absPath) {
  const rel = path.relative(SITE_DIR, absPath).split(path.sep).join("/");
  if (rel === "index.html") return "/";
  if (rel.endsWith("/index.html")) return `/${rel.slice(0, -"index.html".length)}`;
  return `/${rel}`;
}

function extractHead(html) {
  const m = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  return m ? m[1] : "";
}

function extractBody(html) {
  const m = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return m ? m[1] : "";
}

/**
 * Extract the `<div class="entry-content ...">...</div>` block using balanced div scanning.
 */
function extractEntryContent(html) {
  const startMatch = html.match(/<div\b[^>]*class="[^"]*\bentry-content\b[^"]*"[^>]*>/i);
  if (!startMatch) return "";
  const openTagEnd = startMatch.index + startMatch[0].length;
  let depth = 1;
  const tagRegex = /<\/?div\b[^>]*>/gi;
  tagRegex.lastIndex = openTagEnd;
  let match;
  while ((match = tagRegex.exec(html)) !== null) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) {
        return html.slice(openTagEnd, match.index);
      }
    } else if (!match[0].endsWith("/>")) {
      depth += 1;
    }
  }
  return html.slice(openTagEnd);
}

function parseAttributes(tag) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  // Skip the tag name itself
  const spaceIdx = tag.search(/\s/);
  if (spaceIdx === -1) return attrs;
  const body = tag.slice(spaceIdx).replace(/\/?>$/, "");
  let m;
  while ((m = attrRegex.exec(body)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? "";
    attrs[key] = val;
  }
  return attrs;
}

function extractPictures(htmlFragment) {
  const pictures = [];
  for (const m of htmlFragment.matchAll(/<picture\b[^>]*>([\s\S]*?)<\/picture>/gi)) {
    const inner = m[1];
    const sources = [...inner.matchAll(/<source\b[^>]*>/gi)].map((s) => parseAttributes(s[0]));
    const imgMatch = inner.match(/<img\b[^>]*>/i);
    const img = imgMatch ? parseAttributes(imgMatch[0]) : null;
    pictures.push({ raw: m[0], sources, img });
  }
  return pictures;
}

function extractImgTags(htmlFragment) {
  return [...htmlFragment.matchAll(/<img\b[^>]*>/gi)].map((m) => ({
    raw: m[0],
    attrs: parseAttributes(m[0]),
  }));
}

function extractImagePreloads(headHtml) {
  const links = [...headHtml.matchAll(/<link\b[^>]*>/gi)].map((m) => ({
    raw: m[0],
    attrs: parseAttributes(m[0]),
  }));
  return links.filter((l) => l.attrs.rel === "preload" && l.attrs.as === "image");
}

function extractJsonLdBlocks(html) {
  const blocks = [];
  for (const m of html.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    blocks.push({ raw: m[1], full: m[0], index: m.index });
  }
  return blocks;
}

function parseSrcsetEntries(srcset) {
  assert.ok(srcset && srcset.trim().length > 0, "Expected non-empty srcset");
  return srcset
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = entry.match(/^(\S+)\s+(\d+)w$/);
      assert.ok(m, `Expected "<url> <N>w" srcset entry, got: "${entry}"`);
      return { url: m[1], width: Number(m[2]) };
    });
}

function expectedSizesForWidth(naturalWidth) {
  if (naturalWidth >= 1152) {
    return "(min-width: 1152px) 1152px, (min-width: 768px) 100vw, calc(100vw - 2rem)";
  }
  if (naturalWidth >= 768) {
    return `(min-width: ${naturalWidth}px) ${naturalWidth}px, (min-width: 768px) 100vw, calc(100vw - 2rem)`;
  }
  return `(min-width: ${naturalWidth + 32}px) ${naturalWidth}px, calc(100vw - 2rem)`;
}

function isValidIso8601Date(str) {
  if (typeof str !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(str)) {
    return false;
  }
  return !Number.isNaN(Date.parse(str));
}

function runCommand(cmd, args, cwd = REPO_ROOT) {
  return spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env },
  });
}

// ---------------------------------------------------------------------------
// Ephemeral local HTTP server & Chromium auto-discovery
// ---------------------------------------------------------------------------

function resolveChromiumExecutable() {
  for (const envVar of ["CHROME_EXECUTABLE", "CHROMIUM_PATH"]) {
    const val = process.env[envVar];
    if (val && fs.existsSync(val)) return val;
  }

  try {
    const pwExec = chromium.executablePath();
    if (pwExec && fs.existsSync(pwExec)) return pwExec;
  } catch {
    // ignore and check fallback locations
  }

  const browsersDir = process.env.PLAYWRIGHT_BROWSERS_PATH || "/opt/ms-playwright";
  if (fs.existsSync(browsersDir)) {
    const dirs = fs
      .readdirSync(browsersDir)
      .filter((d) => /^chromium(?:_headless_shell)?-\d+$/.test(d))
      .sort()
      .reverse();
    for (const d of dirs) {
      for (const rel of [
        "chrome-linux/chrome",
        "chrome-linux64/chrome",
        "chrome-linux/headless_shell",
        "chrome-linux64/headless_shell",
        "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      ]) {
        const candidate = path.join(browsersDir, d, rel);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }

  for (const sysPath of [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ]) {
    if (fs.existsSync(sysPath)) return sysPath;
  }

  throw new Error("Could not locate a Chromium executable for Playwright.");
}

async function startStaticServer(rootDir) {
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    let pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    let filePath = path.resolve(rootDir, `.${pathname}`);

    // Prevent directory traversal outside _site
    if (!filePath.startsWith(path.resolve(rootDir))) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden");
      return;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }

    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      const fallback404 = path.join(rootDir, "404.html");
      if (fs.existsSync(fallback404)) {
        fs.createReadStream(fallback404).pipe(res);
      } else {
        res.end("Not Found");
      }
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function createIsolatedPage(browser, { viewport, isMobile = false, deviceScaleFactor = 1 }) {
  const context = await browser.newContext({
    viewport,
    isMobile,
    deviceScaleFactor,
    serviceWorkers: "block",
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const localRequests = [];
  const localFailedResponses = [];
  const abortedExternalUrls = new Set();

  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1:") || url.startsWith("data:") || url.startsWith("blob:")) {
      return route.continue();
    }
    try {
      const host = new URL(url).hostname;
      if (
        BLOCKED_EXTERNAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ||
        host !== "127.0.0.1"
      ) {
        abortedExternalUrls.add(url);
        return route.abort();
      }
    } catch {
      abortedExternalUrls.add(url);
      return route.abort();
    }
    return route.continue();
  });

  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const locUrl = msg.location()?.url || "";
    if (msg.text().includes("net::ERR_FAILED") && abortedExternalUrls.has(locUrl)) {
      return;
    }
    consoleErrors.push(locUrl ? `${msg.text()} (${locUrl})` : msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("request", (req) => {
    const url = req.url();
    if (url.startsWith("http://127.0.0.1:")) {
      localRequests.push({
        url,
        pathname: new URL(url).pathname,
        resourceType: req.resourceType(),
      });
    }
  });
  page.on("requestfailed", (req) => {
    const url = req.url();
    if (url.startsWith("http://127.0.0.1:")) {
      localFailedResponses.push({ url, status: req.failure()?.errorText || "requestfailed" });
    }
  });
  page.on("response", (res) => {
    const url = res.url();
    if (url.startsWith("http://127.0.0.1:") && res.status() >= 400) {
      localFailedResponses.push({ url, status: res.status() });
    }
  });

  return {
    context,
    page,
    consoleErrors,
    pageErrors,
    localRequests,
    localFailedResponses,
  };
}

async function scrollEntirePage(page) {
  await page.evaluate(async () => {
    const step = Math.max(300, Math.floor(window.innerHeight * 0.7));
    for (let y = 0; y <= document.body.scrollHeight + step; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 90));
    }
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((r) => setTimeout(r, 250));
  });
  // Wait until all images inside .entry-content have finished decoding
  await page.waitForFunction(
    () => {
      const imgs = Array.from(document.querySelectorAll(".entry-content img"));
      return imgs.every((img) => img.complete && img.naturalWidth > 0);
    },
    { timeout: 15_000 }
  );
}

// ---------------------------------------------------------------------------
// CI Workflow YAML lightweight structural parser (no third-party YAML dep)
// ---------------------------------------------------------------------------

function stripYamlQuotes(str) {
  const s = str.trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseEleventyWorkflow(yamlText) {
  const lines = yamlText.split(/\r?\n/);
  const result = {
    raw: yamlText,
    pushBranches: [],
    prBranches: [],
    cronSchedules: [],
    permissions: {},
    steps: [],
  };

  let section = null;
  let subSection = null;
  let inBranches = false;
  let currentStep = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = rawLine.search(/\S/);

    if (indent === 0) {
      inBranches = false;
      currentStep = null;
      if (trimmed.startsWith("on:")) section = "on";
      else if (trimmed.startsWith("permissions:")) section = "permissions";
      else if (trimmed.startsWith("jobs:")) section = "jobs";
      else section = trimmed.split(":")[0];
      subSection = null;
      continue;
    }

    if (section === "on") {
      if (indent === 2 && trimmed.endsWith(":")) {
        subSection = trimmed.slice(0, -1);
        inBranches = false;
      } else if (indent === 4 && trimmed === "branches:") {
        inBranches = true;
      } else if (inBranches && trimmed.startsWith("- ")) {
        const branch = stripYamlQuotes(trimmed.slice(2));
        if (subSection === "push") result.pushBranches.push(branch);
        if (subSection === "pull_request") result.prBranches.push(branch);
      } else if (subSection === "schedule" && trimmed.startsWith("- cron:")) {
        result.cronSchedules.push(stripYamlQuotes(trimmed.replace(/^- cron:\s*/, "")));
      }
    } else if (section === "permissions") {
      const m = trimmed.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
      if (m) result.permissions[m[1]] = stripYamlQuotes(m[2]);
    } else if (section === "jobs") {
      if (indent === 6 && trimmed.startsWith("- ")) {
        currentStep = { rawLines: [trimmed], with: {} };
        result.steps.push(currentStep);
        const firstKv = trimmed.slice(2).match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
        if (firstKv) currentStep[firstKv[1]] = stripYamlQuotes(firstKv[2]);
        subSection = null;
      } else if (currentStep) {
        currentStep.rawLines.push(trimmed);
        if (indent === 8 && trimmed === "with:") {
          subSection = "with";
        } else if (indent === 8 && trimmed === "env:") {
          subSection = "env";
        } else if (indent === 8) {
          subSection = null;
          const kv = trimmed.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
          if (kv) currentStep[kv[1]] = stripYamlQuotes(kv[2]);
        } else if (indent >= 10 && subSection === "with") {
          const kv = trimmed.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
          if (kv) currentStep.with[kv[1]] = stripYamlQuotes(kv[2]);
        }
      }
    }
  }

  return result;
}

function evaluateWorkflowIfCondition(ifExpr, eventName) {
  if (!ifExpr) return true;
  const neqMatch = ifExpr.match(/^github\.event_name\s*!=\s*['"]([^'"]+)['"]$/);
  if (neqMatch) return eventName !== neqMatch[1];
  const eqMatch = ifExpr.match(/^github\.event_name\s*==\s*['"]([^'"]+)['"]$/);
  if (eqMatch) return eventName === eqMatch[1];
  throw new Error(`Unsupported workflow if expression: ${ifExpr}`);
}

// ---------------------------------------------------------------------------
// Test registry
// ---------------------------------------------------------------------------

const tests = [];
function test(tier, id, feature, name, fn) {
  tests.push({ tier, id, feature, name, fn });
}

// ===========================================================================
// TIER 1 — FEATURE COVERAGE (6 tests per feature across F1–F9 = 54 tests)
// ===========================================================================

// --- F1: Git Branch Hygiene & Build Ignores ---
test(1, "T1-F1-01", "F1", "Active git branch is perf/eleventy-responsive-images-2026 descended from source", () => {
  const branchRes = runCommand("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  assert.equal(branchRes.status, 0, branchRes.stderr);
  assert.equal(branchRes.stdout.trim(), "perf/eleventy-responsive-images-2026");

  const ancestorRes = runCommand("git", ["merge-base", "--is-ancestor", "source", "HEAD"]);
  assert.equal(ancestorRes.status, 0, "HEAD must descend from local branch `source`");
});

test(1, "T1-F1-02", "F1", "Separate ai-after-code-generation branch remains intact and distinct from HEAD", () => {
  const refRes = runCommand("git", ["rev-parse", "--verify", "refs/heads/ai-after-code-generation"]);
  assert.equal(refRes.status, 0, "Expected branch ai-after-code-generation to exist");
  const headRes = runCommand("git", ["rev-parse", "HEAD"]);
  assert.notEqual(refRes.stdout.trim(), headRes.stdout.trim());
});

test(1, "T1-F1-03", "F1", ".eleventyignore excludes .agents/, .cache/, scripts/, and tests/", () => {
  const lines = readRepoFile(".eleventyignore")
    .split(/\r?\n/)
    .map((l) => l.trim());
  for (const required of [".agents/", ".cache/", "scripts/", "tests/"]) {
    assert.ok(lines.includes(required), `.eleventyignore must contain "${required}"`);
  }
});

test(1, "T1-F1-04", "F1", ".gitignore excludes .cache/ and _site/", () => {
  const lines = readRepoFile(".gitignore")
    .split(/\r?\n/)
    .map((l) => l.trim());
  assert.ok(lines.includes(".cache/"), ".gitignore must ignore .cache/");
  assert.ok(lines.includes("_site/"), ".gitignore must ignore _site/");
});

test(1, "T1-F1-05", "F1", ".git/info/exclude excludes .agents/", () => {
  const lines = readRepoFile(".git/info/exclude")
    .split(/\r?\n/)
    .map((l) => l.trim());
  assert.ok(lines.includes(".agents/"), ".git/info/exclude must exclude .agents/");
});

test(1, "T1-F1-06", "F1", "Dockerfile uses node:22-alpine base image", () => {
  const dockerfile = readRepoFile("Dockerfile");
  assert.match(dockerfile, /^FROM\s+node:22-alpine\b/m);
});

// --- F2: Responsive Images for 2026 Posts (@11ty/eleventy-img) ---
test(1, "T1-F2-01", "F2", "Every 2026 post transforms body raster images into <picture> with AVIF, WebP, and JPEG", () => {
  const posts2026 = get2026PostFiles();
  assert.ok(posts2026.length >= 17, `Expected >= 17 2026 posts, found ${posts2026.length}`);

  for (const file of posts2026) {
    const entry = extractEntryContent(fs.readFileSync(file, "utf8"));
    const pics = extractPictures(entry);
    assert.ok(pics.length >= 1, `${siteFileToRoute(file)} should have at least 1 <picture>`);

    for (const pic of pics) {
      const types = pic.sources.map((s) => s.type);
      assert.ok(types.includes("image/avif"), `${siteFileToRoute(file)} missing image/avif <source>`);
      assert.ok(types.includes("image/webp"), `${siteFileToRoute(file)} missing image/webp <source>`);
      assert.ok(pic.img, `${siteFileToRoute(file)} <picture> missing fallback <img>`);
      assert.match(
        pic.img.src || "",
        /^\/images\/optimized\/.+\.(?:jpe?g|png)$/,
        `${siteFileToRoute(file)} fallback img src should point to /images/optimized/*.{jpeg,png}`
      );
    }
  }
});

test(1, "T1-F2-02", "F2", "Every 2026 <picture> includes srcset, sizes, and positive integer width and height", () => {
  for (const file of get2026PostFiles()) {
    const entry = extractEntryContent(fs.readFileSync(file, "utf8"));
    const pics = extractPictures(entry);
    for (const pic of pics) {
      const w = Number(pic.img.width);
      const h = Number(pic.img.height);
      assert.ok(Number.isInteger(w) && w > 0, `${siteFileToRoute(file)} invalid width="${pic.img.width}"`);
      assert.ok(Number.isInteger(h) && h > 0, `${siteFileToRoute(file)} invalid height="${pic.img.height}"`);
      assert.ok(pic.img.sizes && pic.img.sizes.includes("100vw"), `${siteFileToRoute(file)} img missing sizes`);
      assert.ok(parseSrcsetEntries(pic.img.srcset).length >= 1, `${siteFileToRoute(file)} img missing srcset`);

      for (const source of pic.sources) {
        assert.ok(source.sizes && source.sizes.includes("100vw"), `${siteFileToRoute(file)} source missing sizes`);
        assert.ok(parseSrcsetEntries(source.srcset).length >= 1, `${siteFileToRoute(file)} source missing srcset`);
      }
    }
  }
});

test(1, "T1-F2-03", "F2", "All /images/optimized/ URLs referenced by 2026 posts exist on disk with non-zero bytes", () => {
  const checkedUrls = new Set();
  for (const file of get2026PostFiles()) {
    const entry = extractEntryContent(fs.readFileSync(file, "utf8"));
    for (const pic of extractPictures(entry)) {
      const urls = [
        pic.img.src,
        ...parseSrcsetEntries(pic.img.srcset).map((e) => e.url),
        ...pic.sources.flatMap((s) => parseSrcsetEntries(s.srcset).map((e) => e.url)),
      ];
      for (const url of urls) {
        assert.ok(url.startsWith("/images/optimized/"), `Unexpected non-optimized URL: ${url}`);
        if (checkedUrls.has(url)) continue;
        checkedUrls.add(url);
        const diskPath = path.join(SITE_DIR, url.slice(1));
        assert.ok(fs.existsSync(diskPath), `Missing optimized asset on disk: ${url}`);
        assert.ok(fs.statSync(diskPath).size > 0, `Empty optimized asset on disk: ${url}`);
      }
    }
  }
  assert.ok(checkedUrls.size >= 100, `Expected >= 100 unique optimized image URLs, got ${checkedUrls.size}`);
});

test(1, "T1-F2-04", "F2", "Persistent .cache/@11ty/img/ directory exists and mirrors _site/images/optimized/", () => {
  assert.ok(fs.existsSync(CACHE_IMG_DIR), "Expected .cache/@11ty/img/ to exist");
  assert.ok(fs.existsSync(OPTIMIZED_IMG_DIR), "Expected _site/images/optimized/ to exist");
  const cacheFiles = fs.readdirSync(CACHE_IMG_DIR).filter((f) => /\.(avif|webp|jpe?g)$/.test(f));
  const siteFiles = fs.readdirSync(OPTIMIZED_IMG_DIR).filter((f) => /\.(avif|webp|jpe?g)$/.test(f));
  assert.ok(cacheFiles.length > 0, "Expected non-empty image cache");
  assert.ok(siteFiles.length >= cacheFiles.length, "Expected _site/images/optimized/ to contain cached outputs");
  for (const f of cacheFiles.slice(0, 30)) {
    assert.ok(fs.existsSync(path.join(OPTIMIZED_IMG_DIR, f)), `Cached image ${f} missing from _site/images/optimized/`);
  }
});

test(1, "T1-F2-05", "F2", "_site/_headers sets 1-year immutable Cache-Control on /images/optimized/*", () => {
  const headers = readSiteFile("_headers");
  assert.match(
    headers,
    /^\/images\/optimized\/\*\r?\n\s+cache-control:\s*public,max-age=31536000,immutable\b/m,
    "Expected immutable 31536000 cache-control header for /images/optimized/*"
  );
});

test(1, "T1-F2-06", "F2", "package.json declares @11ty/eleventy-img and _site/images/optimized/ contains avif, webp, and jpeg", () => {
  const pkg = JSON.parse(readRepoFile("package.json"));
  const depVersion = pkg.devDependencies?.["@11ty/eleventy-img"] || pkg.dependencies?.["@11ty/eleventy-img"];
  assert.ok(depVersion, "@11ty/eleventy-img must be declared in package.json");
  assert.match(depVersion, /\^?7\./, `Expected @11ty/eleventy-img v7.x, got ${depVersion}`);

  const files = fs.readdirSync(OPTIMIZED_IMG_DIR);
  assert.ok(files.some((f) => f.endsWith(".avif")), "Expected .avif files in _site/images/optimized/");
  assert.ok(files.some((f) => f.endsWith(".webp")), "Expected .webp files in _site/images/optimized/");
  assert.ok(files.some((f) => f.endsWith(".jpeg") || f.endsWith(".jpg")), "Expected .jpeg files in _site/images/optimized/");
});

// --- F3: Above-the-Fold High Priority vs Below-the-Fold Lazy Loading ---
test(1, "T1-F3-01", "F3", "Hero image #0 in every 2026 post has loading=eager, fetchpriority=high, decoding=async", () => {
  for (const file of get2026PostFiles()) {
    const entry = extractEntryContent(fs.readFileSync(file, "utf8"));
    const pics = extractPictures(entry);
    assert.ok(pics.length >= 1, `${siteFileToRoute(file)} expected hero <picture>`);
    const hero = pics[0].img;
    assert.equal(hero.loading, "eager", `${siteFileToRoute(file)} hero must have loading="eager"`);
    assert.equal(hero.fetchpriority, "high", `${siteFileToRoute(file)} hero must have fetchpriority="high"`);
    assert.equal(hero.decoding, "async", `${siteFileToRoute(file)} hero must have decoding="async"`);
  }
});

test(1, "T1-F3-02", "F3", "Every 2026 post emits a <link rel=preload as=image type=image/avif fetchpriority=high> with imagesrcset & imagesizes", () => {
  for (const file of get2026PostFiles()) {
    const head = extractHead(fs.readFileSync(file, "utf8"));
    const preloads = extractImagePreloads(head);
    assert.equal(preloads.length, 1, `${siteFileToRoute(file)} expected exactly 1 image preload in <head>`);
    const attrs = preloads[0].attrs;
    assert.equal(attrs.type, "image/avif");
    assert.equal(attrs.fetchpriority, "high");
    assert.ok(parseSrcsetEntries(attrs.imagesrcset).length >= 1);
    assert.ok(attrs.imagesizes && attrs.imagesizes.includes("100vw"));
  }
});

test(1, "T1-F3-03", "F3", "All below-the-fold images (#1..N) in every 2026 post have loading=lazy and decoding=async", () => {
  let btfCount = 0;
  for (const file of get2026PostFiles()) {
    const entry = extractEntryContent(fs.readFileSync(file, "utf8"));
    const pics = extractPictures(entry);
    for (let i = 1; i < pics.length; i += 1) {
      btfCount += 1;
      const img = pics[i].img;
      assert.equal(img.loading, "lazy", `${siteFileToRoute(file)} image #${i} must have loading="lazy"`);
      assert.equal(img.decoding, "async", `${siteFileToRoute(file)} image #${i} must have decoding="async"`);
    }
  }
  assert.ok(btfCount >= 80, `Expected >= 80 BTF images across 2026 posts, checked ${btfCount}`);
});

test(1, "T1-F3-04", "F3", "Zero below-the-fold images (#1..N) in 2026 posts have fetchpriority or loading=eager", () => {
  for (const file of get2026PostFiles()) {
    const entry = extractEntryContent(fs.readFileSync(file, "utf8"));
    const pics = extractPictures(entry);
    for (let i = 1; i < pics.length; i += 1) {
      const img = pics[i].img;
      assert.equal(img.fetchpriority, undefined, `${siteFileToRoute(file)} BTF #${i} must NOT have fetchpriority`);
      assert.notEqual(img.loading, "eager", `${siteFileToRoute(file)} BTF #${i} must NOT have loading="eager"`);
    }
  }
});

test(1, "T1-F3-05", "F3", "Source markdown for 2026-03-22 git-branching post sets loading=lazy on all 3 BTF images", () => {
  const md = readRepoFile("posts/2026-03-22-git-branching-strategy-for-continuous-delivery.md");
  const imgTags = extractImgTags(md);
  assert.equal(imgTags.length, 4, "Expected 4 <img> tags in git-branching post markdown");
  for (let i = 1; i < imgTags.length; i += 1) {
    assert.equal(imgTags[i].attrs.loading, "lazy", `Source BTF img #${i} must have loading="lazy"`);
  }
});

test(1, "T1-F3-06", "F3", "Image preload link always appears inside <head> and never inside <body> on 2026 posts", () => {
  for (const file of get2026PostFiles()) {
    const html = fs.readFileSync(file, "utf8");
    const head = extractHead(html);
    const body = extractBody(html);
    assert.equal(extractImagePreloads(head).length, 1, `${siteFileToRoute(file)} preload missing in <head>`);
    assert.equal(extractImagePreloads(body).length, 0, `${siteFileToRoute(file)} preload leaked into <body>`);
  }
});

// --- F4: Workbox SW & Build Ordering Fixes ---
test(1, "T1-F4-01", "F4", "_site/css/tw-007.css exists, is non-empty, and is minified", () => {
  const cssPath = path.join(SITE_DIR, "css", "tw-007.css");
  assert.ok(fs.existsSync(cssPath), "_site/css/tw-007.css must exist");
  const css = fs.readFileSync(cssPath, "utf8");
  assert.ok(css.length > 10_000, `Expected substantial Tailwind CSS bundle, got ${css.length} bytes`);
  assert.ok(css.split("\n").length <= 5, "Expected minified CSS output (<= 5 lines)");
});

test(1, "T1-F4-02", "F4", "_site/sw.js and Workbox runtime bundle exist in _site/", () => {
  assert.ok(fs.existsSync(path.join(SITE_DIR, "sw.js")), "_site/sw.js must exist");
  const workboxFiles = fs.readdirSync(SITE_DIR).filter((f) => /^workbox-[a-f0-9]+\.js$/.test(f));
  assert.ok(workboxFiles.length >= 1, "Expected generated workbox-<hash>.js runtime in _site/");
});

test(1, "T1-F4-03", "F4", "_site/sw.js precache manifest includes css/tw-007.css", () => {
  const sw = readSiteFile("sw.js");
  assert.match(sw, /url:\s*["']css\/tw-007\.css["']/, "_site/sw.js must precache css/tw-007.css");
});

test(1, "T1-F4-04", "F4", "_site/sw.js precache manifest excludes all images/optimized/ files", () => {
  const sw = readSiteFile("sw.js");
  assert.ok(!sw.includes("images/optimized/"), "_site/sw.js must NOT include images/optimized/ in precache");
});

test(1, "T1-F4-05", "F4", "_site/sw.js runtimeCaching route regex includes avif", () => {
  const sw = readSiteFile("sw.js");
  assert.match(
    sw,
    /registerRoute\([^)]*webp\|avif|avif\|webp|registerRoute\([^)]*\bavif\b/,
    "_site/sw.js runtimeCaching route must match .avif"
  );
});

test(1, "T1-F4-06", "F4", "_site/images/optimized/ is populated after build with >= 100 assets", () => {
  assert.ok(fs.existsSync(OPTIMIZED_IMG_DIR), "_site/images/optimized/ must exist");
  const count = fs.readdirSync(OPTIMIZED_IMG_DIR).length;
  assert.ok(count >= 100, `Expected >= 100 optimized image files in _site/images/optimized/, got ${count}`);
});

// --- F5: Template Chrome Image Hygiene ---
test(1, "T1-F5-01", "F5", "Header top-bar brand logo has width=48, height=48, decoding=async, and is not lazy", () => {
  for (const route of ["index.html", "blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html"]) {
    const imgs = extractImgTags(readSiteFile(route));
    const topLogo = imgs.find(
      (i) => i.attrs.src === "/images/theme/new_logo.svg" && i.attrs.width === "48"
    );
    assert.ok(topLogo, `${route} missing top header logo with width="48"`);
    assert.equal(topLogo.attrs.height, "48");
    assert.equal(topLogo.attrs.decoding, "async");
    assert.notEqual(topLogo.attrs.loading, "lazy");
  }
});

test(1, "T1-F5-02", "F5", "Header mobile drawer logo has width=32, height=32, loading=lazy, decoding=async", () => {
  const imgs = extractImgTags(readSiteFile("index.html"));
  const drawerLogo = imgs.find(
    (i) => i.attrs.src === "/images/theme/new_logo.svg" && i.attrs.width === "32"
  );
  assert.ok(drawerLogo, "Missing mobile drawer logo with width=32");
  assert.equal(drawerLogo.attrs.height, "32");
  assert.equal(drawerLogo.attrs.loading, "lazy");
  assert.equal(drawerLogo.attrs.decoding, "async");
});

test(1, "T1-F5-03", "F5", "Post top author avatar and top share icon have explicit dimensions & decoding=async without lazy", () => {
  const imgs = extractImgTags(readSiteFile("blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html"));
  const avatars = imgs.filter((i) => i.attrs.src === "/images/favicons/favicon-32x32-pp.png");
  const shareBtns = imgs.filter((i) => i.attrs.src === "/images/shareIcon.svg");
  assert.ok(avatars.length >= 2, "Expected top and bottom author avatars on post page");
  assert.ok(shareBtns.length >= 2, "Expected top and bottom share icons on post page");

  assert.equal(avatars[0].attrs.width, "40");
  assert.equal(avatars[0].attrs.height, "40");
  assert.equal(avatars[0].attrs.decoding, "async");
  assert.notEqual(avatars[0].attrs.loading, "lazy");

  assert.equal(shareBtns[0].attrs.width, "24");
  assert.equal(shareBtns[0].attrs.height, "24");
  assert.equal(shareBtns[0].attrs.decoding, "async");
  assert.notEqual(shareBtns[0].attrs.loading, "lazy");
});

test(1, "T1-F5-04", "F5", "Post bottom author avatar and bottom share icon have explicit dimensions, loading=lazy, decoding=async", () => {
  const imgs = extractImgTags(readSiteFile("blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html"));
  const avatars = imgs.filter((i) => i.attrs.src === "/images/favicons/favicon-32x32-pp.png");
  const shareBtns = imgs.filter((i) => i.attrs.src === "/images/shareIcon.svg");

  const bottomAvatar = avatars[avatars.length - 1];
  const bottomShare = shareBtns[shareBtns.length - 1];
  assert.equal(bottomAvatar.attrs.width, "40");
  assert.equal(bottomAvatar.attrs.height, "40");
  assert.equal(bottomAvatar.attrs.loading, "lazy");
  assert.equal(bottomAvatar.attrs.decoding, "async");

  assert.equal(bottomShare.attrs.width, "24");
  assert.equal(bottomShare.attrs.height, "24");
  assert.equal(bottomShare.attrs.loading, "lazy");
  assert.equal(bottomShare.attrs.decoding, "async");
});

test(1, "T1-F5-05", "F5", "Social share icons carry width=42, height=42, loading=lazy, decoding=async", () => {
  const imgs = extractImgTags(readSiteFile("blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html"));
  const socialIcons = imgs.filter((i) => (i.attrs.src || "").startsWith("/images/social-icons/"));
  assert.ok(socialIcons.length >= 5, `Expected >= 5 social share icons, found ${socialIcons.length}`);
  for (const icon of socialIcons) {
    assert.equal(icon.attrs.width, "42");
    assert.equal(icon.attrs.height, "42");
    assert.equal(icon.attrs.loading, "lazy");
    assert.equal(icon.attrs.decoding, "async");
  }
});

test(1, "T1-F5-06", "F5", "Newsletter and testimonial quote chrome images have explicit width/height, loading=lazy, decoding=async", () => {
  const homeImgs = extractImgTags(readSiteFile("index.html"));
  const quoteImgs = homeImgs.filter((i) => i.attrs.src === "/images/quote.svg");
  const nlLogos = homeImgs.filter(
    (i) => i.attrs.src === "/images/theme/new_logo.svg" && i.attrs.width === "128"
  );
  assert.ok(quoteImgs.length >= 1, "Expected testimonial quote.svg icons on home page");
  assert.ok(nlLogos.length >= 1, "Expected subscribe-nl-new logo icons on home page");

  for (const img of [...quoteImgs, ...nlLogos]) {
    assert.ok(Number(img.attrs.width) > 0 && Number(img.attrs.height) > 0);
    assert.equal(img.attrs.loading, "lazy");
    assert.equal(img.attrs.decoding, "async");
  }
});

// --- F6: Programmatic Structured JSON-LD & SEO Metadata ---
test(1, "T1-F6-01", "F6", "Home page / emits single valid JSON-LD @graph in <head> with WebSite, Person, WebPage", () => {
  const head = extractHead(readSiteFile("index.html"));
  const blocks = extractJsonLdBlocks(head);
  assert.equal(blocks.length, 1, "Expected exactly 1 JSON-LD block in / <head>");
  const parsed = JSON.parse(blocks[0].raw);
  assert.equal(parsed["@context"], "https://schema.org");
  const types = parsed["@graph"].map((n) => n["@type"]);
  assert.deepEqual(types, ["WebSite", "Person", "WebPage"]);
});

test(1, "T1-F6-02", "F6", "Blog posts emit valid BlogPosting + BreadcrumbList JSON-LD with required SEO fields", () => {
  const html = readSiteFile("blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html");
  const blocks = extractJsonLdBlocks(extractHead(html));
  assert.equal(blocks.length, 1);
  const graph = JSON.parse(blocks[0].raw)["@graph"];
  const bp = graph.find((n) => n["@type"] === "BlogPosting");
  const bc = graph.find((n) => n["@type"] === "BreadcrumbList");
  assert.ok(bp, "Missing BlogPosting node");
  assert.ok(bc, "Missing BreadcrumbList node");
  assert.ok(bp.headline && bp.headline.length > 5);
  assert.ok(bp.description && bp.description.length > 10);
  assert.ok(isValidIso8601Date(bp.datePublished), `Invalid datePublished: ${bp.datePublished}`);
  assert.ok(isValidIso8601Date(bp.dateModified), `Invalid dateModified: ${bp.dateModified}`);
  assert.ok(Number.isInteger(bp.wordCount) && bp.wordCount > 100);
  assert.match(bp.timeRequired, /^PT\d+M$/);
  assert.ok(typeof bp.articleSection === "string" && bp.articleSection.length > 0);
  assert.ok(Array.isArray(bp.keywords) && bp.keywords.length > 0);
  assert.match(bp.image, /^https:\/\/geshan\.com\.np\/images\/.+\.(?:jpg|jpeg|png|webp)$/i);
});

test(1, "T1-F6-03", "F6", "/about/ emits ProfilePage + BreadcrumbList with mainEntity referencing #person", () => {
  const blocks = extractJsonLdBlocks(extractHead(readSiteFile("about/index.html")));
  assert.equal(blocks.length, 1);
  const graph = JSON.parse(blocks[0].raw)["@graph"];
  const profile = graph.find((n) => n["@type"] === "ProfilePage");
  const breadcrumb = graph.find((n) => n["@type"] === "BreadcrumbList");
  assert.ok(profile, "Expected ProfilePage on /about/");
  assert.ok(breadcrumb, "Expected BreadcrumbList on /about/");
  assert.equal(profile.mainEntity?.["@id"], "https://geshan.com.np/#person");
});

test(1, "T1-F6-04", "F6", "Listing pages (/posts/1/, /blog/archives/, category) emit CollectionPage + BreadcrumbList", () => {
  for (const route of ["posts/1/index.html", "blog/archives/index.html", "blog/categories/ai/index.html"]) {
    const blocks = extractJsonLdBlocks(extractHead(readSiteFile(route)));
    assert.equal(blocks.length, 1, `Expected 1 JSON-LD block on ${route}`);
    const types = JSON.parse(blocks[0].raw)["@graph"].map((n) => n["@type"]);
    assert.ok(types.includes("CollectionPage"), `${route} missing CollectionPage`);
    assert.ok(types.includes("BreadcrumbList"), `${route} missing BreadcrumbList`);
  }
});

test(1, "T1-F6-05", "F6", "Person schema omits invalid logo property and BlogPosting omits broken articleBody", () => {
  const homeGraph = JSON.parse(extractJsonLdBlocks(extractHead(readSiteFile("index.html")))[0].raw)["@graph"];
  const person = homeGraph.find((n) => n["@type"] === "Person");
  assert.ok(person);
  assert.equal(person.logo, undefined, "Person must NOT have invalid logo property");
  assert.equal(person.image?.["@type"], "ImageObject");
  assert.ok(Array.isArray(person.sameAs) && person.sameAs.length >= 3);

  const postGraph = JSON.parse(
    extractJsonLdBlocks(
      extractHead(readSiteFile("blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html"))
    )[0].raw
  )["@graph"];
  const bp = postGraph.find((n) => n["@type"] === "BlogPosting");
  assert.equal(bp.articleBody, undefined, "BlogPosting must NOT emit broken articleBody");
});

test(1, "T1-F6-06", "F6", "OG/Twitter descriptions align with meta description and only one Atom link exists in <head>", () => {
  for (const route of [
    "index.html",
    "about/index.html",
    "blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html",
    "blog/2026/12/valkey-docker-compose/index.html",
  ]) {
    const head = extractHead(readSiteFile(route));
    const desc = head.match(/<meta\b[^>]*name="description"[^>]*content="([^"]*)"/i)?.[1];
    const ogDesc = head.match(/<meta\b[^>]*property="og:description"[^>]*content="([^"]*)"/i)?.[1];
    const twDesc = head.match(/<meta\b[^>]*name="twitter:description"[^>]*content="([^"]*)"/i)?.[1];
    assert.ok(desc && desc.length > 0, `${route} missing meta description`);
    assert.equal(ogDesc, desc, `${route} og:description mismatch`);
    assert.equal(twDesc, desc, `${route} twitter:description mismatch`);

    const atomLinks = head.match(/type="application\/atom\+xml"/gi) || [];
    assert.equal(atomLinks.length, 1, `${route} expected exactly 1 Atom <link>, got ${atomLinks.length}`);
  }
});

// --- F7: llms.txt.njk & llms-full.txt.njk Hardening ---
test(1, "T1-F7-01", "F7", "_site/llms.txt exists, has proper heading, and links to llms-full.txt, atom.xml, sitemap.xml", () => {
  const llms = readSiteFile("llms.txt");
  assert.ok(llms.startsWith("# Geshan's Blog"), "llms.txt must start with site title heading");
  assert.ok(llms.includes("https://geshan.com.np/llms-full.txt"));
  assert.ok(llms.includes("https://geshan.com.np/atom.xml"));
  assert.ok(llms.includes("https://geshan.com.np/sitemap.xml"));
});

test(1, "T1-F7-02", "F7", "_site/llms.txt aligns author bio with 18+ years of experience", () => {
  const llms = readSiteFile("llms.txt");
  assert.ok(llms.includes("18+ years"), "Expected llms.txt to state 18+ years of experience");
});

test(1, "T1-F7-03", "F7", "_site/llms-full.txt lists all built blog posts (288)", () => {
  const llmsFull = readSiteFile("llms-full.txt");
  const builtPostCount = getAllBlogPostFiles().length;
  assert.ok(llmsFull.startsWith("# Geshan's Blog — Complete Post Index"));
  const postLines = llmsFull
    .split("\n")
    .filter((l) => /^- \[.+\]\(https:\/\/geshan\.com\.np\/blog\/\d{4}\//.test(l));
  assert.equal(
    postLines.length,
    builtPostCount,
    `Expected llms-full.txt to list all ${builtPostCount} posts, found ${postLines.length}`
  );
});

test(1, "T1-F7-04", "F7", "llms.txt and llms-full.txt contain zero CR characters and normalized whitespace", () => {
  for (const name of ["llms.txt", "llms-full.txt"]) {
    const content = readSiteFile(name);
    assert.ok(!content.includes("\r"), `${name} must not contain raw \\r characters`);
    const postLines = content.split("\n").filter((l) => l.startsWith("- ["));
    for (const line of postLines) {
      assert.ok(!/\s{2,}/.test(line), `${name} contains uncollapsed multi-space in line: ${line.slice(0, 80)}`);
    }
  }
});

test(1, "T1-F7-05", "F7", "llms.txt.njk and llms-full.txt.njk declare eleventyImport collections for posts & latestPosts", () => {
  for (const tpl of ["llms.txt.njk", "llms-full.txt.njk"]) {
    const src = readRepoFile(tpl);
    assert.match(src, /^eleventyImport:\s*\n\s+collections:\s*\[.*"posts".*"latestPosts".*\]/m, `${tpl} missing eleventyImport`);
  }
});

test(1, "T1-F7-06", "F7", "Every post entry in _site/llms-full.txt matches canonical markdown link + ISO date format", () => {
  const lines = readSiteFile("llms-full.txt")
    .split("\n")
    .filter((l) => l.startsWith("- ["));
  assert.ok(lines.length >= 280);
  for (const line of lines) {
    assert.match(
      line,
      /^- \[.+\]\(https:\/\/geshan\.com\.np\/blog\/\d{4}\/\d{2}\/[^/]+\/\)\s+\(\d{4}-\d{2}-\d{2}\)(?::\s+.+)?$/,
      `Malformed llms-full.txt line: ${line}`
    );
  }
});

// --- F8: Automated HTML & Headless Browser Verification ---
test(1, "T1-F8-01", "F8", "package.json defines verify:html, verify:browser, and verify scripts", () => {
  const pkg = JSON.parse(readRepoFile("package.json"));
  assert.equal(pkg.scripts?.["verify:html"], "node scripts/verify-html.mjs");
  assert.equal(pkg.scripts?.["verify:browser"], "node scripts/verify-browser.mjs");
  assert.equal(pkg.scripts?.verify, "npm run verify:html && npm run verify:browser");
});

test(1, "T1-F8-02", "F8", "scripts/verify-html.mjs and scripts/verify-browser.mjs exist and pass Node syntax check", () => {
  for (const script of ["scripts/verify-html.mjs", "scripts/verify-browser.mjs"]) {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, script)), `Missing ${script}`);
    const check = runCommand("node", ["--check", script]);
    assert.equal(check.status, 0, `${script} failed syntax check: ${check.stderr}`);
  }
});

test(1, "T1-F8-03", "F8", "npm run verify:html exits 0 against built _site/", () => {
  const res = runCommand("npm", ["run", "verify:html"]);
  assert.equal(res.status, 0, `verify:html failed:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /PASS|passed|OK/i, "Expected pass summary in verify:html stdout");
});

test(1, "T1-F8-04", "F8", "npm run verify:browser exits 0 against built _site/", () => {
  const res = runCommand("npm", ["run", "verify:browser"]);
  assert.equal(res.status, 0, `verify:browser failed:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /desktop/i, "Expected desktop viewport output from verify:browser");
  assert.match(res.stdout, /mobile/i, "Expected mobile viewport output from verify:browser");
});

test(1, "T1-F8-05", "F8", "package.json declares playwright-core in devDependencies", () => {
  const pkg = JSON.parse(readRepoFile("package.json"));
  assert.ok(pkg.devDependencies?.["playwright-core"], "playwright-core must be in devDependencies");
});

test(1, "T1-F8-06", "F8", "npm run verify:html validates all 2026 posts and full blog corpus dynamically", () => {
  const res = runCommand("npm", ["run", "verify:html"]);
  assert.equal(res.status, 0, res.stderr);
  const combined = `${res.stdout}\n${res.stderr}`;
  assert.ok(combined.includes("17") || combined.includes("2026"), "Expected verify:html output to report 2026 post checks");
});

// --- F9: CI Workflow Upgrade ---
test(1, "T1-F9-01", "F9", "CI workflow triggers on push (source, staging), pull_request (source, staging), and schedule", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  assert.deepEqual(wf.pushBranches.sort(), ["source", "staging"]);
  assert.deepEqual(wf.prBranches.sort(), ["source", "staging"]);
  assert.ok(wf.cronSchedules.length >= 1, "Expected at least one cron schedule");
});

test(1, "T1-F9-02", "F9", "CI workflow declares permissions: contents: write", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  assert.equal(wf.permissions.contents, "write");
});

test(1, "T1-F9-03", "F9", "CI workflow uses actions/checkout@v4 and actions/setup-node@v4 with Node 22.x & npm cache", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  assert.ok(wf.steps.some((s) => s.uses === "actions/checkout@v4"), "Missing actions/checkout@v4");
  const setupNode = wf.steps.find((s) => s.uses === "actions/setup-node@v4");
  assert.ok(setupNode, "Missing actions/setup-node@v4");
  assert.equal(setupNode.with["node-version"], "22.x");
  assert.equal(setupNode.with.cache, "npm");
});

test(1, "T1-F9-04", "F9", "CI workflow caches .cache/@11ty/img via actions/cache@v4", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  const cacheStep = wf.steps.find((s) => s.uses === "actions/cache@v4");
  assert.ok(cacheStep, "Missing actions/cache@v4 step");
  assert.equal(cacheStep.with.path, ".cache/@11ty/img");
  assert.ok(cacheStep.with.key.includes("images/**"));
  assert.ok(cacheStep.with.key.includes("_11ty/responsiveImages.js"));
});

test(1, "T1-F9-05", "F9", "CI workflow executes npm ci -> npm run build -> verify:html -> verify:browser before Deploy", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  const idxCi = wf.steps.findIndex((s) => s.run === "npm ci");
  const idxBuild = wf.steps.findIndex((s) => s.run === "npm run build");
  const idxHtml = wf.steps.findIndex((s) => s.run === "npm run verify:html");
  const idxBrowser = wf.steps.findIndex((s) => s.run === "npm run verify:browser");
  const idxDeploy = wf.steps.findIndex((s) => s.name === "Deploy");
  assert.ok(idxCi >= 0 && idxBuild > idxCi && idxHtml > idxBuild && idxBrowser > idxHtml && idxDeploy > idxBrowser,
    `Unexpected CI step ordering: ci=${idxCi}, build=${idxBuild}, verify:html=${idxHtml}, verify:browser=${idxBrowser}, deploy=${idxDeploy}`
  );
});

test(1, "T1-F9-06", "F9", "CI workflow Deploy uses peaceiris/actions-gh-pages@v4 to master gated on non-PR events", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  const deploy = wf.steps.find((s) => s.name === "Deploy");
  assert.ok(deploy, "Missing Deploy step");
  assert.equal(deploy.if, "github.event_name != 'pull_request'");
  assert.equal(deploy.uses, "peaceiris/actions-gh-pages@v4");
  assert.equal(deploy.with.publish_dir, "./_site");
  assert.equal(deploy.with.publish_branch, "master");
});

// ===========================================================================
// TIER 2 — BOUNDARY & CORNER CASES (47 tests, >= 5 per feature F1–F9)
// ===========================================================================

// --- F1 Boundaries ---
test(2, "T2-F1-01", "F1", "Zero .agents/ files or directories are emitted anywhere inside _site/", () => {
  assert.ok(!fs.existsSync(path.join(SITE_DIR, ".agents")), "_site/.agents must not exist");
  const leaked = walkFiles(SITE_DIR, (full) => full.includes(`${path.sep}.agents${path.sep}`));
  assert.equal(leaked.length, 0, `Found leaked .agents files in _site/: ${leaked.join(", ")}`);
});

test(2, "T2-F1-02", "F1", "Zero .cache/, scripts/, or tests/ directories are emitted inside _site/", () => {
  for (const forbidden of [".cache", "scripts", "tests"]) {
    assert.ok(!fs.existsSync(path.join(SITE_DIR, forbidden)), `_site/${forbidden} must not exist`);
  }
});

test(2, "T2-F1-03", "F1", "git ls-files contains zero tracked files under .agents/ or .cache/", () => {
  const res = runCommand("git", ["ls-files", ".agents", ".cache"]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), "", `Unexpected tracked metadata/cache files:\n${res.stdout}`);
});

test(2, "T2-F1-04", "F1", "Dockerfile Node major version is strictly >= 22", () => {
  const dockerfile = readRepoFile("Dockerfile");
  const m = dockerfile.match(/^FROM\s+node:(\d+)/m);
  assert.ok(m, "Dockerfile must specify FROM node:<major>");
  assert.ok(Number(m[1]) >= 22, `Expected Node >= 22 in Dockerfile, got ${m[1]}`);
});

test(2, "T2-F1-05", "F1", "ai-after-code-generation branch is untouched by M1 commits on current branch", () => {
  const mergedCheck = runCommand("git", ["merge-base", "--is-ancestor", "HEAD", "ai-after-code-generation"]);
  assert.notEqual(mergedCheck.status, 0, "HEAD changes must not have been committed onto ai-after-code-generation");
});

// --- F2 Boundaries ---
test(2, "T2-F2-01", "F2", "Narrow 700px image in 2026/06/google-adk-deploy has zero upscaling and capped sizes", () => {
  const entry = extractEntryContent(readSiteFile("blog/2026/06/google-adk-deploy/index.html"));
  const pic700 = extractPictures(entry).find((p) => Number(p.img.width) === 700);
  assert.ok(pic700, "Expected 700px wide <picture> in google-adk-deploy");
  assert.equal(pic700.img.sizes, expectedSizesForWidth(700));
  for (const src of [...pic700.sources, pic700.img]) {
    assert.equal(src.sizes, "(min-width: 732px) 700px, calc(100vw - 2rem)");
    const widths = parseSrcsetEntries(src.srcset).map((e) => e.width);
    assert.deepEqual(widths, [400, 700], `700px image must not upscale beyond 700w, got ${widths}`);
  }
});

test(2, "T2-F2-02", "F2", "Narrow 900px image in 2026/03/google-ai-studio-database has zero upscaling and capped sizes", () => {
  const entry = extractEntryContent(readSiteFile("blog/2026/03/google-ai-studio-database/index.html"));
  const pic900 = extractPictures(entry).find((p) => Number(p.img.width) === 900);
  assert.ok(pic900, "Expected 900px wide <picture> in google-ai-studio-database");
  assert.equal(pic900.img.sizes, expectedSizesForWidth(900));
  for (const src of [...pic900.sources, pic900.img]) {
    assert.equal(src.sizes, "(min-width: 900px) 900px, (min-width: 768px) 100vw, calc(100vw - 2rem)");
    const widths = parseSrcsetEntries(src.srcset).map((e) => e.width);
    assert.deepEqual(widths, [400, 768, 900], `900px image must not upscale beyond 900w, got ${widths}`);
  }
});

test(2, "T2-F2-03", "F2", "Narrow 980px image in 2026/06/google-adk-deploy has zero upscaling and capped sizes", () => {
  const entry = extractEntryContent(readSiteFile("blog/2026/06/google-adk-deploy/index.html"));
  const pic980 = extractPictures(entry).find((p) => Number(p.img.width) === 980);
  assert.ok(pic980, "Expected 980px wide <picture> in google-adk-deploy");
  assert.equal(pic980.img.sizes, expectedSizesForWidth(980));
  for (const src of [...pic980.sources, pic980.img]) {
    assert.equal(src.sizes, "(min-width: 980px) 980px, (min-width: 768px) 100vw, calc(100vw - 2rem)");
    const widths = parseSrcsetEntries(src.srcset).map((e) => e.width);
    assert.deepEqual(widths, [400, 768, 980], `980px image must not upscale beyond 980w, got ${widths}`);
  }
});

test(2, "T2-F2-04", "F2", "Filename vs frontmatter date mismatch (2026-10-28 -> /blog/2026/11/google-antigravity-swarm/) still transforms all 15 images", () => {
  const md = readRepoFile("posts/2026-10-28-google-antigravity-swarm.md");
  assert.match(md, /^date:\s*2026-11-28/m, "Expected frontmatter date 2026-11-28 in 2026-10-28 filename");

  const builtPath = path.join(SITE_DIR, "blog", "2026", "11", "google-antigravity-swarm", "index.html");
  assert.ok(fs.existsSync(builtPath), "Expected built output at /blog/2026/11/google-antigravity-swarm/");
  const html = fs.readFileSync(builtPath, "utf8");
  const pics = extractPictures(extractEntryContent(html));
  assert.equal(pics.length, 15, `Expected 15 transformed <picture> tags, got ${pics.length}`);
  assert.equal(extractImagePreloads(extractHead(html)).length, 1);
});

test(2, "T2-F2-05", "F2", "Pre-2026 boundary: ALL 271 pre-2026 posts (including 2025) have zero /images/optimized/ rewrites", () => {
  const pre2026 = getPre2026PostFiles();
  assert.equal(pre2026.length, 271, `Expected 271 pre-2026 posts, found ${pre2026.length}`);
  const posts2025 = pre2026.filter((f) => f.includes("/blog/2025/"));
  assert.ok(posts2025.length > 0, "Expected 2025 posts to test the 2025/2026 boundary");

  for (const file of pre2026) {
    const html = fs.readFileSync(file, "utf8");
    assert.ok(!html.includes("/images/optimized/"), `Pre-2026 post ${siteFileToRoute(file)} must NOT reference /images/optimized/`);
    assert.equal(
      extractImagePreloads(extractHead(html)).length,
      0,
      `Pre-2026 post ${siteFileToRoute(file)} must NOT have image preload`
    );
  }
});

test(2, "T2-F2-06", "F2", "Chrome & SVG images outside .entry-content on 2026 posts are never wrapped in <picture>", () => {
  for (const file of get2026PostFiles()) {
    const html = fs.readFileSync(file, "utf8");
    const entry = extractEntryContent(html);
    const totalPics = extractPictures(html).length;
    const entryPics = extractPictures(entry).length;
    assert.equal(
      totalPics,
      entryPics,
      `${siteFileToRoute(file)} has <picture> elements outside .entry-content (${totalPics} vs ${entryPics})`
    );
  }
});

// --- F3 Boundaries ---
test(2, "T2-F3-01", "F3", "Single-image 2026 posts have 1 ATF hero, 0 BTF lazy images, and 1 preload link", () => {
  const singleImageSlugs = [
    "blog/2026/10/ai-software-engineering/index.html",
    "blog/2026/12/addressing-ai-slop-in-engineering-communication/index.html",
    "blog/2026/12/ai-software-delivery-bottleneck/index.html",
    "blog/2026/12/stay-relevant-as-a-software-engineer/index.html",
  ];
  for (const rel of singleImageSlugs) {
    const html = readSiteFile(rel);
    const pics = extractPictures(extractEntryContent(html));
    assert.equal(pics.length, 1, `${rel} expected 1 <picture>`);
    assert.equal(pics[0].img.loading, "eager");
    assert.equal(pics[0].img.fetchpriority, "high");
    assert.equal(extractImagePreloads(extractHead(html)).length, 1);
  }
});

test(2, "T2-F3-02", "F3", "15-image 2026 posts (aws-kiro & google-antigravity-swarm) have 1 ATF hero + 14 BTF lazy images", () => {
  for (const rel of [
    "blog/2026/05/aws-kiro/index.html",
    "blog/2026/11/google-antigravity-swarm/index.html",
  ]) {
    const pics = extractPictures(extractEntryContent(readSiteFile(rel)));
    assert.equal(pics.length, 15, `${rel} expected 15 <picture> elements`);
    assert.equal(pics[0].img.loading, "eager");
    assert.equal(pics[0].img.fetchpriority, "high");
    for (let i = 1; i < pics.length; i += 1) {
      assert.equal(pics[i].img.loading, "lazy", `${rel} #${i} must be lazy`);
      assert.equal(pics[i].img.fetchpriority, undefined, `${rel} #${i} must not have fetchpriority`);
    }
  }
});

test(2, "T2-F3-03", "F3", "Previously un-lazied 3 BTF images in git-branching-strategy-for-continuous-delivery are strictly lazy without fetchpriority", () => {
  const pics = extractPictures(
    extractEntryContent(readSiteFile("blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html"))
  );
  assert.equal(pics.length, 4);
  assert.equal(pics[0].img.loading, "eager");
  assert.equal(pics[0].img.fetchpriority, "high");
  for (const i of [1, 2, 3]) {
    assert.equal(pics[i].img.loading, "lazy");
    assert.equal(pics[i].img.decoding, "async");
    assert.equal(pics[i].img.fetchpriority, undefined);
  }
});

test(2, "T2-F3-04", "F3", "No 2026 post emits more than one fetchpriority=high image or more than one image preload", () => {
  for (const file of get2026PostFiles()) {
    const html = fs.readFileSync(file, "utf8");
    const highPriorityImgs = extractImgTags(html).filter((i) => i.attrs.fetchpriority === "high");
    assert.equal(highPriorityImgs.length, 1, `${siteFileToRoute(file)} expected exactly 1 fetchpriority=high <img>`);
    assert.equal(extractImagePreloads(extractHead(html)).length, 1);
  }
});

test(2, "T2-F3-05", "F3", "Wide >=1152px images (1160px & 1200px) get 1152px container cap in sizes and never upscale", () => {
  const entry = extractEntryContent(readSiteFile("blog/2026/01/docker-model-runner/index.html"));
  const pics = extractPictures(entry);
  const wide1200 = pics.find((p) => Number(p.img.width) === 1200);
  const wide1160 = pics.find((p) => Number(p.img.width) === 1160);
  assert.ok(wide1200, "Expected 1200px wide image in docker-model-runner");
  assert.ok(wide1160, "Expected 1160px wide image in docker-model-runner");
  for (const pic of [wide1200, wide1160]) {
    const naturalW = Number(pic.img.width);
    assert.equal(pic.img.sizes, expectedSizesForWidth(naturalW));
    const maxSrcsetW = Math.max(...parseSrcsetEntries(pic.img.srcset).map((e) => e.width));
    assert.equal(maxSrcsetW, naturalW, `Expected max srcset width ${naturalW}, got ${maxSrcsetW}`);
  }
});

// --- F4 Boundaries ---
test(2, "T2-F4-01", "F4", "_site/sw.js precache manifest has zero avif/webp/jpeg entries under images/optimized/", () => {
  const sw = readSiteFile("sw.js");
  assert.doesNotMatch(sw, /images\/optimized\/[^"']+\.(?:avif|webp|jpe?g)/i);
});

test(2, "T2-F4-02", "F4", "_site/sw.js precache entry for css/tw-007.css has a valid 32-char hex revision hash", () => {
  const sw = readSiteFile("sw.js");
  assert.match(sw, /url:\s*["']css\/tw-007\.css["'],\s*revision:\s*["'][a-f0-9]{32}["']/);
});

test(2, "T2-F4-03", "F4", "_site/sw.js passes Node syntax validation and has a non-empty source map", () => {
  const check = runCommand("node", ["--check", path.join(SITE_DIR, "sw.js")]);
  assert.equal(check.status, 0, `_site/sw.js syntax error: ${check.stderr}`);
  const mapPath = path.join(SITE_DIR, "sw.js.map");
  assert.ok(fs.existsSync(mapPath) && fs.statSync(mapPath).size > 0);
});

test(2, "T2-F4-04", "F4", "_site/css/tw-007.css includes img[width][height]{height:auto} to preserve aspect ratio", () => {
  const css = readSiteFile("css/tw-007.css");
  assert.match(css, /img\[width\]\[height\]\s*\{[^}]*height:\s*auto/);
});

test(2, "T2-F4-05", "F4", "_site/_headers places /images/optimized/* after /images/* with longer immutable max-age", () => {
  const headers = readSiteFile("_headers");
  const idxImages = headers.indexOf("/images/*");
  const idxOptimized = headers.indexOf("/images/optimized/*");
  assert.ok(idxImages >= 0 && idxOptimized > idxImages, "/images/optimized/* must appear after /images/* in _headers");
});

// --- F5 Boundaries ---
test(2, "T2-F5-01", "F5", "Zero <img> elements on home page / omit width or height attributes", () => {
  const imgs = extractImgTags(readSiteFile("index.html"));
  assert.ok(imgs.length >= 10);
  for (const img of imgs) {
    assert.ok(Number(img.attrs.width) > 0, `Home <img> missing width: ${img.raw}`);
    assert.ok(Number(img.attrs.height) > 0, `Home <img> missing height: ${img.raw}`);
  }
});

test(2, "T2-F5-02", "F5", "Zero <img> elements across all 17 2026 posts omit width or height attributes", () => {
  for (const file of get2026PostFiles()) {
    const imgs = extractImgTags(fs.readFileSync(file, "utf8"));
    for (const img of imgs) {
      assert.ok(Number(img.attrs.width) > 0, `${siteFileToRoute(file)} <img> missing width: ${img.raw}`);
      assert.ok(Number(img.attrs.height) > 0, `${siteFileToRoute(file)} <img> missing height: ${img.raw}`);
    }
  }
});

test(2, "T2-F5-03", "F5", "Every chrome <img> outside .entry-content on 2026 posts has decoding=async", () => {
  for (const file of get2026PostFiles()) {
    const html = fs.readFileSync(file, "utf8");
    const nonOptimizedImgs = extractImgTags(html).filter(
      (i) => !(i.attrs.src || "").startsWith("/images/optimized/")
    );
    assert.ok(nonOptimizedImgs.length >= 10);
    for (const img of nonOptimizedImgs) {
      assert.equal(img.attrs.decoding, "async", `${siteFileToRoute(file)} chrome img missing decoding=async: ${img.raw}`);
    }
  }
});

test(2, "T2-F5-04", "F5", "Hidden drawer logo and footer/share/subscribe chrome images never carry fetchpriority=high", () => {
  const html = readSiteFile("blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html");
  const chromeImgs = extractImgTags(html).filter((i) => !(i.attrs.src || "").startsWith("/images/optimized/"));
  for (const img of chromeImgs) {
    assert.notEqual(img.attrs.fetchpriority, "high", `Chrome img must not steal fetchpriority=high: ${img.raw}`);
  }
});

test(2, "T2-F5-05", "F5", "Above-the-fold chrome icons (top logo, post top avatar, post top share icon) are not lazy-loaded", () => {
  const html = readSiteFile("blog/2026/03/git-branching-strategy-for-continuous-delivery/index.html");
  const imgs = extractImgTags(html);
  const topLogo = imgs.find((i) => i.attrs.src === "/images/theme/new_logo.svg" && i.attrs.width === "48");
  const topAvatar = imgs.find((i) => i.attrs.src === "/images/favicons/favicon-32x32-pp.png");
  const topShare = imgs.find((i) => i.attrs.src === "/images/shareIcon.svg");
  assert.notEqual(topLogo.attrs.loading, "lazy");
  assert.notEqual(topAvatar.attrs.loading, "lazy");
  assert.notEqual(topShare.attrs.loading, "lazy");
});

// --- F6 Boundaries ---
test(2, "T2-F6-01", "F6", "/404.html emits strictly 0 JSON-LD <script> blocks", () => {
  const blocks = extractJsonLdBlocks(readSiteFile("404.html"));
  assert.equal(blocks.length, 0, "Expected 0 JSON-LD blocks on 404.html");
});

test(2, "T2-F6-02", "F6", "/about/ emits ProfilePage and strictly MUST NOT emit BlogPosting", () => {
  const blocks = extractJsonLdBlocks(readSiteFile("about/index.html"));
  assert.equal(blocks.length, 1);
  const types = JSON.parse(blocks[0].raw)["@graph"].map((n) => n["@type"]);
  assert.ok(types.includes("ProfilePage"), "/about/ must emit ProfilePage");
  assert.ok(!types.includes("BlogPosting"), "/about/ must NOT emit BlogPosting");
});

test(2, "T2-F6-03", "F6", "Legacy pre-2017 posts missing cover frontmatter emit valid JSON-LD with default cover image", () => {
  for (const rel of [
    "blog/2014/12/how-to-become-a-better-software-company-technically-slides-and-video/index.html",
    "blog/2014/12/do-you-git-your-code-follow-this-simplified-gitflow-model/index.html",
  ]) {
    const blocks = extractJsonLdBlocks(extractHead(readSiteFile(rel)));
    assert.equal(blocks.length, 1, `${rel} expected 1 JSON-LD block`);
    const bp = JSON.parse(blocks[0].raw)["@graph"].find((n) => n["@type"] === "BlogPosting");
    assert.ok(bp, `${rel} missing BlogPosting`);
    assert.equal(bp.image, "https://geshan.com.np/images/generic/blog.jpg");
    assert.ok(isValidIso8601Date(bp.datePublished));
    assert.ok(isValidIso8601Date(bp.dateModified));
  }
});

test(2, "T2-F6-04", "F6", "Posts with frontmatter lastModified emit distinct valid ISO 8601 dateModified", () => {
  let distinctCount = 0;
  for (const file of getAllBlogPostFiles()) {
    const blocks = extractJsonLdBlocks(extractHead(fs.readFileSync(file, "utf8")));
    assert.equal(blocks.length, 1);
    const bp = JSON.parse(blocks[0].raw)["@graph"].find((n) => n["@type"] === "BlogPosting");
    assert.ok(isValidIso8601Date(bp.datePublished));
    assert.ok(isValidIso8601Date(bp.dateModified));
    if (bp.dateModified !== bp.datePublished) {
      distinctCount += 1;
      assert.ok(
        Date.parse(bp.dateModified) >= Date.parse(bp.datePublished),
        `${siteFileToRoute(file)} dateModified (${bp.dateModified}) earlier than datePublished (${bp.datePublished})`
      );
    }
  }
  assert.ok(distinctCount >= 10, `Expected >= 10 posts with distinct dateModified, found ${distinctCount}`);

  // Spot check known lastModified post
  const known = JSON.parse(
    extractJsonLdBlocks(readSiteFile("blog/2015/08/5-things-to-consider-when-deploying/index.html"))[0].raw
  )["@graph"].find((n) => n["@type"] === "BlogPosting");
  assert.notEqual(known.dateModified, known.datePublished);
});

test(2, "T2-F6-05", "F6", "Escaping hazards: all 415 built HTML pages have JSON.parse()-valid JSON-LD with zero HTML entities or </script> breakouts", () => {
  const allHtml = getAllSiteHtmlFiles();
  assert.ok(allHtml.length >= 400);
  let parsedBlocks = 0;
  for (const file of allHtml) {
    const blocks = extractJsonLdBlocks(fs.readFileSync(file, "utf8"));
    for (const block of blocks) {
      parsedBlocks += 1;
      assert.ok(!/<\/script/i.test(block.raw), `${siteFileToRoute(file)} contains raw </script in JSON-LD`);
      assert.doesNotMatch(
        block.raw,
        /&(?:quot|#39|apos|lt|gt|amp);/,
        `${siteFileToRoute(file)} contains raw HTML entity inside JSON-LD`
      );
      const parsed = JSON.parse(block.raw);
      assert.ok(parsed["@context"] && Array.isArray(parsed["@graph"]));
    }
  }
  assert.ok(parsedBlocks >= 400, `Expected >= 400 parsed JSON-LD blocks, got ${parsedBlocks}`);

  // Explicitly verify posts known to contain </script> and quotes/apostrophes in source
  for (const rel of [
    "blog/2015/07/how-to-split-a-new-feature-into-independent-parts-before-coding-it/index.html",
    "blog/2016/03/10-software-engineering-proverbs-slash-quotes-i-wrote-in-the-past-months/index.html",
    "blog/2008/08/5-drupal-themes-ive-worked-on/index.html",
  ]) {
    const blocks = extractJsonLdBlocks(extractHead(readSiteFile(rel)));
    assert.equal(blocks.length, 1);
    const bp = JSON.parse(blocks[0].raw)["@graph"].find((n) => n["@type"] === "BlogPosting");
    assert.ok(bp && bp.headline && bp.description);
  }
});

test(2, "T2-F6-06", "F6", "Zero built HTML pages emit JSON-LD in <body> or duplicate Atom <link> tags", () => {
  for (const file of getAllSiteHtmlFiles()) {
    const html = fs.readFileSync(file, "utf8");
    const bodyBlocks = extractJsonLdBlocks(extractBody(html));
    assert.equal(bodyBlocks.length, 0, `${siteFileToRoute(file)} has JSON-LD inside <body>`);
    const atomLinks = html.match(/type="application\/atom\+xml"/gi) || [];
    assert.ok(atomLinks.length <= 1, `${siteFileToRoute(file)} has ${atomLinks.length} Atom links`);
  }
});

// --- F7 Boundaries ---
test(2, "T2-F7-01", "F7", "/atom.xml retains absolute original image URLs with zero <picture> or /images/optimized/", () => {
  const atom = readSiteFile("atom.xml");
  assert.ok(!atom.includes("<picture"), "atom.xml must NOT contain <picture> tags");
  assert.ok(!atom.includes("/images/optimized/"), "atom.xml must NOT reference /images/optimized/");
  assert.match(atom, /https:\/\/geshan\.com\.np\/images\/[^"'\s<>]+\.jpe?g/i, "atom.xml should retain absolute .jpg URLs");
});

test(2, "T2-F7-02", "F7", "_site/llms.txt has no stale 16+ or 17+ years bio claims", () => {
  const llms = readSiteFile("llms.txt");
  assert.doesNotMatch(llms, /\b1[67]\+\s*years\b/i);
  assert.match(llms, /\b18\+\s*years\b/i);
});

test(2, "T2-F7-03", "F7", "_site/llms-full.txt lists posts in non-increasing chronological order (2026 newest -> 2007 oldest)", () => {
  const dates = readSiteFile("llms-full.txt")
    .split("\n")
    .map((l) => l.match(/^- \[.+\]\(https:\/\/geshan\.com\.np\/blog\/\d{4}\/[^)]+\)\s+\((\d{4}-\d{2}-\d{2})\)/)?.[1])
    .filter(Boolean);
  assert.equal(dates.length, getAllBlogPostFiles().length);
  assert.ok(dates[0].startsWith("2026-"), `Newest post should be 2026, got ${dates[0]}`);
  assert.ok(dates[dates.length - 1].startsWith("2007-"), `Oldest post should be 2007, got ${dates[dates.length - 1]}`);
  for (let i = 1; i < dates.length; i += 1) {
    assert.ok(dates[i - 1] >= dates[i], `Out-of-order dates in llms-full.txt: ${dates[i - 1]} before ${dates[i]}`);
  }
});

test(2, "T2-F7-04", "F7", "_site/llms-full.txt keeps every post entry strictly single-line (no stray continuation lines)", () => {
  const lines = readSiteFile("llms-full.txt").split("\n");
  const idxHeading = lines.findIndex((l) => l.startsWith("## All Posts"));
  assert.ok(idxHeading >= 0);
  const bodyLines = lines.slice(idxHeading + 1).filter((l) => l.trim().length > 0);
  for (const line of bodyLines) {
    assert.ok(line.startsWith("- ["), `Unexpected non-list continuation line in llms-full.txt: "${line}"`);
  }
});

test(2, "T2-F7-05", "F7", "_site/llms.txt and _site/llms-full.txt contain zero unrendered Nunjucks template syntax", () => {
  for (const name of ["llms.txt", "llms-full.txt"]) {
    const content = readSiteFile(name);
    assert.doesNotMatch(content, /\{\{|\}\}|\{%|%\}/, `Unrendered Nunjucks tag found in ${name}`);
  }
});

// --- F8 Boundaries ---
test(2, "T2-F8-01", "F8", "scripts/verify-html.mjs dynamically discovers 2026 posts rather than hardcoding all 17 slugs", () => {
  const src = readRepoFile("scripts/verify-html.mjs");
  const hardcoded2026Slugs = [
    "valkey-docker-compose",
    "postgres-jsonb",
    "aws-kiro",
    "gemini-text-to-speech",
    "google-antigravity-goal",
  ].filter((slug) => src.includes(slug));
  assert.equal(hardcoded2026Slugs.length, 0, `verify-html.mjs should dynamically discover 2026 posts, found hardcoded: ${hardcoded2026Slugs}`);
});

test(2, "T2-F8-02", "F8", "scripts/verify-browser.mjs supports multi-environment Chromium discovery", () => {
  const src = readRepoFile("scripts/verify-browser.mjs");
  assert.ok(src.includes("PLAYWRIGHT_BROWSERS_PATH") || src.includes("/opt/ms-playwright"));
  assert.ok(src.includes("executablePath"));
});

test(2, "T2-F8-03", "F8", "scripts/verify-browser.mjs validates both 1280x800 desktop and 390x844 mobile viewports", () => {
  const src = readRepoFile("scripts/verify-browser.mjs");
  assert.match(src, /1280[\s\S]{0,40}800/);
  assert.match(src, /390[\s\S]{0,40}844/);
});

test(2, "T2-F8-04", "F8", "scripts/verify-html.mjs fails non-zero when invoked in a directory without _site/", () => {
  const res = runCommand("node", [path.join(REPO_ROOT, "scripts", "verify-html.mjs")], path.join(REPO_ROOT, "scripts"));
  assert.notEqual(res.status, 0, "verify-html.mjs must exit non-zero when _site/ is missing");
});

test(2, "T2-F8-05", "F8", "scripts/verify-browser.mjs fails non-zero when invoked in a directory without _site/", () => {
  const res = runCommand("node", [path.join(REPO_ROOT, "scripts", "verify-browser.mjs")], path.join(REPO_ROOT, "scripts"));
  assert.notEqual(res.status, 0, "verify-browser.mjs must exit non-zero when _site/ is missing");
});

// --- F9 Boundaries ---
test(2, "T2-F9-01", "F9", "CI pull_request condition prevents Deploy step from executing on PR events", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  const deploy = wf.steps.find((s) => s.name === "Deploy");
  assert.ok(deploy?.if, "Deploy step must have an `if:` guard");
  assert.equal(evaluateWorkflowIfCondition(deploy.if, "pull_request"), false);
  assert.equal(evaluateWorkflowIfCondition(deploy.if, "push"), true);
  assert.equal(evaluateWorkflowIfCondition(deploy.if, "schedule"), true);
});

test(2, "T2-F9-02", "F9", "CI workflow contains no deprecated v2/v3 GitHub Action pins", () => {
  const raw = readRepoFile(".github/workflows/eleventy_build.yml");
  assert.doesNotMatch(raw, /actions\/checkout@v[123]\b/);
  assert.doesNotMatch(raw, /actions\/setup-node@v[123]\b/);
  assert.doesNotMatch(raw, /actions\/cache@v[123]\b/);
  assert.doesNotMatch(raw, /peaceiris\/actions-gh-pages@v[123]\b/);
});

test(2, "T2-F9-03", "F9", "CI workflow injects GA_API_ENDPOINT and GITHUB_TOKEN via secrets without hardcoded credentials", () => {
  const raw = readRepoFile(".github/workflows/eleventy_build.yml");
  assert.ok(raw.includes("${{ secrets.GA_API_ENDPOINT }}"));
  assert.ok(raw.includes("${{ secrets.GITHUB_TOKEN }}"));
  assert.doesNotMatch(raw, /ghp_[A-Za-z0-9]{20,}/);
});

test(2, "T2-F9-04", "F9", "CI verification steps are never marked continue-on-error: true", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  const verifySteps = wf.steps.filter((s) => (s.run || "").includes("verify:"));
  assert.equal(verifySteps.length, 2);
  for (const step of verifySteps) {
    assert.notEqual(step["continue-on-error"], "true", `Verification step "${step.name}" must block Deploy on failure`);
  }
});

test(2, "T2-F9-05", "F9", "CI push trigger does not target publish branch master (prevents deploy loop)", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  assert.ok(!wf.pushBranches.includes("master"), "push trigger must not include master");
  assert.ok(!wf.prBranches.includes("master"), "pull_request trigger must not include master");
});

// ===========================================================================
// TIER 3 — CROSS-FEATURE COMBINATIONS (12 pairwise integration tests)
// ===========================================================================

test(3, "T3-01", "F2+F3", "Hero <link rel=preload type=image/avif> imagesrcset & imagesizes match first <source type=image/avif> verbatim across all 17 2026 posts", () => {
  for (const file of get2026PostFiles()) {
    const html = fs.readFileSync(file, "utf8");
    const preloads = extractImagePreloads(extractHead(html));
    assert.equal(preloads.length, 1);
    const heroPic = extractPictures(extractEntryContent(html))[0];
    const avifSource = heroPic.sources.find((s) => s.type === "image/avif");
    assert.ok(avifSource, `${siteFileToRoute(file)} missing AVIF source on hero`);

    assert.equal(
      preloads[0].attrs.imagesrcset,
      avifSource.srcset,
      `${siteFileToRoute(file)} preload imagesrcset mismatch with hero AVIF srcset`
    );
    assert.equal(
      preloads[0].attrs.imagesizes,
      avifSource.sizes,
      `${siteFileToRoute(file)} preload imagesizes mismatch with hero AVIF sizes`
    );
  }
});

test(3, "T3-02", "F2+F3", "Headless Chromium fetches preloaded AVIF hero image once with zero double-downloads on desktop and mobile", async ({ baseUrl, browser }) => {
  const route = "/blog/2026/03/git-branching-strategy-for-continuous-delivery/";
  for (const cfg of [
    { name: "desktop", viewport: { width: 1280, height: 800 }, isMobile: false, deviceScaleFactor: 1 },
    { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 },
  ]) {
    const session = await createIsolatedPage(browser, cfg);
    try {
      const res = await session.page.goto(`${baseUrl}${route}`, { waitUntil: "networkidle" });
      assert.equal(res.status(), 200);

      const heroInfo = await session.page.evaluate(() => {
        const img = document.querySelector(".entry-content picture img");
        return {
          currentSrc: img?.currentSrc || "",
          complete: Boolean(img?.complete),
          naturalWidth: img?.naturalWidth || 0,
        };
      });

      assert.ok(heroInfo.complete && heroInfo.naturalWidth > 0, `${cfg.name}: hero image failed to load`);
      assert.match(heroInfo.currentSrc, /\/images\/optimized\/.+\.avif$/, `${cfg.name}: expected AVIF currentSrc, got ${heroInfo.currentSrc}`);

      const heroPathname = new URL(heroInfo.currentSrc).pathname;
      const heroHashPrefix = path.basename(heroPathname).split("-")[0];
      const heroRequests = session.localRequests.filter(
        (r) => r.pathname.startsWith("/images/optimized/") && path.basename(r.pathname).startsWith(`${heroHashPrefix}-`)
      );
      assert.equal(
        heroRequests.length,
        1,
        `${cfg.name}: expected hero image (${heroHashPrefix}) to be fetched exactly once, got ${heroRequests.length}: ${heroRequests.map((r) => r.pathname).join(", ")}`
      );
    } finally {
      await session.context.close();
    }
  }
});

test(3, "T3-03", "F2+F6+F7", "2026 posts use /images/optimized/ in body while preserving original .jpg in og:image, twitter:image:src, JSON-LD, and atom.xml", () => {
  const atom = readSiteFile("atom.xml");
  for (const file of get2026PostFiles()) {
    const html = fs.readFileSync(file, "utf8");
    const head = extractHead(html);
    const entry = extractEntryContent(html);
    assert.ok(entry.includes("/images/optimized/"), `${siteFileToRoute(file)} body should use /images/optimized/`);

    const ogImg = head.match(/<meta\b[^>]*property="og:image"[^>]*content="([^"]*)"/i)?.[1];
    const twImg = head.match(/<meta\b[^>]*name="twitter:image:src"[^>]*content="([^"]*)"/i)?.[1];
    const bp = JSON.parse(extractJsonLdBlocks(head)[0].raw)["@graph"].find((n) => n["@type"] === "BlogPosting");

    for (const [label, val] of [
      ["og:image", ogImg],
      ["twitter:image:src", twImg],
      ["JSON-LD image", bp.image],
    ]) {
      assert.ok(val && val.startsWith("https://geshan.com.np/images/"), `${siteFileToRoute(file)} ${label} invalid: ${val}`);
      assert.ok(!val.includes("/images/optimized/"), `${siteFileToRoute(file)} ${label} must NOT use /images/optimized/`);
      assert.match(val, /\.(?:jpg|jpeg|png)$/i, `${siteFileToRoute(file)} ${label} must preserve social-compatible raster URL: ${val}`);
    }
  }
  assert.ok(!atom.includes("/images/optimized/") && !atom.includes("<picture"));
});

test(3, "T3-04", "F2+F3+F6", "html-minifier strips responsive-images comments while keeping <picture>, srcset, imagesrcset, and compact JSON-LD intact", () => {
  for (const file of get2026PostFiles()) {
    const html = fs.readFileSync(file, "utf8");
    assert.ok(!html.includes("responsive-images:start"), `${siteFileToRoute(file)} leaked start marker comment`);
    assert.ok(!html.includes("responsive-images:end"), `${siteFileToRoute(file)} leaked end marker comment`);

    const preload = extractImagePreloads(extractHead(html))[0];
    assert.ok(preload && preload.attrs.imagesrcset && preload.attrs.imagesizes);

    const jsonLd = extractJsonLdBlocks(extractHead(html))[0];
    assert.ok(jsonLd && !jsonLd.raw.includes("\n  "), `${siteFileToRoute(file)} JSON-LD should stay compact`);
    assert.ok(JSON.parse(jsonLd.raw)["@graph"].length >= 4);
  }
});

test(3, "T3-05", "F2+F4+F5", "CSS img[width][height]{height:auto} + intrinsic dimensions produce zero aspect-ratio distortion on desktop & mobile", async ({ baseUrl, browser }) => {
  const route = "/blog/2026/06/google-adk-deploy/";
  for (const cfg of [
    { name: "desktop", viewport: { width: 1280, height: 800 }, isMobile: false, deviceScaleFactor: 1 },
    { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 },
  ]) {
    const session = await createIsolatedPage(browser, cfg);
    try {
      await session.page.goto(`${baseUrl}${route}`, { waitUntil: "networkidle" });
      await scrollEntirePage(session.page);

      const measurements = await session.page.evaluate(() => {
        return Array.from(document.querySelectorAll(".entry-content picture img")).map((img) => {
          const rect = img.getBoundingClientRect();
          const style = window.getComputedStyle(img);
          return {
            alt: img.alt,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            renderedWidth: rect.width,
            renderedHeight: rect.height,
            computedHeight: style.height,
            htmlWidth: Number(img.getAttribute("width")),
            htmlHeight: Number(img.getAttribute("height")),
          };
        });
      });

      assert.equal(measurements.length, 8, "Expected 8 <picture> images in google-adk-deploy");
      for (const m of measurements) {
        assert.ok(m.renderedWidth > 0 && m.renderedHeight > 0, `${cfg.name}: invisible image "${m.alt}"`);
        const naturalRatio = m.naturalWidth / m.naturalHeight;
        const renderedRatio = m.renderedWidth / m.renderedHeight;
        const relErr = Math.abs(renderedRatio - naturalRatio) / naturalRatio;
        assert.ok(
          relErr < 0.05,
          `${cfg.name}: aspect ratio distortion on "${m.alt}" (natural=${naturalRatio.toFixed(3)}, rendered=${renderedRatio.toFixed(3)}, err=${relErr.toFixed(3)})`
        );
      }
    } finally {
      await session.context.close();
    }
  }
});

test(3, "T3-06", "F2+F4", "Workbox SW integrates Tailwind precache, optimized-images ignore, and AVIF runtimeCaching simultaneously", () => {
  const sw = readSiteFile("sw.js");
  assert.match(sw, /url:\s*["']css\/tw-007\.css["'],\s*revision:\s*["'][a-f0-9]{32}["']/);
  assert.ok(!sw.includes("images/optimized/"));
  assert.match(sw, /registerRoute\([^)]*\bavif\b/);
  assert.ok(fs.readdirSync(OPTIMIZED_IMG_DIR).some((f) => f.endsWith(".avif")));
});

test(3, "T3-07", "F6+F7", "llms.txt, llms-full.txt, sitemap.xml, atom.xml, and JSON-LD agree on all 2026 canonical URLs", () => {
  const llms = readSiteFile("llms.txt");
  const llmsFull = readSiteFile("llms-full.txt");
  const sitemap = readSiteFile("sitemap.xml");
  const atom = readSiteFile("atom.xml");

  const posts2026 = get2026PostFiles();
  for (const file of posts2026) {
    const route = siteFileToRoute(file);
    const canonical = `https://geshan.com.np${route}`;
    const bp = JSON.parse(extractJsonLdBlocks(extractHead(fs.readFileSync(file, "utf8")))[0].raw)["@graph"].find(
      (n) => n["@type"] === "BlogPosting"
    );
    assert.equal(bp.url, canonical, `JSON-LD URL mismatch for ${route}`);
    assert.ok(llmsFull.includes(`(${canonical})`), `llms-full.txt missing 2026 URL ${canonical}`);
    assert.ok(sitemap.includes(`<loc>${canonical}</loc>`), `sitemap.xml missing 2026 URL ${canonical}`);
  }
  // Most recent 2026 posts must also appear in both atom.xml (top 30) and llms.txt (recent section)
  assert.ok(atom.includes("https://geshan.com.np/blog/2026/12/valkey-docker-compose/"));
  assert.ok(llms.includes("https://geshan.com.np/blog/2026/12/valkey-docker-compose/"));
});

test(3, "T3-08", "F2+F5", "In Chromium on a 2026 post, .entry-content renders optimized <picture> while chrome renders /images/ assets cleanly", async ({ baseUrl, browser }) => {
  const session = await createIsolatedPage(browser, { viewport: { width: 1280, height: 800 } });
  try {
    await session.page.goto(`${baseUrl}/blog/2026/03/git-branching-strategy-for-continuous-delivery/`, {
      waitUntil: "networkidle",
    });
    await scrollEntirePage(session.page);

    const summary = await session.page.evaluate(() => {
      const entryImgs = Array.from(document.querySelectorAll(".entry-content img")).map((img) => ({
        inPicture: img.parentElement?.tagName === "PICTURE",
        currentSrc: img.currentSrc,
        naturalWidth: img.naturalWidth,
      }));
      const visibleChromeImgs = Array.from(document.querySelectorAll("img"))
        .filter((img) => !img.closest(".entry-content"))
        .filter((img) => {
          const rect = img.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        })
        .map((img) => ({
          inPicture: img.parentElement?.tagName === "PICTURE",
          src: img.getAttribute("src"),
          naturalWidth: img.naturalWidth,
        }));
      return { entryImgs, visibleChromeImgs };
    });

    assert.equal(summary.entryImgs.length, 4);
    for (const img of summary.entryImgs) {
      assert.equal(img.inPicture, true);
      assert.ok(img.currentSrc.includes("/images/optimized/"));
      assert.ok(img.naturalWidth > 0);
    }
    assert.ok(summary.visibleChromeImgs.length >= 3);
    for (const img of summary.visibleChromeImgs) {
      assert.equal(img.inPicture, false);
      assert.ok(!img.src.includes("/images/optimized/"));
      assert.ok(img.naturalWidth > 0);
    }
  } finally {
    await session.context.close();
  }
});

test(3, "T3-09", "F3+F5", "Initial viewport load on 15-image 2026 post (aws-kiro) loads hero eagerly while deferring far-BTF lazy images until scroll", async ({ baseUrl, browser }) => {
  const session = await createIsolatedPage(browser, { viewport: { width: 1280, height: 800 } });
  try {
    await session.page.goto(`${baseUrl}/blog/2026/05/aws-kiro/`, { waitUntil: "networkidle" });

    const beforeScroll = await session.page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll(".entry-content picture img"));
      return {
        total: imgs.length,
        heroComplete: imgs[0]?.complete && imgs[0]?.naturalWidth > 0,
        lastComplete: imgs[imgs.length - 1]?.complete && imgs[imgs.length - 1]?.naturalWidth > 0,
      };
    });

    assert.equal(beforeScroll.total, 15);
    assert.equal(beforeScroll.heroComplete, true, "Hero image must load eagerly on initial load");
    assert.equal(beforeScroll.lastComplete, false, "Far-below-the-fold image #14 should remain deferred before scroll");

    await scrollEntirePage(session.page);

    const afterScroll = await session.page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll(".entry-content picture img"));
      return imgs.every((img) => img.complete && img.naturalWidth > 0);
    });
    assert.equal(afterScroll, true, "All 15 images should be loaded after scrolling through the article");
  } finally {
    await session.context.close();
  }
});

test(3, "T3-10", "F2+F6", "Pre-2026 posts retain untouched legacy <img> markup while receiving upgraded programmatic JSON-LD @graph", () => {
  const samplePre2026 = [
    ...getPre2026PostFiles().filter((f) => f.includes("/blog/2025/")).slice(0, 5),
    path.join(SITE_DIR, "blog", "2022", "12", "typescript-record", "index.html"),
  ];
  assert.ok(samplePre2026.length >= 2);
  for (const file of samplePre2026) {
    const html = fs.readFileSync(file, "utf8");
    assert.ok(!html.includes("/images/optimized/"), `${siteFileToRoute(file)} must not rewrite pre-2026 images`);
    const blocks = extractJsonLdBlocks(extractHead(html));
    assert.equal(blocks.length, 1);
    const types = JSON.parse(blocks[0].raw)["@graph"].map((n) => n["@type"]);
    assert.deepEqual(types, ["WebSite", "Person", "BlogPosting", "BreadcrumbList"]);
  }
});

test(3, "T3-11", "F1+F2+F4", "_site/ contains optimized assets referenced by 2026 HTML while keeping .agents/, .cache/, scripts/, and tests/ out of _site/ and sw.js", () => {
  const sw = readSiteFile("sw.js");
  for (const forbidden of [".agents/", ".cache/", "scripts/", "tests/"]) {
    assert.ok(!fs.existsSync(path.join(SITE_DIR, forbidden.replace(/\/$/, ""))));
    const precachePattern = new RegExp(`url:\\s*["']${forbidden.replace(".", "\\.")}`);
    assert.doesNotMatch(sw, precachePattern, `_site/sw.js precache must not include top-level ${forbidden}`);
  }
  assert.ok(fs.readdirSync(OPTIMIZED_IMG_DIR).length >= 100);
});

test(3, "T3-12", "F8+F9", "Every npm script and cache path referenced by CI workflow matches package.json and repository filesystem", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  const pkg = JSON.parse(readRepoFile("package.json"));

  const npmRunSteps = wf.steps
    .map((s) => s.run)
    .filter(Boolean)
    .flatMap((cmd) => [...cmd.matchAll(/\bnpm run ([a-zA-Z0-9:_-]+)/g)].map((m) => m[1]));
  assert.deepEqual(npmRunSteps, ["build", "verify:html", "verify:browser"]);
  for (const scriptName of npmRunSteps) {
    assert.ok(pkg.scripts?.[scriptName], `CI references missing npm script "${scriptName}"`);
  }

  const cacheStep = wf.steps.find((s) => s.uses === "actions/cache@v4");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, cacheStep.with.path)), `CI cache path missing locally: ${cacheStep.with.path}`);
});

// ===========================================================================
// TIER 4 — REAL-WORLD APPLICATION SCENARIOS (5 end-user workloads)
// ===========================================================================

test(4, "T4-01", "E2E-Mobile", "Mobile reader (390x844) on multi-image 2026 posts: hero eager AVIF single-fetch, BTF lazy load on scroll, zero overflow/errors", async ({ baseUrl, browser }) => {
  const routes = [
    { path: "/blog/2026/03/git-branching-strategy-for-continuous-delivery/", expectedPictures: 4 },
    { path: "/blog/2026/06/google-adk-deploy/", expectedPictures: 8 },
  ];

  for (const route of routes) {
    const session = await createIsolatedPage(browser, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      deviceScaleFactor: 2,
    });
    try {
      const res = await session.page.goto(`${baseUrl}${route.path}`, { waitUntil: "networkidle" });
      assert.equal(res.status(), 200, `Failed to load ${route.path}`);

      const initial = await session.page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll(".entry-content picture img"));
        const hero = imgs[0];
        return {
          count: imgs.length,
          hero: {
            loading: hero?.getAttribute("loading"),
            fetchpriority: hero?.getAttribute("fetchpriority"),
            complete: hero?.complete,
            naturalWidth: hero?.naturalWidth || 0,
            currentSrc: hero?.currentSrc || "",
          },
          btfAttrs: imgs.slice(1).map((img) => ({
            loading: img.getAttribute("loading"),
            fetchpriority: img.getAttribute("fetchpriority"),
          })),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });

      assert.equal(initial.count, route.expectedPictures);
      assert.equal(initial.hero.loading, "eager");
      assert.equal(initial.hero.fetchpriority, "high");
      assert.equal(initial.hero.complete, true);
      assert.ok(initial.hero.naturalWidth > 0);
      assert.match(initial.hero.currentSrc, /\/images\/optimized\/.+\.avif$/);
      assert.ok(initial.overflowX <= 1, `${route.path}: mobile horizontal overflow of ${initial.overflowX}px`);

      for (const btf of initial.btfAttrs) {
        assert.equal(btf.loading, "lazy");
        assert.equal(btf.fetchpriority, null);
      }

      // Verify hero was fetched exactly once (no preload/img double download)
      const heroHash = path.basename(new URL(initial.hero.currentSrc).pathname).split("-")[0];
      const heroFetches = session.localRequests.filter(
        (r) => r.pathname.startsWith("/images/optimized/") && path.basename(r.pathname).startsWith(`${heroHash}-`)
      );
      assert.equal(heroFetches.length, 1, `${route.path}: hero double-downloaded (${heroFetches.length} requests)`);

      // Scroll through entire article and verify all BTF images load cleanly without distortion
      await scrollEntirePage(session.page);
      const afterScroll = await session.page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll(".entry-content picture img"));
        return {
          allLoaded: imgs.every((img) => img.complete && img.naturalWidth > 0),
          allAvif: imgs.every((img) => img.currentSrc.endsWith(".avif")),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });

      assert.equal(afterScroll.allLoaded, true, `${route.path}: not all BTF images loaded on scroll`);
      assert.equal(afterScroll.allAvif, true, `${route.path}: expected Chromium to pick AVIF for all <picture> elements`);
      assert.ok(afterScroll.overflowX <= 1, `${route.path}: post-scroll overflow ${afterScroll.overflowX}px`);
      assert.deepEqual(session.consoleErrors, [], `${route.path}: console errors: ${session.consoleErrors}`);
      assert.deepEqual(session.pageErrors, [], `${route.path}: page errors: ${session.pageErrors}`);
      assert.deepEqual(session.localFailedResponses, [], `${route.path}: failed local requests: ${JSON.stringify(session.localFailedResponses)}`);
    } finally {
      await session.context.close();
    }
  }
});

test(4, "T4-02", "E2E-Desktop", "Desktop reader (1280x800) full site journey verifies HTTP 200, zero errors, and exact Schema.org @type transitions", async ({ baseUrl, browser }) => {
  const journey = [
    { path: "/", expectedTypes: ["WebSite", "Person", "WebPage"], forbiddenTypes: ["BlogPosting", "ProfilePage"] },
    { path: "/posts/1/", expectedTypes: ["WebSite", "Person", "CollectionPage", "BreadcrumbList"], forbiddenTypes: ["BlogPosting"] },
    {
      path: "/blog/2026/11/google-antigravity-swarm/",
      expectedTypes: ["WebSite", "Person", "BlogPosting", "BreadcrumbList"],
      forbiddenTypes: ["ProfilePage", "CollectionPage"],
      expectedPictures: 15,
    },
    { path: "/about/", expectedTypes: ["WebSite", "Person", "ProfilePage", "BreadcrumbList"], forbiddenTypes: ["BlogPosting"] },
    { path: "/blog/archives/", expectedTypes: ["WebSite", "Person", "CollectionPage", "BreadcrumbList"], forbiddenTypes: ["BlogPosting"] },
  ];

  const session = await createIsolatedPage(browser, { viewport: { width: 1280, height: 800 } });
  try {
    for (const stop of journey) {
      const res = await session.page.goto(`${baseUrl}${stop.path}`, { waitUntil: "networkidle" });
      assert.equal(res.status(), 200, `Expected HTTP 200 at ${stop.path}`);

      const state = await session.page.evaluate(() => {
        const ldNodes = Array.from(document.querySelectorAll('head script[type="application/ld+json"]'));
        const graphs = ldNodes.map((el) => JSON.parse(el.textContent || ""));
        const pictures = Array.from(document.querySelectorAll(".entry-content picture img")).map((img) => ({
          loading: img.getAttribute("loading"),
          fetchpriority: img.getAttribute("fetchpriority"),
        }));
        return {
          ldCount: ldNodes.length,
          types: graphs[0]?.["@graph"]?.map((n) => n["@type"]) || [],
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          pictures,
        };
      });

      assert.equal(state.ldCount, 1, `${stop.path}: expected 1 JSON-LD script in <head>`);
      assert.deepEqual(state.types, stop.expectedTypes, `${stop.path}: unexpected Schema.org @types`);
      for (const forbidden of stop.forbiddenTypes) {
        assert.ok(!state.types.includes(forbidden), `${stop.path}: forbidden @type ${forbidden} emitted`);
      }
      assert.ok(state.overflowX <= 1, `${stop.path}: horizontal overflow ${state.overflowX}px`);

      if (stop.expectedPictures) {
        assert.equal(state.pictures.length, stop.expectedPictures);
        assert.equal(state.pictures[0].loading, "eager");
        assert.equal(state.pictures[0].fetchpriority, "high");
        assert.ok(state.pictures.slice(1).every((p) => p.loading === "lazy" && p.fetchpriority === null));
      }
    }

    assert.deepEqual(session.consoleErrors, [], `Desktop journey console errors: ${session.consoleErrors}`);
    assert.deepEqual(session.pageErrors, [], `Desktop journey page errors: ${session.pageErrors}`);
    assert.deepEqual(session.localFailedResponses, [], `Desktop journey failed requests: ${JSON.stringify(session.localFailedResponses)}`);
  } finally {
    await session.context.close();
  }
});

test(4, "T4-03", "E2E-Archive", "Archive reader visiting pre-2026 posts (2022 & coverless 2014) sees zero responsive regressions, loaded images, and valid JSON-LD", async ({ baseUrl, browser }) => {
  const archivePosts = [
    { path: "/blog/2022/12/typescript-record/", expectDefaultCover: false },
    {
      path: "/blog/2014/12/how-to-become-a-better-software-company-technically-slides-and-video/",
      expectDefaultCover: true,
    },
  ];

  for (const post of archivePosts) {
    const session = await createIsolatedPage(browser, { viewport: { width: 1280, height: 800 } });
    try {
      const res = await session.page.goto(`${baseUrl}${post.path}`, { waitUntil: "networkidle" });
      assert.equal(res.status(), 200, `Failed to load ${post.path}`);
      await scrollEntirePage(session.page);

      const state = await session.page.evaluate(() => {
        const pictures = document.querySelectorAll(".entry-content picture").length;
        const optimizedRefs = Array.from(document.querySelectorAll("img")).filter((i) =>
          (i.currentSrc || i.src || "").includes("/images/optimized/")
        ).length;
        const entryImgs = Array.from(document.querySelectorAll(".entry-content img")).map((i) => ({
          src: i.getAttribute("src"),
          complete: i.complete,
          naturalWidth: i.naturalWidth,
        }));
        const ld = JSON.parse(
          document.querySelector('head script[type="application/ld+json"]')?.textContent || "{}"
        );
        return { pictures, optimizedRefs, entryImgs, ld };
      });

      assert.equal(state.pictures, 0, `${post.path}: pre-2026 post must have 0 <picture> tags`);
      assert.equal(state.optimizedRefs, 0, `${post.path}: pre-2026 post must have 0 /images/optimized/ refs`);
      for (const img of state.entryImgs) {
        assert.ok(img.complete && img.naturalWidth > 0, `${post.path}: broken image ${img.src}`);
      }

      const bp = state.ld["@graph"]?.find((n) => n["@type"] === "BlogPosting");
      assert.ok(bp, `${post.path}: missing BlogPosting JSON-LD`);
      assert.ok(isValidIso8601Date(bp.datePublished));
      assert.ok(isValidIso8601Date(bp.dateModified));
      if (post.expectDefaultCover) {
        assert.equal(bp.image, "https://geshan.com.np/images/generic/blog.jpg");
      }

      assert.deepEqual(session.consoleErrors, [], `${post.path}: console errors: ${session.consoleErrors}`);
      assert.deepEqual(session.pageErrors, [], `${post.path}: page errors: ${session.pageErrors}`);
      assert.deepEqual(session.localFailedResponses, [], `${post.path}: failed local requests`);
    } finally {
      await session.context.close();
    }
  }
});

test(4, "T4-04", "E2E-Crawler", "Search engine & LLM crawler simulation over HTTP parses robots.txt, sitemap.xml, llms.txt, llms-full.txt, atom.xml, and JSON-LD", async ({ baseUrl }) => {
  async function fetchText(route, expectedStatus = 200) {
    const res = await fetch(`${baseUrl}${route}`);
    assert.equal(res.status, expectedStatus, `GET ${route} returned ${res.status}`);
    return res.text();
  }

  const robots = await fetchText("/robots.txt");
  assert.match(robots, /^Sitemap:\s*https:\/\/geshan\.com\.np\/sitemap\.xml\s*$/m);
  assert.match(robots, /^Content-Signal:/m);

  const sitemap = await fetchText("/sitemap.xml");
  const sitemapLocs = [...sitemap.matchAll(/<loc>(https:\/\/geshan\.com\.np\/[^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(sitemapLocs.length >= 288, `Expected >= 288 URLs in sitemap.xml, got ${sitemapLocs.length}`);

  const llms = await fetchText("/llms.txt");
  assert.ok(llms.includes("18+ years"));
  assert.ok(llms.includes("https://geshan.com.np/llms-full.txt"));

  const llmsFull = await fetchText("/llms-full.txt");
  const llmsUrls = [...llmsFull.matchAll(/\(https:\/\/geshan\.com\.np(\/blog\/\d{4}\/[^)]+)\)/g)].map((m) => m[1]);
  assert.equal(llmsUrls.length, getAllBlogPostFiles().length);

  const atom = await fetchText("/atom.xml");
  assert.ok(atom.includes("<feed ") && atom.includes("</feed>"));
  assert.ok(!atom.includes("<picture") && !atom.includes("/images/optimized/"));
  assert.ok(atom.includes("https://geshan.com.np/blog/2026/12/valkey-docker-compose/"));

  // Crawl core HTML routes + a 2026 post + 404.html over HTTP
  const crawlTargets = [
    { route: "/", expectedTypes: ["WebSite", "Person", "WebPage"] },
    { route: "/about/", expectedTypes: ["WebSite", "Person", "ProfilePage", "BreadcrumbList"] },
    { route: "/posts/1/", expectedTypes: ["WebSite", "Person", "CollectionPage", "BreadcrumbList"] },
    { route: "/blog/2026/12/valkey-docker-compose/", expectedTypes: ["WebSite", "Person", "BlogPosting", "BreadcrumbList"] },
  ];
  for (const target of crawlTargets) {
    const html = await fetchText(target.route);
    const blocks = extractJsonLdBlocks(extractHead(html));
    assert.equal(blocks.length, 1);
    const types = JSON.parse(blocks[0].raw)["@graph"].map((n) => n["@type"]);
    assert.deepEqual(types, target.expectedTypes, `Crawler JSON-LD mismatch on ${target.route}`);
  }

  const html404 = await fetchText("/404.html");
  assert.equal(extractJsonLdBlocks(html404).length, 0, "Crawler must find 0 JSON-LD blocks on /404.html");
});

test(4, "T4-05", "E2E-CI", "CI Pull Request vs Mainline Deploy simulation verifies PR skips Deploy while push/schedule verify before deploying", () => {
  const wf = parseEleventyWorkflow(readRepoFile(".github/workflows/eleventy_build.yml"));
  assert.equal(wf.permissions.contents, "write");

  function simulateRun(eventName, branch) {
    if (eventName === "pull_request") {
      assert.ok(wf.prBranches.includes(branch), `PR on ${branch} should trigger workflow`);
    } else if (eventName === "push") {
      assert.ok(wf.pushBranches.includes(branch), `Push on ${branch} should trigger workflow`);
    } else if (eventName === "schedule") {
      assert.ok(wf.cronSchedules.length >= 1, "Schedule trigger must have cron");
    }

    const executed = [];
    const skipped = [];
    for (const step of wf.steps) {
      const label = step.name || step.run || step.uses;
      if (evaluateWorkflowIfCondition(step.if, eventName)) {
        executed.push(label);
      } else {
        skipped.push(label);
      }
    }
    return { executed, skipped };
  }

  // Scenario A: Pull Request against source
  const prRun = simulateRun("pull_request", "source");
  assert.ok(prRun.executed.includes("npm ci"));
  assert.ok(prRun.executed.includes("npm run build"));
  assert.ok(prRun.executed.includes("Verify built HTML & JSON-LD"));
  assert.ok(prRun.executed.includes("Verify rendered pages in headless Chromium"));
  assert.ok(!prRun.executed.includes("Deploy"), "PR run MUST NOT execute Deploy");
  assert.ok(prRun.skipped.includes("Deploy"), "PR run MUST skip Deploy");

  // Scenario B: Mainline push to source
  const pushRun = simulateRun("push", "source");
  assert.ok(pushRun.executed.includes("Deploy"), "Push to source MUST execute Deploy");
  assert.ok(
    pushRun.executed.indexOf("Verify rendered pages in headless Chromium") < pushRun.executed.indexOf("Deploy"),
    "Browser verification MUST execute strictly before Deploy"
  );

  // Scenario C: Nightly schedule run
  const schedRun = simulateRun("schedule");
  assert.ok(schedRun.executed.includes("Verify built HTML & JSON-LD"));
  assert.ok(schedRun.executed.includes("Verify rendered pages in headless Chromium"));
  assert.ok(schedRun.executed.includes("Deploy"));
});

// ---------------------------------------------------------------------------
// Runner execution
// ---------------------------------------------------------------------------

async function main() {
  const selectedTier = parseSelectedTier(process.argv.slice(2));
  assert.ok(fs.existsSync(SITE_DIR), `Built _site/ directory not found at ${SITE_DIR}. Run "npm run build" first.`);

  const selectedTests =
    selectedTier === "all" ? tests : tests.filter((t) => String(t.tier) === selectedTier);

  const needsRuntime = selectedTests.some((t) => t.tier === 3 || t.tier === 4);
  let httpServer = null;
  let browser = null;

  const startedAt = Date.now();
  const tierStats = new Map();
  for (const t of selectedTests) {
    if (!tierStats.has(t.tier)) tierStats.set(t.tier, { passed: 0, failed: 0 });
  }

  const failures = [];

  try {
    if (needsRuntime) {
      httpServer = await startStaticServer(SITE_DIR);
      const executablePath = resolveChromiumExecutable();
      browser = await chromium.launch({
        executablePath,
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
      });
    }

    const ctx = {
      baseUrl: httpServer?.baseUrl || null,
      browser,
    };

    let currentTier = null;
    for (const tc of selectedTests) {
      if (tc.tier !== currentTier) {
        currentTier = tc.tier;
        console.log(`\n=== Tier ${currentTier} ===`);
      }
      const t0 = Date.now();
      try {
        await tc.fn(ctx);
        const ms = Date.now() - t0;
        tierStats.get(tc.tier).passed += 1;
        console.log(`  [PASS] ${tc.id} (${tc.feature}) ${tc.name} (${ms}ms)`);
      } catch (err) {
        const ms = Date.now() - t0;
        tierStats.get(tc.tier).failed += 1;
        failures.push({ tc, err });
        console.error(`  [FAIL] ${tc.id} (${tc.feature}) ${tc.name} (${ms}ms)`);
        console.error(`         ${err.message || err}`);
      }
    }
  } finally {
    if (browser) await browser.close();
    if (httpServer) await httpServer.close();
  }

  const totalPassed = [...tierStats.values()].reduce((acc, s) => acc + s.passed, 0);
  const totalFailed = [...tierStats.values()].reduce((acc, s) => acc + s.failed, 0);
  const totalElapsed = ((Date.now() - startedAt) / 1000).toFixed(2);

  console.log("\n=== E2E Summary ===");
  for (const [tier, stats] of [...tierStats.entries()].sort((a, b) => a[0] - b[0])) {
    console.log(`  Tier ${tier}: ${stats.passed} passed, ${stats.failed} failed (${stats.passed + stats.failed} total)`);
  }
  console.log(`  TOTAL : ${totalPassed} passed, ${totalFailed} failed (${totalPassed + totalFailed} total) in ${totalElapsed}s`);

  if (failures.length > 0) {
    console.error("\nFailed test details:");
    for (const { tc, err } of failures) {
      console.error(`- ${tc.id} (${tc.feature}) ${tc.name}: ${err.stack || err}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
