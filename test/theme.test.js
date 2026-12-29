const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const SITE_DIR = path.join(ROOT_DIR, '_site');

function createMockClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => classes.add(n)),
    remove: (...names) => names.forEach((n) => classes.delete(n)),
    contains: (name) => classes.has(name),
    toggle: (name, force) => {
      if (force === true) {
        classes.add(name);
        return true;
      }
      if (force === false) {
        classes.delete(name);
        return false;
      }
      if (classes.has(name)) {
        classes.delete(name);
        return false;
      }
      classes.add(name);
      return true;
    },
  };
}

function createMockEnvironment({ initialTheme = null, prefersDark = false, hasToggle = true } = {}) {
  const store = new Map();
  if (initialTheme !== null) {
    store.set('theme', initialTheme);
  }

  const attributes = new Map([
    ['aria-checked', 'false'],
    ['aria-label', 'Toggle dark mode'],
  ]);
  const listeners = new Map();

  const toggleBtn = hasToggle
    ? {
        id: 'theme-toggle',
        getAttribute: (key) => (attributes.has(key) ? attributes.get(key) : null),
        setAttribute: (key, val) => attributes.set(key, String(val)),
        addEventListener: (event, fn) => {
          if (!listeners.has(event)) listeners.set(event, []);
          listeners.get(event).push(fn);
        },
        click: () => {
          (listeners.get('click') || []).forEach((fn) => fn());
        },
      }
    : null;

  const docListeners = new Map();
  const mockDocument = {
    readyState: 'complete',
    documentElement: {
      classList: createMockClassList(),
    },
    getElementById: (id) => (id === 'theme-toggle' ? toggleBtn : null),
    addEventListener: (event, fn) => {
      if (!docListeners.has(event)) docListeners.set(event, []);
      docListeners.get(event).push(fn);
    },
  };

  let currentPrefersDark = prefersDark;
  const mediaListeners = [];
  const mockWindow = {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, val) => store.set(key, String(val)),
      removeItem: (key) => store.delete(key),
    },
    matchMedia: (query) => {
      assert.equal(query, '(prefers-color-scheme: dark)');
      return {
        get matches() {
          return currentPrefersDark;
        },
        addEventListener: (event, fn) => {
          if (event === 'change') mediaListeners.push(fn);
        },
      };
    },
    triggerSystemThemeChange: (nextDark) => {
      currentPrefersDark = nextDark;
      mediaListeners.forEach((fn) => fn({ matches: nextDark }));
    },
  };

  return { mockDocument, mockWindow, toggleBtn };
}

