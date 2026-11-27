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
