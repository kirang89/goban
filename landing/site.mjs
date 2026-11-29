// What the landing page and the demo share: the theme pill in the header.

const root = document.documentElement;

/** The theme in use: 'light' or 'dark'. */
export const theme = () => root.dataset.theme === 'dark' ? 'dark' : 'light';

/**
 * Wires the header's theme pill. It saves the choice where the docs look for it, and calls
 * onChange with the new theme after each switch.
 * @param {(theme: 'light' | 'dark') => void} [onChange]
 */
export function themeToggle(onChange) {
  const button = document.querySelector('[data-theme-toggle]');
  const label = () => {
    const dark = theme() === 'dark';
    button.setAttribute('aria-pressed', String(dark));
    button.querySelector('span').textContent = dark ? 'Dark' : 'Light';
  };
  label();
  button.addEventListener('click', () => {
    root.dataset.theme = theme() === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('vitepress-theme-appearance', theme());
    } catch {
      // Storage is blocked (some private modes): the choice lasts until the page closes.
    }
    label();
    onChange?.(theme());
  });
}

/**
 * Resolves once the page has finished fading to the new theme's colours. A transparent board reads
 * the page's colour to pick its coordinates' colour, so ask it again only after this.
 */
export function themeSettled() {
  const body = document.body;
  const fading = getComputedStyle(body).transitionDuration.split(',').some(d => Number.parseFloat(d) > 0);
  if (!fading) { return Promise.resolve(); }
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); body.removeEventListener('transitionend', onEnd); resolve(); };
    const onEnd = event => { if (event.target === body && event.propertyName === 'background-color') { done(); } };
    // In case the fade never runs (the colour didn't change, or the tab is in the background).
    const timer = setTimeout(done, 1000);
    body.addEventListener('transitionend', onEnd);
  });
}
