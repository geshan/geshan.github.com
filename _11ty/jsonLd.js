const { DateTime } = require("luxon");

function decodeHtmlEntities(str) {
  if (!str || typeof str !== "string") return "";
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (full, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&#(\d+);/g, (full, dec) => {
      const cp = parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&rsquo;/g, "\u2019")
    .replace(/&lsquo;/g, "\u2018")
    .replace(/&rdquo;/g, "\u201d")
    .replace(/&ldquo;/g, "\u201c")
    .replace(/&mdash;/g, "\u2014")
    .replace(/&ndash;/g, "\u2013")
    .replace(/&hellip;/g, "\u2026")
    .replace(/&amp;/g, "&");
}

function cleanText(value) {
  if (value === null || value === undefined) return "";
  return decodeHtmlEntities(String(value))
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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

function stripHtmlForWordCount(html) {
  if (!html || typeof html !== "string") return "";
  const lower = html.toLowerCase();
  let out = "";
  let i = 0;

  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      out += html.slice(i);
      break;
    }
    if (lt > i) {
      out += html.slice(i, lt);
    }

    if (lower.startsWith("<!--", lt)) {
      const commentEnd = lower.indexOf("-->", lt + 4);
      out += " ";
      i = commentEnd === -1 ? html.length : commentEnd + 3;
      continue;
    }

    const tagEnd = findTagEnd(html, lt + 1);
    if (tagEnd === -1) {
      out += html.slice(lt);
      break;
    }

    const nameStart = lt + 1;
    let nameEnd = nameStart;
    while (nameEnd < tagEnd && /[a-z0-9-]/i.test(lower[nameEnd])) {
      nameEnd++;
    }
    const tagName = lower.slice(nameStart, nameEnd);
    out += " ";

    if (
      (tagName === "script" || tagName === "style") &&
      (nameEnd === tagEnd || /[\s/>]/.test(lower[nameEnd]))
    ) {
      i = findClosingTagEnd(lower, tagName, tagEnd + 1);
    } else {
      i = tagEnd + 1;
    }
  }

  return decodeHtmlEntities(out).replace(/\s+/g, " ").trim();
}

function toIsoDateString(value) {
  if (!value) return undefined;

  if (value instanceof Date) {
    const dt = DateTime.fromJSDate(value, { zone: "utc" });
    return dt.isValid ? dt.toISO() : undefined;
  }

  const raw = String(value).trim();
  if (!raw) return undefined;

  let dt = DateTime.fromISO(raw, { zone: "utc" });
  if (dt.isValid) return dt.toISO();

  // Handle space-separated dates such as "2020-04-23 11:00:22 +11:00" or "+1100"
  const spaceMatch =
    /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})(?:\s*([+-]\d{2}:?\d{2}|Z))?$/i.exec(
      raw
    );
  if (spaceMatch) {
    let tz = spaceMatch[3] || "Z";
    if (/^[+-]\d{4}$/.test(tz)) {
      tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
    }
    dt = DateTime.fromISO(`${spaceMatch[1]}T${spaceMatch[2]}${tz}`, {
      zone: "utc",
    });
    if (dt.isValid) return dt.toISO();
  }

  dt = DateTime.fromSQL(raw, { zone: "utc" });
  if (dt.isValid) return dt.toISO();

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    dt = DateTime.fromJSDate(parsed, { zone: "utc" });
    if (dt.isValid) return dt.toISO();
  }

  return undefined;
}

function toAbsoluteUrl(pathOrUrl, baseUrl) {
  if (!pathOrUrl) return baseUrl;
  try {
    return new URL(pathOrUrl, baseUrl).href;
  } catch {
    return baseUrl;
  }
}

function serializeJsonLd(graph) {
  return JSON.stringify(graph)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function buildBreadcrumbList(absoluteUrl, items) {
  return {
    "@type": "BreadcrumbList",
    "@id": `${absoluteUrl}#breadcrumb`,
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: cleanText(item.name),
      item: item.url,
    })),
  };
}