function extractFoucScript(html) {
  const headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  assert.ok(headMatch, 'Expected <head> element in built HTML');
  const headContent = headMatch[1];

  const scriptMatches = [...headContent.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)];
  const foucScript = scriptMatches.find((m) => m[2].includes("localStorage.getItem('theme')"));
  assert.ok(foucScript, 'Expected inline FOUC prevention script inside <head>');

  return {
    attrs: foucScript[1],
    code: foucScript[2],
    headContent,
    scriptIndex: foucScript.index,
  };
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Dark Theme Integration & Layout Audit', () => {
  const pagesToCheck = [
    'index.html',
    path.join('posts', '1', 'index.html'),
    path.join('about', 'index.html'),
    '404.html',
    path.join('blog', 'categories', 'index.html'),
    path.join('blog', 'archives', 'index.html'),
    path.join('blog', '2025', '03', 'amazon-ecs-tutorial', 'index.html'),
  ];

  it('builds key site pages, Tailwind CSS, and theme-toggle.js into _site', () => {
    for (const relPath of pagesToCheck) {
      assert.equal(fs.existsSync(path.join(SITE_DIR, relPath)), true, `Missing _site/${relPath}`);
    }
    assert.equal(fs.existsSync(path.join(SITE_DIR, 'css', 'tw-007.css')), true);
    assert.equal(fs.existsSync(path.join(SITE_DIR, 'js', 'theme-toggle.js')), true);
  });

  it('places synchronous inline FOUC script before stylesheet in <head> on all pages', () => {
    for (const relPath of pagesToCheck) {
      const html = fs.readFileSync(path.join(SITE_DIR, relPath), 'utf8');
      const { attrs, headContent, scriptIndex } = extractFoucScript(html);

      assert.doesNotMatch(attrs, /\bdefer\b/i, `FOUC script must not be deferred on ${relPath}`);
      assert.doesNotMatch(attrs, /\basync\b/i, `FOUC script must not be async on ${relPath}`);

      const cssLinkIndex = headContent.indexOf('tw-007.css');
      assert.ok(cssLinkIndex > -1, `Expected tw-007.css link in ${relPath}`);
      assert.ok(
        scriptIndex < cssLinkIndex,
        `FOUC script must appear before stylesheet link on ${relPath}`
      );
    }
  });

  it('renders accessible #theme-toggle button and theme-toggle.js script on all pages', () => {
    for (const relPath of pagesToCheck) {
      const html = fs.readFileSync(path.join(SITE_DIR, relPath), 'utf8');
      assert.match(html, /id=["']?theme-toggle["']?/, `Missing #theme-toggle on ${relPath}`);
      assert.match(html, /role=["']?switch["']?/, `Missing role=switch on ${relPath}`);
      assert.match(html, /aria-checked=/, `Missing aria-checked on ${relPath}`);
      assert.match(html, /aria-label=["']Toggle dark mode["']/, `Missing aria-label on ${relPath}`);
      assert.match(html, /\/js\/theme-toggle\.js/, `Missing theme-toggle.js script on ${relPath}`);
    }
  });

  it('compiles CSS custom properties, image filters, and class-based dark variants into tw-007.css', () => {
    const css = fs.readFileSync(path.join(SITE_DIR, 'css', 'tw-007.css'), 'utf8');
    assert.match(css, /--color-bg:\s*#fff/i);
    assert.match(css, /--color-bg:\s*#121212/i);
    assert.match(css, /--color-text:\s*#e2e8f0/i);
    assert.match(css, /--color-accent:\s*#48bb78/i);
    assert.match(css, /--img-filter:\s*brightness\((\.85|0\.85)\)\s*contrast\(1\.1\)/i);
    assert.match(css, /html\.dark/);
    assert.match(css, /filter:\s*var\(--img-filter\)/);
    assert.match(css, /\.dark\\:block/);
    assert.match(css, /\.dark\\:hidden/);
  });

  it('includes CSS variables and prefers-color-scheme fallback in css/index.css', () => {
    const indexCss = fs.readFileSync(path.join(ROOT_DIR, 'css', 'index.css'), 'utf8');
    assert.match(indexCss, /html\.dark/);
    assert.match(indexCss, /@media\s*\(prefers-color-scheme:\s*dark\)/);
    assert.match(indexCss, /--img-filter:\s*brightness\(0\.85\)\s*contrast\(1\.1\)/);
  });

  it('satisfies WCAG AA contrast ratio (>= 4.5:1) for light and dark theme palettes', () => {
    const pairs = [
      // Dark theme text/surfaces
      ['#e2e8f0', '#121212', 'dark body text on bg'],
      ['#f7fafc', '#121212', 'dark primary heading on bg'],
      ['#48bb78', '#121212', 'dark accent link on bg'],
      ['#cbd5e1', '#121212', 'dark secondary text on bg'],
      ['#a3b1c2', '#121212', 'dark muted text on bg'],
      ['#e2e8f0', '#1a2216', 'dark text on lightAvocado dark surface'],
      ['#48bb78', '#1a2216', 'dark accent on lightAvocado dark surface'],
      ['#e2e8f0', '#23301c', 'dark text on avocado footer/subscribe surface'],
      ['#48bb78', '#23301c', 'dark accent on avocado footer/subscribe surface'],
      ['#ffffff', '#517329', 'white text on darkAvocado button/badge'],
      // Light theme text/surfaces
      ['#2d3748', '#ffffff', 'light body text on bg'],
      ['#3f423b', '#ffffff', 'light gray text on bg'],
      ['#517329', '#ffffff', 'light darkAvocado link on bg'],
      ['#6a6c66', '#f3f8ec', 'light secondary text on lightAvocado'],
    ];

    for (const [fg, bg, label] of pairs) {
      const ratio = contrastRatio(fg, bg);
      assert.ok(
        ratio >= 4.5,
        `Contrast ratio for ${label} (${fg} on ${bg}) was ${ratio.toFixed(2)}:1 (< 4.5:1)`
      );
    }
  });
});

describe('FOUC Inline Script & Theme Toggle Behavior', () => {
  const { initThemeToggle } = require('../js/theme-toggle.js');

  function runBuiltFoucScript({ initialTheme = null, prefersDark = false } = {}) {
    const html = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8');
    const { code } = extractFoucScript(html);
    const { mockDocument, mockWindow } = createMockEnvironment({ initialTheme, prefersDark });
    vm.runInNewContext(code, { document: mockDocument, window: mockWindow, localStorage: mockWindow.localStorage });
    return { mockDocument, mockWindow };
  }

  it('applies .dark via built FOUC script when localStorage is empty and system prefers dark', () => {
    const { mockDocument } = runBuiltFoucScript({ initialTheme: null, prefersDark: true });
    assert.equal(mockDocument.documentElement.classList.contains('dark'), true);
  });

  it('does not apply .dark via built FOUC script when localStorage is empty and system prefers light', () => {
    const { mockDocument } = runBuiltFoucScript({ initialTheme: null, prefersDark: false });
    assert.equal(mockDocument.documentElement.classList.contains('dark'), false);
  });

  it('respects saved localStorage theme over system preference in built FOUC script', () => {
    const darkOverride = runBuiltFoucScript({ initialTheme: 'dark', prefersDark: false });
    assert.equal(darkOverride.mockDocument.documentElement.classList.contains('dark'), true);

    const lightOverride = runBuiltFoucScript({ initialTheme: 'light', prefersDark: true });
    assert.equal(lightOverride.mockDocument.documentElement.classList.contains('dark'), false);
  });

  it('toggles .dark class, persists localStorage theme, and updates aria-checked on click', () => {
    const { mockDocument, mockWindow, toggleBtn } = createMockEnvironment({
      initialTheme: null,
      prefersDark: false,
    });

    initThemeToggle(mockDocument, mockWindow);
    assert.equal(mockDocument.documentElement.classList.contains('dark'), false);
    assert.equal(toggleBtn.getAttribute('aria-checked'), 'false');

    toggleBtn.click();
    assert.equal(mockDocument.documentElement.classList.contains('dark'), true);
    assert.equal(mockWindow.localStorage.getItem('theme'), 'dark');
    assert.equal(toggleBtn.getAttribute('aria-checked'), 'true');

    toggleBtn.click();
    assert.equal(mockDocument.documentElement.classList.contains('dark'), false);
    assert.equal(mockWindow.localStorage.getItem('theme'), 'light');
    assert.equal(toggleBtn.getAttribute('aria-checked'), 'false');
  });

  it('persists user choice across simulated page reload', () => {
    const { mockDocument, mockWindow, toggleBtn } = createMockEnvironment({
      initialTheme: null,
      prefersDark: false,
    });

    initThemeToggle(mockDocument, mockWindow);
    toggleBtn.click();
    const persisted = mockWindow.localStorage.getItem('theme');
    assert.equal(persisted, 'dark');

    const reloaded = runBuiltFoucScript({ initialTheme: persisted, prefersDark: false });
    assert.equal(reloaded.mockDocument.documentElement.classList.contains('dark'), true);
  });

  it('updates theme on system preference change only when no manual override is saved', () => {
    const { mockDocument, mockWindow, toggleBtn } = createMockEnvironment({
      initialTheme: null,
      prefersDark: false,
    });

    initThemeToggle(mockDocument, mockWindow);
    assert.equal(mockDocument.documentElement.classList.contains('dark'), false);

    mockWindow.triggerSystemThemeChange(true);
    assert.equal(mockDocument.documentElement.classList.contains('dark'), true);
    assert.equal(toggleBtn.getAttribute('aria-checked'), 'true');

    // Manual override to light should lock out future system theme changes
    toggleBtn.click();
    assert.equal(mockWindow.localStorage.getItem('theme'), 'light');
    assert.equal(mockDocument.documentElement.classList.contains('dark'), false);

    mockWindow.triggerSystemThemeChange(true);
    assert.equal(mockDocument.documentElement.classList.contains('dark'), false);
  });

  it('handles missing #theme-toggle element gracefully without throwing', () => {
    const { mockDocument, mockWindow } = createMockEnvironment({
      initialTheme: null,
      prefersDark: true,
      hasToggle: false,
    });

    const result = initThemeToggle(mockDocument, mockWindow);
    assert.equal(result, null);
    assert.equal(mockDocument.documentElement.classList.contains('dark'), true);
  });
});
