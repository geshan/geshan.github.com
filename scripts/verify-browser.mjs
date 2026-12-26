#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const SITE_DIR = path.resolve("_site");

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

const BLOCKED_HOSTS = [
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
];

const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "mobile", width: 390, height: 844 },
];

function resolveChromiumExecutable() {
  // 1. Check Playwright's own expected executable if present
  try {
    const pwExec = chromium.executablePath();
    if (pwExec && fs.existsSync(pwExec)) {
      return pwExec;
    }
  } catch {
    // ignore
  }

  // 2. Scan PLAYWRIGHT_BROWSERS_PATH (or /opt/ms-playwright) for installed Chromium builds
  const browsersDir = process.env.PLAYWRIGHT_BROWSERS_PATH || "/opt/ms-playwright";
  if (fs.existsSync(browsersDir)) {
    const dirs = fs
      .readdirSync(browsersDir)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort(
        (a, b) =>
          parseInt(b.replace("chromium-", ""), 10) -
          parseInt(a.replace("chromium-", ""), 10)
      );
    for (const d of dirs) {
      for (const rel of [
        "chrome-linux/chrome",
        "chrome-linux64/chrome",
        "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      ]) {
        const candidate = path.join(browsersDir, d, rel);
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }

  // 3. Fallback to explicit env or system Chrome/Chromium
  const systemCandidates = [
    process.env.CHROME_EXECUTABLE,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);

  for (const candidate of systemCandidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    "No Chromium/Chrome executable found. Set CHROME_EXECUTABLE or PLAYWRIGHT_BROWSERS_PATH."
  );
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url, "http://127.0.0.1");
      let reqPath = decodeURIComponent(urlObj.pathname);
      if (reqPath.endsWith("/")) {
        reqPath += "index.html";
      }
      let filePath = path.join(SITE_DIR, reqPath.replace(/^\/+/, ""));
      if (!filePath.startsWith(SITE_DIR)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function walkHtmlPosts(baseDir) {
  const results = [];
  if (!fs.existsSync(baseDir)) return results;
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name === "index.html") {
        const rel = "/" + path.relative(SITE_DIR, path.dirname(full)).replace(/\\/g, "/") + "/";
        const html = fs.readFileSync(full, "utf8");
        const pictureCount = (html.match(/<picture\b/gi) || []).length;
        results.push({ url: rel, pictureCount });
      }
    }
  }
  walk(baseDir);
  return results.sort((a, b) => a.url.localeCompare(b.url));
}

function selectRoutes() {
  const posts2026 = walkHtmlPosts(path.join(SITE_DIR, "blog/2026"));
  if (posts2026.length === 0) {
    throw new Error("No 2026 posts found in _site/blog/2026/");
  }

  const routes = [
    { url: "/", kind: "home", expectedTypes: ["WebSite", "Person", "WebPage"] },
    { url: "/about/", kind: "about", expectedTypes: ["WebSite", "Person", "ProfilePage", "BreadcrumbList"] },
    { url: "/posts/1/", kind: "collection", expectedTypes: ["WebSite", "Person", "CollectionPage", "BreadcrumbList"] },
    { url: "/blog/archives/", kind: "collection", expectedTypes: ["WebSite", "Person", "CollectionPage", "BreadcrumbList"] },
  ];

  const chosen2026 = new Set();
  const add2026 = (post) => {
    if (post && !chosen2026.has(post.url)) {
      chosen2026.add(post.url);
      routes.push({
        url: post.url,
        kind: "post-2026",
        expectedTypes: ["WebSite", "Person", "BlogPosting", "BreadcrumbList"],
      });
    }
  };

  // 1. Required: git-branching-strategy-for-continuous-delivery (3 previously un-lazy BTF images)
  add2026(posts2026.find((p) => p.url.includes("git-branching-strategy-for-continuous-delivery")));
  // 2. Required: post with narrower <1152px images (google-adk-deploy)
  add2026(posts2026.find((p) => p.url.includes("google-adk-deploy")));
  // 3. Multi-image 2026 post (pick the one with the most images not yet chosen)
  const multiImg = [...posts2026]
    .filter((p) => p.pictureCount >= 4 && !chosen2026.has(p.url))
    .sort((a, b) => b.pictureCount - a.pictureCount)[0];
  add2026(multiImg);
  // 4. Single-image 2026 post
  const singleImg = posts2026.find((p) => p.pictureCount === 1 && !chosen2026.has(p.url));
  add2026(singleImg);

  // Pre-2026 posts
  const pre2026Fixed = "/blog/2022/12/typescript-record/";
  if (fs.existsSync(path.join(SITE_DIR, pre2026Fixed.replace(/^\/+/, ""), "index.html"))) {
    routes.push({
      url: pre2026Fixed,
      kind: "post-pre2026",
      expectedTypes: ["WebSite", "Person", "BlogPosting", "BreadcrumbList"],
    });
  }

  // Dynamically pick a pre-2017 post without frontmatter cover (using local images)
  let pre2017Url = null;
  const preferredPre2017 = "/blog/2014/12/do-you-git-your-code-follow-this-simplified-gitflow-model/";
  if (fs.existsSync(path.join(SITE_DIR, preferredPre2017.replace(/^\/+/, ""), "index.html"))) {
    pre2017Url = preferredPre2017;
  } else {
    for (const year of ["2014", "2015", "2016", "2013"]) {
      const yearPosts = walkHtmlPosts(path.join(SITE_DIR, "blog", year));
      const withLocalImg = yearPosts.find((p) => {
        const html = fs.readFileSync(
          path.join(SITE_DIR, p.url.replace(/^\/+/, ""), "index.html"),
          "utf8"
        );
        return /<img\b[^>]*src="\/images\//i.test(html);
      });
      if (withLocalImg) {
        pre2017Url = withLocalImg.url;
        break;
      }
    }
  }
  if (pre2017Url) {
    routes.push({
      url: pre2017Url,
      kind: "post-pre2026",
      expectedTypes: ["WebSite", "Person", "BlogPosting", "BreadcrumbList"],
    });
  }

  return routes;
}

async function verifyRouteOnViewport(browser, baseUrl, route, viewport) {
  const failures = [];
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    serviceWorkers: "block",
  });
  const page = await context.newPage();

  const pageErrors = [];
  const consoleErrors = [];
  const failedSameOriginRequests = [];
  const optimizedRequests = new Map();
  let cssLoaded = false;

  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const loc = msg.location()?.url || "";
      if (!loc || loc.startsWith(baseUrl)) {
        consoleErrors.push(`${msg.text()} (${loc})`);
      }
    }
  });
  page.on("request", (req) => {
    const u = req.url();
    if (u.startsWith(baseUrl)) {
      const p = new URL(u).pathname;
      if (p.startsWith("/images/optimized/")) {
        optimizedRequests.set(p, (optimizedRequests.get(p) || 0) + 1);
      }
    }
  });
  page.on("response", (res) => {
    const u = res.url();
    if (u.startsWith(baseUrl)) {
      const p = new URL(u).pathname;
      if (p === "/css/tw-007.css" && res.status() === 200) {
        cssLoaded = true;
      }
      if (res.status() >= 400) {
        failedSameOriginRequests.push(`${res.status()} ${p}`);
      }
    }
  });

  await page.route("**/*", (routeReq) => {
    const reqUrl = routeReq.request().url();
    if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) {
      return routeReq.continue();
    }
    const host = new URL(reqUrl).hostname;
    if (BLOCKED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
      return routeReq.abort();
    }
    return routeReq.abort();
  });

  const label = `[${viewport.name}] ${route.url}`;

  try {
    const response = await page.goto(`${baseUrl}${route.url}`, {
      waitUntil: "load",
      timeout: 20000,
    });

    if (!response || response.status() !== 200) {
      failures.push(`${label}: expected HTTP 200, got ${response ? response.status() : "null"}`);
      return failures;
    }

    if (!cssLoaded) {
      failures.push(`${label}: /css/tw-007.css did not load with HTTP 200`);
    }

    // Check overflow
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    if (overflow.scrollWidth > overflow.innerWidth + 2) {
      failures.push(
        `${label}: horizontal overflow detected (scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth})`
      );
    }

    // Check DOM JSON-LD
    const jsonLdCheck = await page.evaluate(() => {
      const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
      return scripts.map((s) => s.textContent || "");
    });
    if (jsonLdCheck.length !== 1) {
      failures.push(`${label}: expected 1 JSON-LD script in DOM, found ${jsonLdCheck.length}`);
    } else {
      try {
        const parsed = JSON.parse(jsonLdCheck[0]);
        const types = new Set((parsed["@graph"] || []).map((n) => n["@type"]));
        for (const expected of route.expectedTypes) {
          if (!types.has(expected)) {
            failures.push(`${label}: JSON-LD missing expected @type "${expected}"`);
          }
        }
        if (route.kind === "about" && types.has("BlogPosting")) {
          failures.push(`${label}: /about/ must NOT emit BlogPosting`);
        }
      } catch (err) {
        failures.push(`${label}: JSON-LD parse error in DOM: ${err.message}`);
      }
    }

    // Check 2026 post responsive images, ATF/BTF priority, preload single-fetch, and lazy loading
    if (route.kind === "post-2026") {
      // Wait for hero image (#0) to finish decoding
      await page.waitForFunction(() => {
        const img = document.querySelector(".entry-content img");
        return img && img.complete && img.naturalWidth > 0;
      }, { timeout: 10000 });

      const heroInfo = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll(".entry-content img")];
        const hero = imgs[0];
        if (!hero) return null;
        const preload = document.querySelector('head link[rel="preload"][as="image"]');
        return {
          totalCount: imgs.length,
          loading: hero.getAttribute("loading"),
          fetchpriority: hero.getAttribute("fetchpriority"),
          decoding: hero.getAttribute("decoding"),
          widthAttr: hero.getAttribute("width"),
          heightAttr: hero.getAttribute("height"),
          complete: hero.complete,
          naturalWidth: hero.naturalWidth,
          currentSrc: hero.currentSrc,
          inPicture: hero.parentElement?.tagName === "PICTURE",
          preloadSrcset: preload?.getAttribute("imagesrcset") || null,
          preloadSizes: preload?.getAttribute("imagesizes") || null,
        };
      });

      if (!heroInfo) {
        failures.push(`${label}: no <img> found inside .entry-content`);
      } else {
        if (!heroInfo.inPicture) {
          failures.push(`${label}: hero image #0 is not wrapped in <picture>`);
        }
        if (heroInfo.fetchpriority !== "high") {
          failures.push(`${label}: hero image #0 expected fetchpriority="high", got "${heroInfo.fetchpriority}"`);
        }
        if (heroInfo.loading === "lazy") {
          failures.push(`${label}: hero image #0 must NOT have loading="lazy"`);
        }
        if (!heroInfo.widthAttr || !heroInfo.heightAttr) {
          failures.push(`${label}: hero image #0 missing width/height attributes`);
        }
        if (!heroInfo.complete || heroInfo.naturalWidth <= 0) {
          failures.push(`${label}: hero image #0 failed to load (naturalWidth=${heroInfo.naturalWidth})`);
        }
        let heroPath = "";
        try {
          heroPath = new URL(heroInfo.currentSrc).pathname;
        } catch {
          heroPath = heroInfo.currentSrc || "";
        }
        if (!heroPath.startsWith("/images/optimized/") || !/\.(avif|webp)$/i.test(heroPath)) {
          failures.push(
            `${label}: hero image #0 currentSrc should be optimized AVIF/WebP, got "${heroPath}"`
          );
        }

        // Verify zero double-download of hero preload (exact URL + cross-width/format variants)!
        const heroFetchCount = optimizedRequests.get(heroPath) || 0;
        const heroBase = path.basename(heroPath);
        const heroHash = heroBase.replace(/-\d+\.[^.]+$/, "");
        let heroVariantTotal = 0;
        const heroVariantPaths = [];
        if (heroHash && heroHash !== heroBase) {
          for (const [reqPath, count] of optimizedRequests.entries()) {
            if (path.basename(reqPath).startsWith(`${heroHash}-`)) {
              heroVariantTotal += count;
              heroVariantPaths.push(`${reqPath} (${count}x)`);
            }
          }
        }
        if (heroFetchCount !== 1 || heroVariantTotal !== 1) {
          failures.push(
            `${label}: hero image "${heroPath}" exact fetches=${heroFetchCount}, total "${heroHash}-*" variant fetches=${heroVariantTotal} [${heroVariantPaths.join(", ")}] (expected 1 — double-download or missed preload!)`
          );
        }

        // Scroll and verify all below-the-fold images (#1..N)
        if (heroInfo.totalCount > 1) {
          const btfAttrs = await page.evaluate(() => {
            return [...document.querySelectorAll(".entry-content img")].slice(1).map((img, i) => ({
              idx: i + 1,
              loading: img.getAttribute("loading"),
              decoding: img.getAttribute("decoding"),
              fetchpriority: img.getAttribute("fetchpriority"),
              widthAttr: img.getAttribute("width"),
              heightAttr: img.getAttribute("height"),
            }));
          });

          for (const btf of btfAttrs) {
            if (btf.loading !== "lazy") {
              failures.push(`${label}: BTF image #${btf.idx} expected loading="lazy", got "${btf.loading}"`);
            }
            if (btf.decoding !== "async") {
              failures.push(`${label}: BTF image #${btf.idx} expected decoding="async", got "${btf.decoding}"`);
            }
            if (btf.fetchpriority !== null) {
              failures.push(`${label}: BTF image #${btf.idx} must NOT have fetchpriority`);
            }
            if (!btf.widthAttr || !btf.heightAttr) {
              failures.push(`${label}: BTF image #${btf.idx} missing width/height attributes`);
            }
          }

          // Scroll each BTF image into view and assert it loads cleanly
          for (let i = 1; i < heroInfo.totalCount; i++) {
            await page.evaluate((index) => {
              const img = document.querySelectorAll(".entry-content img")[index];
              if (img) img.scrollIntoView({ behavior: "instant", block: "center" });
            }, i);
            await page.waitForFunction(
              (index) => {
                const img = document.querySelectorAll(".entry-content img")[index];
                return img && img.complete && img.naturalWidth > 0;
              },
              i,
              { timeout: 10000 }
            );
            const loadedSrc = await page.evaluate((index) => {
              const img = document.querySelectorAll(".entry-content img")[index];
              return img ? img.currentSrc : "";
            }, i);
            if (!loadedSrc.includes("/images/optimized/")) {
              failures.push(`${label}: BTF image #${i} currentSrc not optimized: "${loadedSrc}"`);
            }
          }
        }
      }
    }

    // Check pre-2026 post images load and do NOT use /images/optimized/
    if (route.kind === "post-pre2026") {
      const count = await page.evaluate(
        () => document.querySelectorAll(".entry-content img").length
      );
      for (let i = 0; i < count; i++) {
        const rawSrc = await page.evaluate((index) => {
          const img = document.querySelectorAll(".entry-content img")[index];
          return img ? img.getAttribute("src") || "" : "";
        }, i);
        if (/^(https?:)?\/\//i.test(rawSrc) && !rawSrc.startsWith(baseUrl)) {
          continue;
        }
        await page.evaluate((index) => {
          const img = document.querySelectorAll(".entry-content img")[index];
          if (img) img.scrollIntoView({ behavior: "instant", block: "center" });
        }, i);
        await page.waitForFunction(
          (index) => {
            const img = document.querySelectorAll(".entry-content img")[index];
            return img && img.complete && img.naturalWidth > 0;
          },
          i,
          { timeout: 10000 }
        );
        const src = await page.evaluate((index) => {
          const img = document.querySelectorAll(".entry-content img")[index];
          return img ? img.currentSrc || img.src : "";
        }, i);
        if (src.includes("/images/optimized/")) {
          failures.push(`${label}: pre-2026 image #${i} must NOT reference /images/optimized/`);
        }
      }
    }

    if (pageErrors.length > 0) {
      failures.push(`${label}: uncaught pageerror(s): ${pageErrors.join("; ")}`);
    }
    if (consoleErrors.length > 0) {
      failures.push(`${label}: same-origin console.error(s): ${consoleErrors.join("; ")}`);
    }
    if (failedSameOriginRequests.length > 0) {
      failures.push(`${label}: failed same-origin requests: ${failedSameOriginRequests.join(", ")}`);
    }
  } finally {
    await context.close();
  }

  return failures;
}

