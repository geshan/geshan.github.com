# Geshan's Blog on Eleventy

Moved from Octopress to Eleventy. Hosted on Cloudflare pages.

## Docker

To run locally just run `docker-compose up` then visit `http://localhost:8080`

## Run

To run without docker, make sure you have node installed, then run `npx eleventy --serve` and hit `https://localhost:8080`

## Local refresh command

Run this:

```
rm -rf _site && ELEVENTY_ENV=production npx eleventy --serve
```

## Test

Run the production build and theme verification tests:

```
npm test
```

## Dark Theme

The site supports light and dark themes via:
- System preference detection (`prefers-color-scheme: dark`) when no preference is stored
- Manual header toggle (`_includes/components/theme-toggle.njk` + `js/theme-toggle.js`) persisted in `localStorage` under the `theme` key
- Synchronous inline `<head>` script in `_includes/layouts/base.njk` to prevent Flash of Unstyled Content (FOUC)
- CSS custom properties and Tailwind v4 `.dark` class styling in `style/tailwind.css`

## Do not clone this as a boilerplate

Please do not clone this repo as a boilerplate or starter for your own blog. This is not a stock theme or a boilerplate Eleventy blog. I have made this open source just to keep things open not to be copied and used as a base theme, so please DO NOT do it, thanks!
