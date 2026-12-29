(function () {
  function getStoredTheme(storage) {
    try {
      return storage ? storage.getItem('theme') : null;
    } catch (e) {
      return null;
    }
  }

  function setStoredTheme(storage, theme) {
    try {
      if (storage) {
        storage.setItem('theme', theme);
      }
    } catch (e) {}
  }

  function getSystemPrefersDark(win) {
    try {
      return Boolean(
        win && win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches
      );
    } catch (e) {
      return false;
    }
  }

  function applyTheme(doc, isDark) {
    if (!doc || !doc.documentElement) return false;
    doc.documentElement.classList.toggle('dark', Boolean(isDark));
    var toggleBtn = doc.getElementById('theme-toggle');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-checked', isDark ? 'true' : 'false');
    }
    return Boolean(isDark);
  }

  function initThemeToggle(doc, win) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    win = win || (typeof window !== 'undefined' ? window : null);
    if (!doc || !doc.documentElement) return null;

    var toggleBtn = doc.getElementById('theme-toggle');
    var storage = win ? win.localStorage : null;
    var savedTheme = getStoredTheme(storage);
    var initialDark =
      savedTheme === 'dark' || (!savedTheme && getSystemPrefersDark(win));

    applyTheme(doc, initialDark);

    if (win && win.matchMedia) {
      var mediaQuery = win.matchMedia('(prefers-color-scheme: dark)');
      var onSystemThemeChange = function (event) {
        if (!getStoredTheme(storage)) {
          applyTheme(doc, event.matches);
        }
      };
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', onSystemThemeChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(onSystemThemeChange);
      }
    }

    if (!toggleBtn) return null;

    toggleBtn.addEventListener('click', function () {
      var isDark = doc.documentElement.classList.toggle('dark');
      setStoredTheme(storage, isDark ? 'dark' : 'light');
      toggleBtn.setAttribute('aria-checked', isDark ? 'true' : 'false');
    });

    return toggleBtn;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        initThemeToggle(document, window);
      });
    } else {
      initThemeToggle(document, window);
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      getStoredTheme: getStoredTheme,
      setStoredTheme: setStoredTheme,
      getSystemPrefersDark: getSystemPrefersDark,
      applyTheme: applyTheme,
      initThemeToggle: initThemeToggle,
    };
  }
})();
