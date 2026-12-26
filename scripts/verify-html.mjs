#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const SITE_DIR = path.resolve("_site");
const MIN_RESPONSIVE_YEAR = 2026;

const errors = [];
const stats = {
  htmlFilesChecked: 0,
  jsonLdBlocksChecked: 0,
  posts2026Checked: 0,
  images2026Checked: 0,
  pre2026PostsChecked: 0,
  optimizedFilesVerified: 0,
};

function fail(msg) {
  errors.push(msg);
}

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (!predicate || predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

function parseAttributes(tagStr) {
  const attrs = {};
  const inner = tagStr.replace(/^<[a-zA-Z0-9]+\b/i, "").replace(/\/?>$/, "");
  const attrRegex =
    /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(inner)) !== null) {
    const name = match[1].toLowerCase();
    const val =
      match[2] !== undefined
        ? match[2]
        : match[3] !== undefined
        ? match[3]
        : match[4] !== undefined
        ? match[4]
        : "";
    attrs[name] = val;
  }
  return attrs;
}

function extractEntryContent(html) {
  const openMatch = /<div\b[^>]*class=(?:"[^"]*\bentry-content\b[^"]*"|'[^']*\bentry-content\b[^']*')[^>]*>/i.exec(
    html
  );
  if (!openMatch) return null;
  const startIdx = openMatch.index + openMatch[0].length;
  const divTokenRegex = /<\/?div\b[^>]*>/gi;
  divTokenRegex.lastIndex = startIdx;
  let depth = 1;
  let token;
  while ((token = divTokenRegex.exec(html)) !== null) {
    if (token[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) {
        return html.slice(startIdx, token.index);
      }
    } else if (!token[0].endsWith("/>")) {
      depth += 1;
    }
  }
  return null;
}

function parseSrcsetUrls(srcset) {
  if (!srcset) return [];
  return srcset
    .split(",")
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
}

function verifySiteFileExists(urlPath, contextLabel) {
  const clean = urlPath.split(/[?#]/)[0];
  if (!clean.startsWith("/")) return;
  const diskPath = path.join(SITE_DIR, clean.replace(/^\/+/, ""));
  let resolved = diskPath;
  if (!fs.existsSync(resolved)) {
    try {
      resolved = path.join(SITE_DIR, decodeURIComponent(clean.replace(/^\/+/, "")));
    } catch {
      // ignore
    }
  }
  if (!fs.existsSync(resolved)) {
    fail(`[missing-asset] ${contextLabel}: "${urlPath}" does not exist in _site/`);
    return false;
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || stat.size === 0) {
    fail(`[empty-asset] ${contextLabel}: "${urlPath}" is empty or not a file`);
    return false;
  }
  return true;
}

function checkNoHtmlEntitiesInJsonStrings(node, relPath, keyPath = "$") {
  if (typeof node === "string") {
    if (/&(?:quot|amp|lt|gt|#39|#x27|apos);/i.test(node)) {
      fail(
        `[jsonld-entity-leak] ${relPath} at ${keyPath} contains HTML entity: "${node.slice(0, 120)}"`
      );
    }
  } else if (Array.isArray(node)) {
    node.forEach((item, i) =>
      checkNoHtmlEntitiesInJsonStrings(item, relPath, `${keyPath}[${i}]`)
    );
  } else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      checkNoHtmlEntitiesInJsonStrings(v, relPath, `${keyPath}.${k}`);
    }
  }
}

function isIsoDate(val) {
  if (typeof val !== "string" || !val) return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) return false;
  return !Number.isNaN(Date.parse(val));
}

