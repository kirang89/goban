/**
 * Calls `onChange` when the element's CSS size or the display's pixel density changes.
 * @param {HTMLElement} element
 * @param {() => void} onChange
 * @returns {() => void} Stops watching.
 */
export function watchSize(element, onChange) {
  const stop = new AbortController();
  const observer = new ResizeObserver(() => onChange());
  observer.observe(element);
  // The observer sees CSS size changes only. Moving the window to a display with another
  // pixel density changes devicePixelRatio without a resize, so watch the resolution too.
  const win = element.ownerDocument.defaultView;
  const watchDensity = () => {
    if (!win?.matchMedia || stop.signal.aborted) { return; }
    win.matchMedia(`(resolution: ${win.devicePixelRatio}dppx)`).addEventListener('change', () => {
      onChange();
      watchDensity();
    }, { once: true, signal: stop.signal });
  };
  watchDensity();
  return () => {
    stop.abort();
    observer.disconnect();
  };
}
