const fs = require("fs");
const path = require("path");

const RESPONSIVE_IMAGE_MIN_YEAR = 2026;
const IMAGE_CACHE_DIR = ".cache/@11ty/img";
const IMAGE_URL_PATH = "/images/optimized/";
const DEFAULT_IMAGE_SIZES =
  "(min-width: 1152px) 1152px, (min-width: 768px) 100vw, calc(100vw - 2rem)";

const SKIP_EXTENSIONS = new Set([".svg", ".gif", ".ico"]);
const SERVE_IMAGE_PREFIX = "/.11ty/image/";

function hasOwn(obj, key) {
  return Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);
}

function computeSizes(naturalWidth) {
  const w = Number(naturalWidth);
  if (!Number.isFinite(w) || w <= 0 || w >= 1152) return DEFAULT_IMAGE_SIZES;
  if (w >= 768) {
    return `(min-width: ${w}px) ${w}px, (min-width: 768px) 100vw, calc(100vw - 2rem)`;
  }
  return `(min-width: ${w + 32}px) ${w}px, calc(100vw - 2rem)`;
}

function isEligibleOutputPath(outputPath) {
  if (typeof outputPath !== "string" || !outputPath.endsWith(".html")) return false;
  const segments = outputPath.replaceAll("\\", "/").split("/");
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i + 1];
    if (
      segments[i] === "blog" &&
      seg.length === 4 &&
      [...seg].every((ch) => ch >= "0" && ch <= "9")
    ) {
      return Number(seg) >= RESPONSIVE_IMAGE_MIN_YEAR;
    }
  }
  return false;
}

function hasClass(node, className) {
  const cls = hasOwn(node?.attrs, "class") ? node.attrs.class : "";
  return typeof cls === "string" && cls.trim().split(/\s+/).includes(className);
}

function isRemoteOrDataUrl(src) {
  if (src.startsWith("//")) return true;
  try {
    return Boolean(new URL(src).protocol);
  } catch {
    return false;
  }
}

function stripQueryAndHash(src) {
  const queryIdx = src.indexOf("?");
  const hashIdx = src.indexOf("#");
  let end = src.length;
  if (queryIdx !== -1 && queryIdx < end) end = queryIdx;
  if (hashIdx !== -1 && hashIdx < end) end = hashIdx;
  return src.slice(0, end);
}

function getLocalImageExtension(cleanSrc) {
  try {
    return path.extname(new URL(cleanSrc, "https://local.invalid").pathname).toLowerCase();
  } catch {
    return path.extname(cleanSrc).toLowerCase();
  }
}

function resolveLocalImagePath(cleanSrc, inputPath) {
  const rootDir = path.resolve(process.cwd());
  const rootPrefix = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;
  const isRootRelative = cleanSrc.startsWith("/");
  const baseDir = isRootRelative
    ? rootDir
    : path.resolve(rootDir, path.dirname(inputPath || "."));

  let rawRelative = cleanSrc;
  if (isRootRelative) {
    let i = 0;
    while (i < cleanSrc.length && cleanSrc[i] === "/") i += 1;
    rawRelative = cleanSrc.slice(i);
  }

  const candidates = [rawRelative];
  try {
    const decoded = decodeURIComponent(rawRelative);
    if (decoded !== rawRelative) candidates.push(decoded);
  } catch {
    // ignore malformed URI encoding
  }

  for (const candidate of candidates) {
    const resolved = path.resolve(baseDir, candidate);
    if (resolved.startsWith(rootPrefix) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return resolved;
    }
  }
  return null;
}

