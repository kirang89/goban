/** @type {WeakMap<Document, CanvasRenderingContext2D>} */
const samples = new WeakMap();

/** @param {Document} doc */
function sampleFor(doc) {
  let sample = samples.get(doc);
  if (!sample) {
    const canvas = doc.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) { throw new Error('Canvas 2D is required.'); }
    ctx.globalCompositeOperation = 'destination-over';
    samples.set(doc, sample = ctx);
  }
  return sample;
}

/** An sRGB channel (0 to 255) as linear light, for relative luminance. @param {number} value */
function linear(value) {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/**
 * Whether the solid CSS colours behind an element add up to a dark page.
 * Images and gradients are not considered.
 * @param {Element} target
 */
export function pageIsDark(target) {
  const window = target.ownerDocument.defaultView;
  if (!window) { return false; }
  const sample = sampleFor(target.ownerDocument);
  sample.clearRect(0, 0, 1, 1);
  for (let element = /** @type {Element|null} */ (target); element;) {
    sample.fillStyle = window.getComputedStyle(element).backgroundColor;
    sample.fillRect(0, 0, 1, 1);
    const parent = element.parentElement;
    if (parent) {
      element = parent;
    } else {
      const root = element.getRootNode();
      // oxlint-disable-next-line @nkzw/no-instanceof -- Only a shadow root has a host to step out to.
      element = root instanceof ShadowRoot ? root.host : null;
    }
  }
  const scheme = window.getComputedStyle(target.ownerDocument.documentElement).colorScheme.split(' ');
  const dark = scheme.includes('dark') &&
    (!scheme.includes('light') || window.matchMedia('(prefers-color-scheme: dark)').matches);
  sample.fillStyle = dark ? '#121212' : '#fff';
  sample.fillRect(0, 0, 1, 1);

  const [r, g, b] = sample.getImageData(0, 0, 1, 1).data;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) < 0.179;
}
