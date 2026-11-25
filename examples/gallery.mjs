const tablist = document.querySelector('[role="tablist"]');
const tabs = Array.from(document.querySelectorAll('[role="tab"]'), tab => {
  const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
  const frame = panel?.querySelector('iframe');
  // oxlint-disable-next-line @nkzw/no-instanceof -- Narrows the queried element's type for checkJs.
  if (!(tab instanceof HTMLButtonElement) || !panel || !frame) { throw new Error('Missing example tab or panel'); }
  return { tab, panel, frame };
});
if (!tablist || !tabs.length) { throw new Error('Missing example tabs'); }

const narrow = matchMedia('(max-width: 680px)');

for (const [index, { tab }] of tabs.entries()) {
  tab.addEventListener('click', () => select(index, true));
  tab.addEventListener('keydown', event => {
    const forward = narrow.matches ? 'ArrowRight' : 'ArrowDown';
    const backward = narrow.matches ? 'ArrowLeft' : 'ArrowUp';
    let next;
    if (event.key === forward) { next = (index + 1) % tabs.length; }
    else if (event.key === backward) { next = (index + tabs.length - 1) % tabs.length; }
    else if (event.key === 'Home') { next = 0; }
    else if (event.key === 'End') { next = tabs.length - 1; }
    else { return; }
    event.preventDefault();
    select(next, true);
    tabs[next].tab.focus();
  });
}

function updateOrientation() {
  tablist?.setAttribute('aria-orientation', narrow.matches ? 'horizontal' : 'vertical');
}

function openFromHash() {
  const index = tabs.findIndex(({ tab }) => `#${tab.id.slice(4)}` === location.hash);
  select(index < 0 ? 0 : index, false);
}

/** @param {number} index @param {boolean} updateHash */
function select(index, updateHash) {
  for (const [position, { tab, panel, frame }] of tabs.entries()) {
    const selected = position === index;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panel.hidden = !selected;
    if (!selected) { continue; }
    // Load each example once so its board and controls survive tab switches.
    if (frame.dataset.src) {
      frame.src = frame.dataset.src;
      delete frame.dataset.src;
    }
    if (updateHash) { history.replaceState(null, '', `#${tab.id.slice(4)}`); }
  }
}

narrow.addEventListener('change', updateOrientation);
window.addEventListener('hashchange', openFromHash);
updateOrientation();
openFromHash();