async function main() {
  const startMs = Date.now();
  if (!fs.existsSync(SITE_DIR)) {
    console.error("ERROR: _site/ directory does not exist. Run `npm run build` first.");
    process.exit(1);
  }

  const executablePath = resolveChromiumExecutable();
  const routes = selectRoutes();
  const { server, baseUrl } = await startStaticServer();

  console.log(
    `[verify:browser] Serving _site/ on ${baseUrl} | Chromium: ${executablePath} | ` +
      `Testing ${routes.length} routes x ${VIEWPORTS.length} viewports...`
  );

  let browser;
  const allFailures = [];
  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    });

    for (const viewport of VIEWPORTS) {
      for (const route of routes) {
        const failures = await verifyRouteOnViewport(browser, baseUrl, route, viewport);
        if (failures.length === 0) {
          console.log(`  PASS [${viewport.name}] ${route.url} (${route.kind})`);
        } else {
          for (const f of failures) {
            console.error(`  FAIL ${f}`);
            allFailures.push(f);
          }
        }
      }
    }
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  const elapsedMs = Date.now() - startMs;
  if (allFailures.length > 0) {
    console.error(
      `\n[verify:browser] FAILED with ${allFailures.length} failure(s) in ${elapsedMs}ms.`
    );
    process.exit(1);
  }

  console.log(
    `\n[verify:browser] PASS — all ${routes.length * VIEWPORTS.length} route-viewport checks passed in ${elapsedMs}ms.`
  );
}

main().catch((err) => {
  console.error("[verify:browser] Fatal error:", err);
  process.exit(1);
});
