const { DateTime } = require("luxon");
const fs = require("fs");
const path = require("path");
const pluginSyntaxHighlight = require("@11ty/eleventy-plugin-syntaxhighlight");
const pluginNavigation = require("@11ty/eleventy-navigation");
const markdownIt = require("markdown-it");
const markdownItAnchor = require("markdown-it-anchor");
const blogTools = require("eleventy-plugin-blog-tools");
const workbox = require("workbox-build");
const { execSync } = require("child_process");
const {
  IMAGE_CACHE_DIR,
  IMAGE_URL_PATH,
  DEFAULT_IMAGE_SIZES,
  responsiveImagesPrePlugin,
  responsiveImagesPostPlugin,
} = require("./_11ty/responsiveImages");
const { buildJsonLd } = require("./_11ty/jsonLd");

module.exports = async function (eleventyConfig) {
  const { default: pluginRss } = await import("@11ty/eleventy-plugin-rss");
  const { eleventyImageTransformPlugin } = await import("@11ty/eleventy-img");
  const htmlmin = await import("html-minifier");
  eleventyConfig.addPlugin(pluginRss);
  eleventyConfig.addPlugin(pluginNavigation);
  eleventyConfig.addPlugin(blogTools);

  eleventyConfig.addPlugin(pluginSyntaxHighlight);

  eleventyConfig.setDataDeepMerge(true);

  eleventyConfig.addLayoutAlias("post", "layouts/post.njk");

  eleventyConfig.addFilter("readableDate", (dateObj) => {
    return DateTime.fromJSDate(dateObj, { zone: "utc" }).toFormat("dd-LLL-yyyy");
  });

  // https://html.spec.whatwg.org/multipage/common-microsyntaxes.html#valid-date-string
  eleventyConfig.addFilter("htmlDateString", (dateObj) => {
    return DateTime.fromJSDate(dateObj, { zone: "utc" }).toFormat("yyyy-LL-dd");
  });

  eleventyConfig.addFilter("displayDateOnly", (dateObj) => {
    return DateTime.fromJSDate(dateObj, { zone: "utc" }).toFormat("dd-LLL-yyyy");
  });

  eleventyConfig.addFilter("displayDate", (dateObj) => {
    return DateTime.fromJSDate(dateObj, { zone: "utc" }).toFormat("dd-LLL-yyyy HH:MM:s");
  });

  eleventyConfig.addFilter("getSitemapDate", (dateObj) => {
    const dateInUTC = DateTime.fromJSDate(dateObj, { zone: "utc" });
    return dateInUTC.toISODate();
  });

  eleventyConfig.addFilter("yearMonth", (dateObj) => {
    return DateTime.fromJSDate(dateObj, { zone: "utc" }).toFormat("yyyy/LL");
  });

  function getYear(dateObj) {
    return DateTime.fromJSDate(dateObj, { zone: "utc" }).toFormat("yyyy");
  }

  eleventyConfig.addFilter("getYear", getYear);

  eleventyConfig.addFilter("getPriority", (dateObj) => {
    const year = DateTime.fromJSDate(dateObj, { zone: "utc" }).toFormat("yyyy");
    const currentYear = new Date().getFullYear();

    return year === String(currentYear) ? 0.8 : 0.7;
  });

  // Get the first `n` elements of a collection.
  eleventyConfig.addFilter("head", (array, n) => {
    if (n < 0) {
      return array.slice(n);
    }

    return array.slice(0, n);
  });

  eleventyConfig.addFilter("stripTags", (content) => {
    return content
      .replace(/<code>([^```]*)<\/code>/gim, " some code ")
      .replace(/(<([^>]+)>)/gi, "")
      .replace(/\n/g, "");
  });

  eleventyConfig.addFilter('relatedPosts', (arr, url) => {
    if (!arr) return [];

    // Find the current post
    const currentPost = arr.find((post) => post.url === url);
    if (!currentPost) return [];

    // Get current post's tags (excluding 'posts' tag)
    const currentTags = (currentPost.data.tags || []).filter((tag) => tag !== 'posts');
    if (currentTags.length === 0) return [];

    // Find posts with matching tags
    const relatedPosts = arr
      .filter((post) => {
        // Exclude the current post
        if (post.url === url) return false;

        // Get post tags (excluding 'posts' tag)
        const postTags = (post.data.tags || []).filter((tag) => tag !== 'posts');

        // Check if there's at least one matching tag
        return postTags.some((tag) => currentTags.includes(tag));
      })
      .map((post) => {
        // Calculate relevance score (number of shared tags)
        const postTags = (post.data.tags || []).filter((tag) => tag !== 'posts');
        const sharedTags = postTags.filter((tag) => currentTags.includes(tag));
        return {
          post,
          relevance: sharedTags.length,
        };
      })
      .sort((a, b) => {
        // Sort by relevance (most shared tags first), then by date (newest first)
        if (b.relevance !== a.relevance) {
          return b.relevance - a.relevance;
        }
        return b.date - a.date;
      })
      .map((item) => item.post)
      .slice(0, 4); // Return top 2 related posts

    return relatedPosts;
  });

  eleventyConfig.addCollection("tagList", require("./_11ty/getTagList"));

  eleventyConfig.addCollection("posts", function (collection) {
    const coll = collection.getFilteredByTag("posts");

    for (let i = 0; i < coll.length; i++) {
      const prevPost = coll[i - 1];
      const nextPost = coll[i + 1];

      coll[i].data["prevPost"] = prevPost;
      coll[i].data["nextPost"] = nextPost;
      coll[i].year = getYear(coll[i].date);
    }

    return coll;
  });

  eleventyConfig.addCollection("latestPosts", function (collection) {
    return collection.getFilteredByTag("posts").sort(function (a, b) {
      a.year = getYear(a.date);
      return b.date - a.date;
    });
  });

  // Popular Picks Collection - Multiple approaches available
  eleventyConfig.addCollection("popularPicks", function (collection) {
    const allPosts = collection.getFilteredByTag("posts");

    // Approach 1: Manual curation via data file
    // You can create _data/popularPicks.json with an array of post URLs
    // Then filter posts that match those URLs

    // Approach 2: Based on specific tags (e.g., featured, popular, must-read)
    const tagBased = allPosts.filter((post) => {
      const tags = post.data.tags || [];
      return tags.some((tag) =>
        ["featured", "popular", "must-read", "picks"].includes(tag.toLowerCase())
      );
    });

    // Approach 3: Recent popular posts (last 6 months, sorted by date)
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const recentPopular = allPosts
      .filter((post) => post.date >= sixMonthsAgo)
      .sort((a, b) => b.date - a.date)
      .slice(0, 10); // Top 10 recent posts

    // Approach 4: Most recent posts with specific popular tags
    const popularTags = ["node.js", "javascript", "docker", "talks", "google cloud run"];
    const tagPopular = allPosts
      .filter((post) => {
        const tags = post.data.tags || [];
        return tags.some((tag) => popularTags.includes(tag.toLowerCase()));
      })
      .sort((a, b) => b.date - a.date)
      .slice(0, 10);

    // Combine approaches (you can customize this logic)
    // For now, using tag-based + recent popular, removing duplicates
    const combined = [...tagBased, ...recentPopular, ...tagPopular];
    const uniquePosts = combined.filter(
      (post, index, self) => index === self.findIndex((p) => p.url === post.url)
    );

    // Sort by date (most recent first) and limit to 10
    return uniquePosts.sort((a, b) => b.date - a.date).slice(0, 10);
  });

  eleventyConfig.addFilter("jsonLd", buildJsonLd);

  eleventyConfig.addFilter("normalizeWhitespace", (value) => {
    return String(value || "")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  });

  eleventyConfig.addShortcode("excerptMore", require("./_custom/excerptMore"));

  eleventyConfig.htmlTransformer.addPosthtmlPlugin(
    "html",
    responsiveImagesPrePlugin,
    {
      priority: 0,
      name: "responsive-images-pre",
    }
  );

  eleventyConfig.addPlugin(eleventyImageTransformPlugin, {
    extensions: "html",
    formats: ["avif", "webp", "auto"],
    widths: [400, 768, "auto"],
    urlPath: IMAGE_URL_PATH,
    outputDir: IMAGE_CACHE_DIR,
    failOnError: false,
    transformOnRequest: process.env.ELEVENTY_RUN_MODE === "serve",
    sharpAvifOptions: { quality: 50, effort: 4 },
    sharpWebpOptions: { quality: 80 },
    sharpJpegOptions: { quality: 82, mozjpeg: true },
    htmlOptions: {
      imgAttributes: {
        loading: "lazy",
        decoding: "async",
        sizes: DEFAULT_IMAGE_SIZES,
      },
      pictureAttributes: {},
      fallback: "largest",
    },
  });

  eleventyConfig.htmlTransformer.addPosthtmlPlugin(
    "html",
    responsiveImagesPostPlugin,
    {
      priority: -2,
      name: "responsive-images-post",
    }
  );

  eleventyConfig.addTransform("htmlmin", async function (content, outputPath) {
    if (outputPath && outputPath.endsWith(".html")) {
      try {
        let minified = await htmlmin.minify(content, {
          useShortDoctype: true,
          removeComments: true,
          collapseWhitespace: true,
        });
        return minified;
      } catch (e) {
        console.log(`Error minifying: ${outputPath}  -- message: `, e.message);
        return content;
      }
    }

    return content;
  });

  /* Markdown Overrides */
  let markdownLibrary = markdownIt({
    html: true,
    breaks: true,
    linkify: true,
  }).use(markdownItAnchor, {
    permalink: markdownItAnchor.permalink.ariaHidden({
      placement: "after",
      class: "direct-link",
      symbol: "#",
    }),
  });
  const defaultTableOpen =
    markdownLibrary.renderer.rules.table_open ||
    ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));
  const defaultTableClose =
    markdownLibrary.renderer.rules.table_close ||
    ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));
  markdownLibrary.renderer.rules.table_open = (tokens, idx, options, env, self) =>
    `<div class="table-wrapper" tabindex="0" role="region" aria-label="Scrollable table">${defaultTableOpen(tokens, idx, options, env, self)}`;
  markdownLibrary.renderer.rules.table_close = (tokens, idx, options, env, self) =>
    `${defaultTableClose(tokens, idx, options, env, self)}</div>`;
  eleventyConfig.setLibrary("md", markdownLibrary);

  // Browsersync Overrides
  eleventyConfig.setBrowserSyncConfig({
    callbacks: {
      ready: function (err, browserSync) {
        const content_404 = fs.readFileSync("_site/404.html");

        browserSync.addMiddleware("*", (req, res) => {
          // Provides the 404 content without redirect.
          res.write(content_404);
          res.end();
        });
      },
    },
    ui: false,
    ghostMode: false,
  });

  //PWA

  eleventyConfig.on("eleventy.after", async () => {
    const cacheDir = path.resolve(IMAGE_CACHE_DIR);
    const optimizedOutDir = path.resolve("_site/images/optimized");
    if (fs.existsSync(cacheDir)) {
      fs.mkdirSync(optimizedOutDir, { recursive: true });
      fs.cpSync(cacheDir, optimizedOutDir, { recursive: true });
    }

    console.log("Building tailwind");
    console.log(execSync("npm run build:tailwind").toString());

    // see https://developer.chrome.com/docs/workbox/reference/workbox-build/#type-GenerateSWOptions
    const options = {
      cacheId: "sw",
      skipWaiting: true,
      clientsClaim: true,
      offlineGoogleAnalytics: true,
      ignoreURLParametersMatching: [/\/api\//, /^utm_/, /^fbclid$/],
      swDest: `_site/sw.js`, // TODO change public to match your dir.output
      globDirectory: "_site", // TODO change public to match your dir.output
      globPatterns: [
        "**/*.{html,css,js,mjs,map,jpg,png,gif,webp,ico,svg,woff2,woff,eot,ttf,otf,ttc,json}",
      ],
      globIgnores: ["images/optimized/**"],
      runtimeCaching: [
        {
          urlPattern: /^.*\.(html|jpg|jpeg|png|gif|webp|avif|ico|svg|woff2|woff|eot|ttf|otf|ttc|json|css)$/,
          handler: `StaleWhileRevalidate`,
        },
        {
          urlPattern: /^https?:\/\/fonts\.googleapis\.com\/css/,
          handler: `StaleWhileRevalidate`,
        },
      ],
    };

    const genSW = await workbox.generateSW(options);
    const size = (genSW.size / 1048576).toFixed(2);
    console.log(`${genSW.count} files will be precached, totaling ${size} MB.`);
  });

  eleventyConfig.addPassthroughCopy("images");
  eleventyConfig.addPassthroughCopy("fonts");
  eleventyConfig.addPassthroughCopy("css");
  eleventyConfig.addPassthroughCopy("js");
  eleventyConfig.addPassthroughCopy({ root: "/" });
  eleventyConfig.addPassthroughCopy("admin-blog");

  return {
    templateFormats: ["md", "njk", "html", "liquid"],

    // If your site lives in a different subdirectory, change this.
    // Leading or trailing slashes are all normalized away, so don’t worry about those.

    // If you don’t have a subdirectory, use "" or "/" (they do the same thing)
    // This is only used for link URLs (it does not affect your file structure)
    // Best paired with the `url` filter: https://www.11ty.io/docs/filters/url/

    // You can also pass this in on the command line using `--pathprefix`
    // pathPrefix: "/",

    markdownTemplateEngine: "liquid",
    htmlTemplateEngine: "njk",
    dataTemplateEngine: "njk",

    // These are all optional, defaults are shown:
    dir: {
      input: ".",
      includes: "_includes",
      data: "_data",
      output: "_site",
    },
  };
};