function buildJsonLd(context = {}) {
  const {
    page,
    metadata = {},
    title,
    pagetitle,
    description,
    renderData,
    date,
    lastModified,
    cover,
    tags,
    keywords,
    templateClass,
    content,
    helpers,
  } = context;

  const pageUrl = (page && page.url) || "/";

  // Omit JSON-LD on 404 error pages
  if (pageUrl === "/404.html" || pageUrl === "/404/" || pageUrl.endsWith("/404.html")) {
    return "";
  }

  const rawSiteUrl = metadata.url || "https://geshan.com.np/";
  const siteUrl = rawSiteUrl.endsWith("/") ? rawSiteUrl : `${rawSiteUrl}/`;
  const absoluteUrl = toAbsoluteUrl(pageUrl, siteUrl);
  const language = metadata.language || "en";
  const author = metadata.author || {};

  const websiteId = `${siteUrl}#website`;
  const personId = `${siteUrl}#person`;

  const websiteNode = {
    "@type": "WebSite",
    "@id": websiteId,
    url: siteUrl,
    name: cleanText(metadata.title || "Geshan's Blog"),
    description: cleanText(metadata.description || ""),
    inLanguage: language,
    publisher: { "@id": personId },
  };

  const personNode = {
    "@type": "Person",
    "@id": personId,
    name: cleanText(author.name || "Geshan Manandhar"),
    url: toAbsoluteUrl(author.url || "/about/", siteUrl),
    image: {
      "@type": "ImageObject",
      url: toAbsoluteUrl(author.image || "/images/geshan.jpg", siteUrl),
    },
  };
  if (author.jobTitle) {
    personNode.jobTitle = cleanText(author.jobTitle);
  }
  if (author.worksFor && author.worksFor.name) {
    personNode.worksFor = {
      "@type": "Organization",
      name: cleanText(author.worksFor.name),
      ...(author.worksFor.url ? { url: author.worksFor.url } : {}),
    };
  }
  if (Array.isArray(author.sameAs) && author.sameAs.length > 0) {
    personNode.sameAs = author.sameAs;
  }

  const graph = [websiteNode, personNode];

  const resolvedTitle = cleanText(
    title || pagetitle || (renderData && renderData.title) || metadata.title
  );

  const rawDescription =
    (renderData && renderData.description) ||
    description ||
    (helpers && typeof helpers.getMetaDescription === "function" && content
      ? helpers.getMetaDescription(content)
      : "") ||
    metadata.description ||
    "";
  const resolvedDescription = cleanText(rawDescription);

  const isAboutPage =
    pageUrl === "/about/" || templateClass === "tmpl-page";
  const isHomePage = pageUrl === "/";
  const isPostPage = !isAboutPage && templateClass === "tmpl-post";
  const isCollectionPage =
    pageUrl.startsWith("/posts/") ||
    pageUrl === "/blog/archives/" ||
    pageUrl.startsWith("/blog/categories/");

  if (isHomePage) {
    graph.push({
      "@type": "WebPage",
      "@id": `${siteUrl}#webpage`,
      url: siteUrl,
      name: resolvedTitle,
      description: cleanText(metadata.description || resolvedDescription),
      inLanguage: language,
      isPartOf: { "@id": websiteId },
      about: { "@id": personId },
    });
  } else if (isAboutPage) {
    const modifiedIso = toIsoDateString(lastModified) || toIsoDateString(date);
    const profileNode = {
      "@type": "ProfilePage",
      "@id": `${absoluteUrl}#profilepage`,
      url: absoluteUrl,
      name: resolvedTitle || "About Me",
      description: resolvedDescription,
      inLanguage: language,
      isPartOf: { "@id": websiteId },
      mainEntity: { "@id": personId },
    };
    if (modifiedIso) {
      profileNode.dateModified = modifiedIso;
    }
    graph.push(profileNode);
    graph.push(
      buildBreadcrumbList(absoluteUrl, [
        { name: "Home", url: siteUrl },
        { name: resolvedTitle || "About Me", url: absoluteUrl },
      ])
    );
  } else if (isPostPage) {
    const filteredTags = (Array.isArray(tags) ? tags : [])
      .map((t) => cleanText(t))
      .filter((t) => t && t !== "posts");

    const rawKeywords = (renderData && renderData.keywords) || keywords;
    let keywordList = [];
    if (typeof rawKeywords === "string" && rawKeywords.trim()) {
      keywordList = rawKeywords
        .split(",")
        .map((k) => cleanText(k))
        .filter(Boolean);
    } else if (Array.isArray(rawKeywords)) {
      keywordList = rawKeywords.map((k) => cleanText(k)).filter(Boolean);
    }
    if (keywordList.length === 0 && filteredTags.length > 0) {
      keywordList = filteredTags;
    }

    const plainText = stripHtmlForWordCount(content || "");
    const wordCount = Math.max(
      1,
      plainText ? plainText.split(/\s+/).filter(Boolean).length : 0
    );
    const readingMinutes = Math.max(1, Math.round(wordCount / 200));

    const datePublished = toIsoDateString(date);
    const dateModified = toIsoDateString(lastModified) || datePublished;
    const coverImage = toAbsoluteUrl(
      cover || metadata.defaultCoverImage || "/images/generic/blog.jpg",
      siteUrl
    );

    const blogPostingNode = {
      "@type": "BlogPosting",
      "@id": `${absoluteUrl}#article`,
      headline: resolvedTitle,
      description: resolvedDescription,
      url: absoluteUrl,
      mainEntityOfPage: {
        "@type": "WebPage",
        "@id": absoluteUrl,
      },
      image: coverImage,
      author: { "@id": personId },
      publisher: { "@id": personId },
      wordCount,
      timeRequired: `PT${readingMinutes}M`,
      inLanguage: language,
      isPartOf: { "@id": websiteId },
    };

    if (datePublished) {
      blogPostingNode.datePublished = datePublished;
    }
    if (dateModified) {
      blogPostingNode.dateModified = dateModified;
    }
    if (filteredTags.length > 0) {
      blogPostingNode.articleSection = filteredTags[0];
    }
    if (keywordList.length > 0) {
      blogPostingNode.keywords = keywordList;
    }

    graph.push(blogPostingNode);
    graph.push(
      buildBreadcrumbList(absoluteUrl, [
        { name: "Home", url: siteUrl },
        { name: "Posts", url: toAbsoluteUrl("/posts/1/", siteUrl) },
        { name: resolvedTitle, url: absoluteUrl },
      ])
    );
  } else if (isCollectionPage) {
    graph.push({
      "@type": "CollectionPage",
      "@id": `${absoluteUrl}#collectionpage`,
      url: absoluteUrl,
      name: resolvedTitle,
      description: resolvedDescription,
      inLanguage: language,
      isPartOf: { "@id": websiteId },
    });

    const breadcrumbs = [{ name: "Home", url: siteUrl }];
    if (pageUrl === "/blog/categories/") {
      breadcrumbs.push({ name: "Categories", url: absoluteUrl });
    } else if (pageUrl.startsWith("/blog/categories/")) {
      breadcrumbs.push({
        name: "Categories",
        url: toAbsoluteUrl("/blog/categories/", siteUrl),
      });
      breadcrumbs.push({ name: resolvedTitle, url: absoluteUrl });
    } else if (pageUrl === "/blog/archives/") {
      breadcrumbs.push({
        name: resolvedTitle || "Blog Archives",
        url: absoluteUrl,
      });
    } else {
      breadcrumbs.push({
        name: resolvedTitle || "Posts",
        url: absoluteUrl,
      });
    }
    graph.push(buildBreadcrumbList(absoluteUrl, breadcrumbs));
  } else {
    graph.push({
      "@type": "WebPage",
      "@id": `${absoluteUrl}#webpage`,
      url: absoluteUrl,
      name: resolvedTitle,
      description: resolvedDescription,
      inLanguage: language,
      isPartOf: { "@id": websiteId },
    });
  }

  return serializeJsonLd({
    "@context": "https://schema.org",
    "@graph": graph,
  });
}

module.exports = {
  buildJsonLd,
  toIsoDateString,
  serializeJsonLd,
  cleanText,
};