function responsiveImagesPrePlugin(context) {
  const outputPath = context?.page?.outputPath || context?.outputPath || "";
  const inputPath = context?.page?.inputPath || context?.inputPath || "";

  if (!isEligibleOutputPath(outputPath)) {
    return (tree) => {
      tree.match({ tag: "img" }, (imgNode) => {
        imgNode.attrs = imgNode.attrs || {};
        imgNode.attrs["eleventy:ignore"] = "";
        return imgNode;
      });
      return tree;
    };
  }

  return (tree) => {
    let imgIndex = 0;

    function visit(nodes, inEntryContent, inPicture) {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        const nextInEntry =
          inEntryContent || (node.tag === "div" && hasClass(node, "entry-content"));
        const nextInPicture = inPicture || node.tag === "picture";

        if (node.tag === "img") {
          const attrs = (node.attrs = node.attrs || {});
          const rawSrc =
            hasOwn(attrs, "src") && typeof attrs.src === "string"
              ? attrs.src.trim()
              : "";

          if (
            !nextInEntry ||
            nextInPicture ||
            (hasOwn(attrs, "eleventy:ignore") && attrs["eleventy:ignore"] !== undefined) ||
            (hasOwn(attrs, "data-echo") && attrs["data-echo"] !== undefined) ||
            !rawSrc ||
            isRemoteOrDataUrl(rawSrc)
          ) {
            attrs["eleventy:ignore"] = "";
            continue;
          }

          const cleanSrc = stripQueryAndHash(rawSrc);
          if (SKIP_EXTENSIONS.has(getLocalImageExtension(cleanSrc))) {
            attrs["eleventy:ignore"] = "";
            continue;
          }

          const resolvedPath = resolveLocalImagePath(cleanSrc, inputPath);
          if (!resolvedPath) {
            console.warn(
              `[responsiveImages] Missing local image "${rawSrc}" in ${outputPath}; leaving original <img> untouched.`
            );
            attrs["eleventy:ignore"] = "";
            continue;
          }

          if (SKIP_EXTENSIONS.has(path.extname(resolvedPath).toLowerCase())) {
            attrs["eleventy:ignore"] = "";
            continue;
          }

          let targetSrc = cleanSrc;
          try {
            decodeURIComponent(cleanSrc);
          } catch {
            const encodedSrc = cleanSrc.replaceAll("%", "%25");
            let decodedMatches = false;
            try {
              const decoded = decodeURIComponent(encodedSrc);
              decodedMatches = resolveLocalImagePath(decoded, inputPath) === resolvedPath;
            } catch {
              decodedMatches = false;
            }
            if (decodedMatches) {
              targetSrc = encodedSrc;
            } else {
              console.warn(
                `[responsiveImages] Malformed URI in local image "${rawSrc}" in ${outputPath}; leaving original <img> untouched.`
              );
              attrs["eleventy:ignore"] = "";
              continue;
            }
          }

          if (targetSrc !== attrs.src) attrs.src = targetSrc;
          delete attrs.width;
          delete attrs.height;
          delete attrs.srcset;
          delete attrs.sizes;
          if (!hasOwn(attrs, "alt") || attrs.alt === undefined) attrs.alt = "";

          if (imgIndex === 0) {
            attrs.loading = "eager";
            attrs.fetchpriority = "high";
            attrs.decoding = "async";
          } else {
            attrs.loading = "lazy";
            attrs.decoding = "async";
            delete attrs.fetchpriority;
          }
          imgIndex += 1;
        }

        if (Array.isArray(node.content)) visit(node.content, nextInEntry, nextInPicture);
      }
    }

    visit(tree, false, false);
    return tree;
  };
}

function isPositiveDigits(str) {
  if (str.length === 0) return false;
  let hasNonZero = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch < "0" || ch > "9") return false;
    if (ch !== "0") hasNonZero = true;
  }
  return hasNonZero;
}

function srcsetHasWidthDescriptor(srcset) {
  if (typeof srcset !== "string" || !srcset.trim()) return false;
  for (const candidate of srcset.split(",")) {
    const parts = candidate.trim().split(/\s+/);
    if (parts.length >= 2) {
      const descriptor = parts[parts.length - 1];
      if (descriptor.endsWith("w") && isPositiveDigits(descriptor.slice(0, -1))) {
        return true;
      }
    }
  }
  return false;
}

function hasImagePreloadLink(nodes) {
  if (!Array.isArray(nodes)) return false;
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    if (node.tag === "link" && node.attrs) {
      const relTokens =
        hasOwn(node.attrs, "rel") && typeof node.attrs.rel === "string"
          ? node.attrs.rel.trim().toLowerCase().split(/\s+/)
          : [];
      const asVal =
        hasOwn(node.attrs, "as") && typeof node.attrs.as === "string"
          ? node.attrs.as.trim().toLowerCase()
          : "";
      if (relTokens.includes("preload") && asVal === "image") {
        return true;
      }
    }
    if (Array.isArray(node.content) && hasImagePreloadLink(node.content)) {
      return true;
    }
  }
  return false;
}

