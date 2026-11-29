// Sets the page's theme before the first paint, so it never flashes the wrong one. The docs
// (VitePress) keep the visitor's choice under the same key, so every page of the site shares it:
// 'light', 'dark', or 'auto' (or nothing) to follow the system setting.
(() => {
  let dark = false;
  try {
    const saved = localStorage.getItem('vitepress-theme-appearance');
    dark = saved === 'dark' || ((!saved || saved === 'auto') && matchMedia('(prefers-color-scheme: dark)').matches);
  } catch {
    // Storage is blocked (some private modes): fall back to light.
  }
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
