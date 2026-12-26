const fs = require("fs");
const path = require("path");

const RESPONSIVE_IMAGE_MIN_YEAR = 2026;
const IMAGE_CACHE_DIR = ".cache/@11ty/img";
const IMAGE_URL_PATH = "/images/optimized/";

const START_MARKER = "<!-- responsive-images:start -->";
const END_MARKER = "<!-- responsive-images:end -->";

const SKIP_EXTENSIONS = new Set([".svg", ".gif"]);
const STRIP_ATTRS = new Set([
  "src",
  "srcset",
  "sizes",
  "width",
  "height",
  "loading",
  "decoding",
  "fetchpriority",
]);

let eleventyImagePromise;
async function getEleventyImage() {
  if (!eleventyImagePromise) {
    eleventyImagePromise = import("@11ty/eleventy-img").then(
      (mod) => mod.default || mod
    );
  }
  return eleventyImagePromise;
}

function decodeBasicEntities(str) {
  if (!str || typeof str !== "string") return "";
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseAttributes(tagStr) {
  const attrs = {};
  // Strip leading <img and trailing /?>
  const inner = tagStr.replace(/^<img\b/i, "").replace(/\/?>$/, "");
  const attrRegex =
    /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(inner)) !== null) {
    const name = match[1].toLowerCase();
    const rawVal =
      match[2] !== undefined
        ? match[2]
        : match[3] !== undefined
        ? match[3]
        : match[4] !== undefined
        ? match[4]
        : true;
    attrs[name] =
      typeof rawVal === "string" ? decodeBasicEntities(rawVal) : true;
  }
  return attrs;
}

function computeSizes(naturalWidth) {
  const w = Number(naturalWidth);
  if (!Number.isFinite(w) || w >= 1152) {
    return "(min-width: 1152px) 1152px, (min-width: 768px) 100vw, calc(100vw - 2rem)";
  }
  if (w >= 768) {
    return `(min-width: ${w}px) ${w}px, (min-width: 768px) 100vw, calc(100vw - 2rem)`;
  }
  return `(min-width: ${w + 32}px) ${w}px, calc(100vw - 2rem)`;
}

function isEligibleOutputPath(outputPath) {
  if (!outputPath || !outputPath.endsWith(".html")) {
    return false;
  }
  const normalized = outputPath.replace(/\\/g, "/");
  const match = /\/blog\/(\d{4})\//.exec(normalized);
  if (!match) {
    return false;
  }
  return Number(match[1]) >= RESPONSIVE_IMAGE_MIN_YEAR;
}