function verifyJsonLdForPage(html, relPath) {
  const normRel = "/" + relPath.replace(/\\/g, "/");
  // Ignore third-party or verification static HTML outside Eleventy layouts
  if (
    normRel.startsWith("/admin-blog/") ||
    /^\/google[a-z0-9]+\.html$/i.test(normRel) ||
    !html.includes("<head")
  ) {
    return;
  }

  const scriptRegex =
    /<script\b[^>]*type=(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/gi;
  const blocks = [];
  let m;
  while ((m = scriptRegex.exec(html)) !== null) {
    blocks.push({ raw: m[1], index: m.index });
  }

  if (normRel === "/404.html") {
    if (blocks.length !== 0) {
      fail(`[jsonld-404] ${normRel} should omit JSON-LD, found ${blocks.length} block(s)`);
    }
    return;
  }

  if (blocks.length !== 1) {
    fail(`[jsonld-count] ${normRel} expected 1 JSON-LD block, found ${blocks.length}`);
    return;
  }

  const headCloseIdx = html.search(/<\/head>/i);
  if (headCloseIdx === -1 || blocks[0].index > headCloseIdx) {
    fail(`[jsonld-placement] ${normRel} JSON-LD script must appear inside <head>`);
  }

  let parsed;
  try {
    parsed = JSON.parse(blocks[0].raw);
  } catch (err) {
    fail(`[jsonld-parse] ${normRel} failed JSON.parse(): ${err.message}`);
    return;
  }

  stats.jsonLdBlocksChecked += 1;

  if (parsed["@context"] !== "https://schema.org") {
    fail(`[jsonld-context] ${normRel} invalid @context: ${parsed["@context"]}`);
  }
  if (!Array.isArray(parsed["@graph"]) || parsed["@graph"].length < 2) {
    fail(`[jsonld-graph] ${normRel} missing or empty @graph`);
    return;
  }

  checkNoHtmlEntitiesInJsonStrings(parsed, normRel);

  const byType = new Map();
  for (const node of parsed["@graph"]) {
    if (node && node["@type"]) {
      byType.set(node["@type"], node);
    }
  }

  if (!byType.has("WebSite")) {
    fail(`[jsonld-types] ${normRel} missing WebSite node`);
  }
  const person = byType.get("Person");
  if (!person) {
    fail(`[jsonld-types] ${normRel} missing Person node`);
  } else if ("logo" in person) {
    fail(`[jsonld-person-logo] ${normRel} Person node must not contain invalid "logo" property`);
  }

  const isBlogPost = /^\/blog\/\d{4}\/\d{2}\/[^/]+\/index\.html$/.test(normRel);
  const isAbout = normRel === "/about/index.html";
  const isHome = normRel === "/index.html";
  const isCollection =
    /^\/posts\/\d+\/index\.html$/.test(normRel) ||
    normRel === "/blog/archives/index.html" ||
    /^\/blog\/categories\/(.*\/)?index\.html$/.test(normRel);

  if (isHome) {
    if (!byType.has("WebPage")) {
      fail(`[jsonld-home] ${normRel} expected WebPage in @graph`);
    }
  } else if (isAbout) {
    if (!byType.has("ProfilePage")) {
      fail(`[jsonld-about] ${normRel} expected ProfilePage in @graph`);
    } else {
      const profile = byType.get("ProfilePage");
      if (!profile.mainEntity || !String(profile.mainEntity["@id"] || "").endsWith("#person")) {
        fail(`[jsonld-about] ${normRel} ProfilePage.mainEntity should reference #person`);
      }
    }
    if (byType.has("BlogPosting")) {
      fail(`[jsonld-about] ${normRel} must NOT emit BlogPosting`);
    }
    if (!byType.has("BreadcrumbList")) {
      fail(`[jsonld-about] ${normRel} expected BreadcrumbList in @graph`);
    }
  } else if (isBlogPost) {
    const post = byType.get("BlogPosting");
    if (!post) {
      fail(`[jsonld-post] ${normRel} missing BlogPosting node`);
    } else {
      if (!post.headline || typeof post.headline !== "string") {
        fail(`[jsonld-post] ${normRel} missing headline`);
      }
      if (!post.description || typeof post.description !== "string") {
        fail(`[jsonld-post] ${normRel} missing description`);
      }
      if (!isIsoDate(post.datePublished)) {
        fail(`[jsonld-post] ${normRel} invalid ISO datePublished: ${post.datePublished}`);
      }
      if (!isIsoDate(post.dateModified)) {
        fail(`[jsonld-post] ${normRel} invalid ISO dateModified: ${post.dateModified}`);
      }
      if (typeof post.image !== "string" || !post.image.startsWith("https://")) {
        fail(`[jsonld-post] ${normRel} image must be absolute https URL, got: ${post.image}`);
      }
      if (!post.author || !String(post.author["@id"] || "").endsWith("#person")) {
        fail(`[jsonld-post] ${normRel} author must reference #person via @id`);
      }
      if (!post.publisher || !String(post.publisher["@id"] || "").endsWith("#person")) {
        fail(`[jsonld-post] ${normRel} publisher must reference #person via @id`);
      }
      if (!Number.isInteger(post.wordCount) || post.wordCount <= 0) {
        fail(`[jsonld-post] ${normRel} wordCount must be a positive integer, got: ${post.wordCount}`);
      }
      if (!post.timeRequired || !/^PT\d+M$/.test(post.timeRequired)) {
        fail(`[jsonld-post] ${normRel} invalid timeRequired: ${post.timeRequired}`);
      }
      if ("articleBody" in post) {
        fail(`[jsonld-post] ${normRel} must NOT include bloated/fragile articleBody`);
      }
      if ("articleSection" in post && (!post.articleSection || post.articleSection === "posts")) {
        fail(`[jsonld-post] ${normRel} invalid articleSection: ${post.articleSection}`);
      }
    }
    if (!byType.has("BreadcrumbList")) {
      fail(`[jsonld-post] ${normRel} missing BreadcrumbList`);
    }
  } else if (isCollection) {
    if (!byType.has("CollectionPage")) {
      fail(`[jsonld-collection] ${normRel} missing CollectionPage`);
    }
    if (!byType.has("BreadcrumbList")) {
      fail(`[jsonld-collection] ${normRel} missing BreadcrumbList`);
    }
  }
}

function verify2026PostImages(html, relPath) {
  stats.posts2026Checked += 1;
  const entry = extractEntryContent(html);
  if (!entry) {
    fail(`[2026-entry] ${relPath} missing .entry-content container`);
    return;
  }

  // Ensure no raw local raster <img> exists outside <picture>
  const strippedPictures = entry.replace(/<picture\b[^>]*>[\s\S]*?<\/picture>/gi, "");
  const rawImgs = strippedPictures.match(/<img\b[^>]*>/gi) || [];
  for (const tag of rawImgs) {
    const attrs = parseAttributes(tag);
    const src = attrs.src || "";
    const ext = path.extname(src.split(/[?#]/)[0]).toLowerCase();
    if (
      src.startsWith("/images/") &&
      ext !== ".svg" &&
      ext !== ".gif" &&
      !("eleventy:ignore" in attrs) &&
      !("data-echo" in attrs)
    ) {
      fail(`[2026-unwrapped] ${relPath} has unwrapped local raster <img>: ${src}`);
    }
  }

  const pictures = entry.match(/<picture\b[^>]*>[\s\S]*?<\/picture>/gi) || [];
  if (pictures.length === 0) {
    fail(`[2026-pictures] ${relPath} expected at least 1 <picture> element in .entry-content`);
    return;
  }

  // Verify og:image and twitter:image:src remain absolute .jpg URLs (not optimized)
  const ogImgMatch = html.match(/<meta\b[^>]*property=(?:"og:image"|'og:image'|og:image)[^>]*>/i);
  if (ogImgMatch) {
    const ogAttrs = parseAttributes(ogImgMatch[0]);
    if (!ogAttrs.content || ogAttrs.content.includes("/images/optimized/")) {
      fail(`[2026-og-image] ${relPath} og:image should stay original absolute URL: ${ogAttrs.content}`);
    }
  }

  // Locate <head> preload links
  const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  const headHtml = headMatch ? headMatch[1] : "";
  const preloadMatches =
    headHtml.match(/<link\b[^>]*rel=(?:"preload"|'preload'|preload)[^>]*>/gi) || [];
  const imagePreloads = preloadMatches
    .map((tag) => parseAttributes(tag))
    .filter((a) => a.as === "image");

  if (imagePreloads.length !== 1) {
    fail(
      `[2026-preload] ${relPath} expected exactly 1 <link rel="preload" as="image"> in <head>, found ${imagePreloads.length}`
    );
  }

  pictures.forEach((pic, idx) => {
    stats.images2026Checked += 1;
    const sources = pic.match(/<source\b[^>]*>/gi) || [];
    const parsedSources = sources.map((s) => parseAttributes(s));
    const avifSource = parsedSources.find((s) => s.type === "image/avif");
    const webpSource = parsedSources.find((s) => s.type === "image/webp");

    if (!avifSource || !avifSource.srcset || !avifSource.sizes) {
      fail(`[2026-avif] ${relPath} picture #${idx} missing <source type="image/avif" srcset sizes>`);
    }
    if (!webpSource || !webpSource.srcset || !webpSource.sizes) {
      fail(`[2026-webp] ${relPath} picture #${idx} missing <source type="image/webp" srcset sizes>`);
    }

    const imgMatch = pic.match(/<img\b[^>]*>/i);
    if (!imgMatch) {
      fail(`[2026-img] ${relPath} picture #${idx} missing fallback <img>`);
      return;
    }
    const imgAttrs = parseAttributes(imgMatch[0]);

    if (!imgAttrs.src || !imgAttrs.src.startsWith("/images/optimized/")) {
      fail(`[2026-img-src] ${relPath} picture #${idx} fallback src not under /images/optimized/: ${imgAttrs.src}`);
    }
    if (!imgAttrs.width || !/^\d+$/.test(imgAttrs.width) || Number(imgAttrs.width) <= 0) {
      fail(`[2026-width] ${relPath} picture #${idx} missing/invalid width: ${imgAttrs.width}`);
    }
    if (!imgAttrs.height || !/^\d+$/.test(imgAttrs.height) || Number(imgAttrs.height) <= 0) {
      fail(`[2026-height] ${relPath} picture #${idx} missing/invalid height: ${imgAttrs.height}`);
    }
    if (imgAttrs.decoding !== "async") {
      fail(`[2026-decoding] ${relPath} picture #${idx} expected decoding="async", got: ${imgAttrs.decoding}`);
    }
    if (!imgAttrs.sizes) {
      fail(`[2026-sizes] ${relPath} picture #${idx} missing sizes attribute on <img>`);
    }

    if (idx === 0) {
      if (imgAttrs.fetchpriority !== "high") {
        fail(`[2026-atf-fp] ${relPath} image #0 must have fetchpriority="high", got: ${imgAttrs.fetchpriority}`);
      }
      if (imgAttrs.loading !== "eager") {
        fail(`[2026-atf-loading] ${relPath} image #0 must have loading="eager", got: ${imgAttrs.loading}`);
      }
      if (imagePreloads.length === 1 && avifSource) {
        const preload = imagePreloads[0];
        if (preload.type !== "image/avif") {
          fail(`[2026-preload-type] ${relPath} preload type must be image/avif, got: ${preload.type}`);
        }
        if (preload.fetchpriority !== "high") {
          fail(`[2026-preload-fp] ${relPath} preload must have fetchpriority="high"`);
        }
        if (preload.imagesrcset !== avifSource.srcset) {
          fail(
            `[2026-preload-srcset] ${relPath} preload imagesrcset does not match AVIF <source> srcset verbatim`
          );
        }
        if (preload.imagesizes !== avifSource.sizes) {
          fail(
            `[2026-preload-sizes] ${relPath} preload imagesizes does not match AVIF <source> sizes verbatim`
          );
        }
      }
    } else {
      if (imgAttrs.loading !== "lazy") {
        fail(`[2026-btf-loading] ${relPath} image #${idx} must have loading="lazy", got: ${imgAttrs.loading}`);
      }
      if ("fetchpriority" in imgAttrs) {
        fail(`[2026-btf-fp] ${relPath} image #${idx} must NOT have fetchpriority attribute`);
      }
    }

    // Verify all referenced files exist on disk and are non-empty
    const urlsToVerify = new Set();
    if (imgAttrs.src) urlsToVerify.add(imgAttrs.src);
    parseSrcsetUrls(imgAttrs.srcset).forEach((u) => urlsToVerify.add(u));
    if (avifSource) parseSrcsetUrls(avifSource.srcset).forEach((u) => urlsToVerify.add(u));
    if (webpSource) parseSrcsetUrls(webpSource.srcset).forEach((u) => urlsToVerify.add(u));

    for (const u of urlsToVerify) {
      if (!u.startsWith("/images/optimized/")) {
        fail(`[2026-url-prefix] ${relPath} picture #${idx} URL not under /images/optimized/: ${u}`);
      } else if (verifySiteFileExists(u, `${relPath} picture #${idx}`)) {
        stats.optimizedFilesVerified += 1;
      }
    }
  });
}

function verifyPre2026Post(html, relPath) {
  stats.pre2026PostsChecked += 1;
  if (html.includes("/images/optimized/")) {
    fail(`[pre2026-untouched] ${relPath} must NOT reference /images/optimized/`);
  }
  const entry = extractEntryContent(html);
  if (!entry) return;
  const imgs = entry.match(/<img\b[^>]*>/gi) || [];
  for (const tag of imgs) {
    const attrs = parseAttributes(tag);
    const src = attrs.src || "";
    if (src.startsWith("/images/")) {
      verifySiteFileExists(src, relPath);
    }
  }
}

const SITE_ORIGIN = "https://geshan.com.np";

function hasUrlWithOrigin(text, expectedOrigin) {
  const candidates = text.match(/https?:\/\/[^\s<>)"']+/g) || [];
  for (const raw of candidates) {
    try {
      if (new URL(raw).origin === expectedOrigin) {
        return true;
      }
    } catch {
      // ignore non-URL tokens
    }
  }
  return false;
}

function verifyArtifacts(totalPostCount) {
  // Ensure ignored dirs were never emitted into _site
  for (const forbidden of [".agents", ".cache", "scripts", "tests"]) {
    if (fs.existsSync(path.join(SITE_DIR, forbidden))) {
      fail(`[ignore-leak] _site/${forbidden} should not be emitted by Eleventy`);
    }
  }

  // llms.txt
  const llmsPath = path.join(SITE_DIR, "llms.txt");
  if (!fs.existsSync(llmsPath)) {
    fail("[artifact] Missing _site/llms.txt");
  } else {
    const llms = fs.readFileSync(llmsPath, "utf8");
    if (llms.trim().length < 200) fail("[artifact] _site/llms.txt is unexpectedly short");
    if (!llms.includes("18+ years")) fail("[artifact] _site/llms.txt missing aligned '18+ years' text");
    if (!hasUrlWithOrigin(llms, SITE_ORIGIN)) fail("[artifact] _site/llms.txt missing site URL");
    if (/\{\{|\{%/.test(llms)) fail("[artifact] _site/llms.txt contains unrendered template tags");
    if (llms.includes("\r")) fail("[artifact] _site/llms.txt contains raw CR (\\r) characters");
  }

  // llms-full.txt
  const llmsFullPath = path.join(SITE_DIR, "llms-full.txt");
  if (!fs.existsSync(llmsFullPath)) {
    fail("[artifact] Missing _site/llms-full.txt");
  } else {
    const llmsFull = fs.readFileSync(llmsFullPath, "utf8");
    if (/\{\{|\{%/.test(llmsFull)) fail("[artifact] _site/llms-full.txt contains unrendered template tags");
    if (llmsFull.includes("\r")) fail("[artifact] _site/llms-full.txt contains raw CR (\\r) characters");
    if (!llmsFull.includes(`All Posts (${totalPostCount})`)) {
      fail(`[artifact] _site/llms-full.txt expected 'All Posts (${totalPostCount})'`);
    }
  }

  // sitemap.xml
  const sitemapPath = path.join(SITE_DIR, "sitemap.xml");
  if (!fs.existsSync(sitemapPath)) {
    fail("[artifact] Missing _site/sitemap.xml");
  } else {
    const sitemap = fs.readFileSync(sitemapPath, "utf8");
    const locMatches = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)];
    let validLocCount = 0;
    for (const match of locMatches) {
      const loc = match[1].trim();
      try {
        if (new URL(loc).origin === SITE_ORIGIN) {
          validLocCount++;
        } else {
          fail(`[artifact] _site/sitemap.xml unexpected origin in <loc>: ${loc}`);
        }
      } catch {
        fail(`[artifact] _site/sitemap.xml invalid URL in <loc>: ${loc}`);
      }
    }
    if (!sitemap.includes("<urlset") || validLocCount === 0) {
      fail("[artifact] _site/sitemap.xml invalid content");
    }
  }

  // atom.xml
  const atomPath = path.join(SITE_DIR, "atom.xml");
  if (!fs.existsSync(atomPath)) {
    fail("[artifact] Missing _site/atom.xml");
  } else {
    const atom = fs.readFileSync(atomPath, "utf8");
    if (!atom.includes("<feed")) fail("[artifact] _site/atom.xml missing <feed>");
    if (atom.includes("/images/optimized/")) {
      fail("[artifact] _site/atom.xml must keep original image URLs, not /images/optimized/");
    }
    if (!/https:\/\/geshan\.com\.np\/images\/[^"<\s]+\.jpg/i.test(atom)) {
      fail("[artifact] _site/atom.xml expected absolute .jpg image URLs");
    }
  }

  // tw-007.css
  const cssPath = path.join(SITE_DIR, "css/tw-007.css");
  if (!fs.existsSync(cssPath)) {
    fail("[artifact] Missing _site/css/tw-007.css");
  } else {
    const css = fs.readFileSync(cssPath, "utf8");
    if (css.length < 1000 || !css.includes("max-w-6xl")) {
      fail("[artifact] _site/css/tw-007.css appears incomplete or missing Tailwind classes");
    }
  }

  // sw.js
  const swPath = path.join(SITE_DIR, "sw.js");
  if (!fs.existsSync(swPath)) {
    fail("[artifact] Missing _site/sw.js");
  } else {
    const sw = fs.readFileSync(swPath, "utf8");
    if (sw.includes("images/optimized")) {
      fail("[artifact] _site/sw.js must NOT precache images/optimized/**");
    }
    if (!sw.includes("avif")) {
      fail("[artifact] _site/sw.js runtimeCaching must include avif");
    }
  }
}

function main() {
  const startMs = Date.now();
  if (!fs.existsSync(SITE_DIR)) {
    console.error("ERROR: _site/ directory does not exist. Run `npm run build` first.");
    process.exit(1);
  }

  const htmlFiles = walkFiles(SITE_DIR, (f) => f.endsWith(".html"));
  if (htmlFiles.length === 0) {
    console.error("ERROR: No HTML files found in _site/.");
    process.exit(1);
  }

  let totalPosts = 0;

  for (const fullPath of htmlFiles) {
    const relPath = path.relative(SITE_DIR, fullPath).replace(/\\/g, "/");
    const html = fs.readFileSync(fullPath, "utf8");
    stats.htmlFilesChecked += 1;

    verifyJsonLdForPage(html, relPath);

    const postMatch = /^blog\/(\d{4})\/\d{2}\/[^/]+\/index\.html$/.exec(relPath);
    if (postMatch) {
      totalPosts += 1;
      const year = Number(postMatch[1]);
      if (year >= MIN_RESPONSIVE_YEAR) {
        verify2026PostImages(html, relPath);
      } else {
        verifyPre2026Post(html, relPath);
      }
    }
  }

  if (stats.posts2026Checked === 0) {
    fail("[2026-discovery] Expected >= 1 post in _site/blog/2026/, found 0");
  }

  verifyArtifacts(totalPosts);

  const elapsedMs = Date.now() - startMs;
  console.log(
    `[verify:html] Checked ${stats.htmlFilesChecked} HTML files, ${stats.jsonLdBlocksChecked} JSON-LD blocks, ` +
      `${stats.posts2026Checked} posts (2026+, ${stats.images2026Checked} <picture> images, ${stats.optimizedFilesVerified} asset refs), ` +
      `${stats.pre2026PostsChecked} pre-2026 posts in ${elapsedMs}ms.`
  );

  if (errors.length > 0) {
    console.error(`\n[verify:html] FAILED with ${errors.length} error(s):`);
    for (const err of errors.slice(0, 50)) {
      console.error(`  - ${err}`);
    }
    if (errors.length > 50) {
      console.error(`  ... and ${errors.length - 50} more error(s).`);
    }
    process.exit(1);
  }

  console.log("[verify:html] PASS — all static HTML, responsive image, JSON-LD, llms.txt, and SW checks succeeded.");
}

main();