function responsiveImagesPostPlugin(context) {
  const outputPath = context?.page?.outputPath || context?.outputPath || "";
  if (!isEligibleOutputPath(outputPath)) {
    return (tree) => tree;
  }

  return (tree) => {
    let seenHeroPicture = false;
    let heroPreloadNode = null;
    const prioritizedUntransformedImgs = [];

    function visit(nodes, inEntryContent, inPicture) {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        const nextInEntry =
          inEntryContent || (node.tag === "div" && hasClass(node, "entry-content"));
        const nextInPicture = inPicture || node.tag === "picture";

        if (nextInEntry && !nextInPicture && node.tag === "img" && node.attrs) {
          const hasFetchPriority =
            hasOwn(node.attrs, "fetchpriority") && node.attrs.fetchpriority !== undefined;
          const isEager =
            hasOwn(node.attrs, "loading") &&
            typeof node.attrs.loading === "string" &&
            node.attrs.loading.trim().toLowerCase() === "eager";
          if (hasFetchPriority || isEager) {
            prioritizedUntransformedImgs.push(node);
          }
        }

        if (nextInEntry && node.tag === "picture" && Array.isArray(node.content)) {
          const imgNode = node.content.find(
            (child) => child && typeof child === "object" && child.tag === "img"
          );
          const imgSrc = typeof imgNode?.attrs?.src === "string" ? imgNode.attrs.src : "";
          const isTransformed =
            imgSrc.startsWith(IMAGE_URL_PATH) || imgSrc.startsWith(SERVE_IMAGE_PREFIX);

          if (isTransformed) {
            const sourceNodes = node.content.filter(
              (child) => child && typeof child === "object" && child.tag === "source"
            );

            const naturalWidth = Number(imgNode.attrs.width);
            if (Number.isFinite(naturalWidth) && naturalWidth > 0 && naturalWidth < 1152) {
              const cappedSizes = computeSizes(naturalWidth);
              for (const source of sourceNodes) {
                if (source.attrs && (source.attrs.sizes || source.attrs.srcset)) {
                  source.attrs.sizes = cappedSizes;
                }
              }
              if (imgNode.attrs.sizes || imgNode.attrs.srcset) {
                imgNode.attrs.sizes = cappedSizes;
              }
            }

            if (!seenHeroPicture) {
              seenHeroPicture = true;
              if (imgNode.attrs.fetchpriority !== "high") {
                for (const untransformedImg of prioritizedUntransformedImgs) {
                  delete untransformedImg.attrs.fetchpriority;
                  untransformedImg.attrs.loading = "lazy";
                }
                imgNode.attrs.loading = "eager";
                imgNode.attrs.fetchpriority = "high";
              }
              const avifSource = sourceNodes.find(
                (source) =>
                  source.attrs?.type === "image/avif" &&
                  typeof source.attrs?.srcset === "string" &&
                  source.attrs.srcset.length > 0
              );
              if (avifSource) {
                const linkAttrs = {
                  rel: "preload",
                  as: "image",
                  type: "image/avif",
                  imagesrcset: avifSource.attrs.srcset,
                };
                if (
                  avifSource.attrs.sizes &&
                  srcsetHasWidthDescriptor(avifSource.attrs.srcset)
                ) {
                  linkAttrs.imagesizes = avifSource.attrs.sizes;
                }
                linkAttrs.fetchpriority = "high";
                heroPreloadNode = { tag: "link", attrs: linkAttrs };
              }
            }
            continue;
          }
        }

        if (Array.isArray(node.content)) visit(node.content, nextInEntry, nextInPicture);
      }
    }

    visit(tree, false, false);

    if (heroPreloadNode) {
      let injected = false;
      tree.match({ tag: "head" }, (headNode) => {
        if (!injected) {
          const existingChildren = Array.isArray(headNode.content)
            ? headNode.content
            : headNode.content !== undefined
              ? [headNode.content]
              : [];
          if (!hasImagePreloadLink(existingChildren)) {
            if (Array.isArray(headNode.content)) {
              headNode.content.push(heroPreloadNode);
            } else if (headNode.content !== undefined) {
              headNode.content = [headNode.content, heroPreloadNode];
            } else {
              headNode.content = [heroPreloadNode];
            }
          }
          injected = true;
        }
        return headNode;
      });
    }

    return tree;
  };
}

module.exports = {
  RESPONSIVE_IMAGE_MIN_YEAR,
  IMAGE_CACHE_DIR,
  IMAGE_URL_PATH,
  DEFAULT_IMAGE_SIZES,
  computeSizes,
  responsiveImagesPrePlugin,
  responsiveImagesPostPlugin,
};