function resolveLocalImagePath(src) {
  const rootDir = path.resolve(process.cwd());
  const rootPrefix = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;
  const cleanSrc = src.split(/[?#]/)[0];
  const relativePath = cleanSrc.replace(/^\/+/, "");
  const directPath = path.resolve(rootDir, relativePath);
  if (directPath.startsWith(rootPrefix) && fs.existsSync(directPath)) {
    return directPath;
  }
  try {
    const decodedPath = path.resolve(
      rootDir,
      decodeURIComponent(relativePath)
    );
    if (decodedPath.startsWith(rootPrefix) && fs.existsSync(decodedPath)) {
      return decodedPath;
    }
  } catch {
    // ignore malformed URI encoding
  }
  return null;
}

function escapeHtmlAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function findTagEnd(html, startIndex) {
  let quote = null;
  for (let i = startIndex; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function findClosingTagEnd(lowerHtml, tagName, fromIndex) {
  const needle = `</${tagName}`;
  let idx = lowerHtml.indexOf(needle, fromIndex);
  while (idx !== -1) {
    const afterName = idx + needle.length;
    const nextChar = lowerHtml[afterName];
    if (
      nextChar === ">" ||
      nextChar === "/" ||
      nextChar === " " ||
      nextChar === "\t" ||
      nextChar === "\n" ||
      nextChar === "\r" ||
      nextChar === "\f"
    ) {
      const closeGt = lowerHtml.indexOf(">", afterName);
      return closeGt === -1 ? lowerHtml.length : closeGt + 1;
    }
    idx = lowerHtml.indexOf(needle, afterName);
  }
  return lowerHtml.length;
}

function findContentImgTags(region) {
  const lower = region.toLowerCase();
  const matches = [];
  let i = 0;

  while (i < region.length) {
    const lt = region.indexOf("<", i);
    if (lt === -1) break;

    if (lower.startsWith("<!--", lt)) {
      const commentEnd = lower.indexOf("-->", lt + 4);
      i = commentEnd === -1 ? region.length : commentEnd + 3;
      continue;
    }

    const tagEnd = findTagEnd(region, lt + 1);
    if (tagEnd === -1) break;

    const nameStart = lt + 1;
    let nameEnd = nameStart;
    while (nameEnd < tagEnd && /[a-z0-9-]/i.test(lower[nameEnd])) {
      nameEnd++;
    }
    const tagName = lower.slice(nameStart, nameEnd);
    const hasWordBoundary = nameEnd === tagEnd || /[\s/>]/.test(lower[nameEnd]);

    if (
      hasWordBoundary &&
      (tagName === "picture" || tagName === "script" || tagName === "style")
    ) {
      i = findClosingTagEnd(lower, tagName, tagEnd + 1);
      continue;
    }

    if (hasWordBoundary && tagName === "img") {
      matches.push({
        tag: region.slice(lt, tagEnd + 1),
        index: lt,
        end: tagEnd + 1,
      });
    }

    i = tagEnd + 1;
  }

  return matches;
}

async function responsiveImagesTransform(content, outputPath) {
  if (!isEligibleOutputPath(outputPath)) {
    return content;
  }

  const startIdx = content.indexOf(START_MARKER);
  const endIdx = content.lastIndexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return content;
  }

  const before = content.slice(0, startIdx + START_MARKER.length);
  const region = content.slice(startIdx + START_MARKER.length, endIdx);
  const after = content.slice(endIdx);

  const matches = findContentImgTags(region);

  if (matches.length === 0) {
    return content;
  }

  const Image = await getEleventyImage();
  let imgIndex = 0;
  let heroPreload = null;
  let resultRegion = "";
  let cursor = 0;

  for (const item of matches) {
    resultRegion += region.slice(cursor, item.index);
    cursor = item.end;

    const attrs = parseAttributes(item.tag);
    const src = typeof attrs.src === "string" ? attrs.src.trim() : "";

    // Defensive skips
    if (
      attrs["eleventy:ignore"] !== undefined ||
      attrs["data-echo"] !== undefined ||
      !src ||
      /^data:/i.test(src) ||
      /^(https?:)?\/\//i.test(src)
    ) {
      resultRegion += item.tag;
      continue;
    }

    const ext = path.extname(src.split(/[?#]/)[0]).toLowerCase();
    if (SKIP_EXTENSIONS.has(ext)) {
      resultRegion += item.tag;
      continue;
    }

    const localPath = resolveLocalImagePath(src);
    if (!localPath) {
      console.warn(
        `[responsiveImages] Missing local image "${src}" in ${outputPath}; leaving original <img> untouched.`
      );
      resultRegion += item.tag;
      continue;
    }

    const formats =
      ext === ".png" ? ["avif", "webp", "png"] : ["avif", "webp", "jpeg"];
    const metadata = await Image(localPath, {
      widths: [400, 768, "auto"],
      formats,
      outputDir: IMAGE_CACHE_DIR,
      urlPath: IMAGE_URL_PATH,
      sharpAvifOptions: { quality: 50, effort: 4 },
      sharpWebpOptions: { quality: 80 },
      sharpJpegOptions: { quality: 82, mozjpeg: true },
    });

    const fallbackList =
      metadata.png || metadata.jpeg || Object.values(metadata)[0];
    const largest = fallbackList[fallbackList.length - 1];
    const sizes = computeSizes(largest.width);

    const imageAttributes = {
      alt: typeof attrs.alt === "string" ? attrs.alt : "",
      sizes,
      decoding: "async",
    };

    if (typeof attrs.title === "string" && attrs.title.length > 0) {
      imageAttributes.title = attrs.title;
    }
    if (typeof attrs.class === "string" && attrs.class.length > 0) {
      imageAttributes.class = attrs.class;
    }

    // Preserve any other non-conflicting custom attributes (e.g., id, data-*)
    for (const [key, val] of Object.entries(attrs)) {
      if (
        STRIP_ATTRS.has(key) ||
        key === "alt" ||
        key === "title" ||
        key === "class"
      ) {
        continue;
      }
      if (typeof val === "string") {
        imageAttributes[key] = val;
      } else if (val === true) {
        imageAttributes[key] = "";
      }
    }

    if (imgIndex === 0) {
      imageAttributes.loading = "eager";
      imageAttributes.fetchpriority = "high";
    } else {
      imageAttributes.loading = "lazy";
    }

    let pictureHtml = Image.generateHTML(metadata, imageAttributes, {
      whitespaceMode: "inline",
    });

    // Ensure the fallback <img> carries natural (largest) intrinsic width & height
    // so CSS max-width:100% renders full natural width on desktop with zero CLS.
    if (largest && largest.width && largest.height) {
      pictureHtml = pictureHtml.replace(
        /<img\b((?:[^>"']|"[^"]*"|'[^']*')*)>/i,
        (imgMatch, imgAttrs) => {
          let updated = imgAttrs;
          if (/(^|\s)width="[^"]*"/i.test(updated)) {
            updated = updated.replace(
              /(^|\s)width="[^"]*"/i,
              `$1width="${largest.width}"`
            );
          } else {
            updated += ` width="${largest.width}"`;
          }
          if (/(^|\s)height="[^"]*"/i.test(updated)) {
            updated = updated.replace(
              /(^|\s)height="[^"]*"/i,
              `$1height="${largest.height}"`
            );
          } else {
            updated += ` height="${largest.height}"`;
          }
          return `<img${updated}>`;
        }
      );
    }

    if (imgIndex === 0 && metadata.avif && metadata.avif.length > 0) {
      // Extract the exact srcset & sizes emitted in <source type="image/avif">
      // so the <head> preload matches the <picture> source verbatim.
      const avifSourceMatch = pictureHtml.match(
        /<source\b[^>]*type="image\/avif"[^>]*>/i
      );
      let avifSrcset = metadata.avif.map((entry) => entry.srcset).join(", ");
      let avifSizes = sizes;
      if (avifSourceMatch) {
        const parsedSource = parseAttributes(avifSourceMatch[0].replace(/^<source\b/i, "<img"));
        if (typeof parsedSource.srcset === "string" && parsedSource.srcset) {
          avifSrcset = parsedSource.srcset;
        }
        if (typeof parsedSource.sizes === "string" && parsedSource.sizes) {
          avifSizes = parsedSource.sizes;
        }
      }
      heroPreload = {
        srcset: avifSrcset,
        sizes: avifSizes,
      };
    }

    resultRegion += pictureHtml;
    imgIndex += 1;
  }

  resultRegion += region.slice(cursor);
  let outputHtml = before + resultRegion + after;

  if (heroPreload) {
    const preloadLink = `<link rel="preload" as="image" imagesrcset="${escapeHtmlAttr(
      heroPreload.srcset
    )}" imagesizes="${escapeHtmlAttr(
      heroPreload.sizes
    )}" type="image/avif" fetchpriority="high">`;
    outputHtml = outputHtml.replace(/<\/head>/i, `${preloadLink}</head>`);
  }

  return outputHtml;
}

module.exports = {
  responsiveImagesTransform,
  RESPONSIVE_IMAGE_MIN_YEAR,
  IMAGE_CACHE_DIR,
  IMAGE_URL_PATH,
  computeSizes,
};
