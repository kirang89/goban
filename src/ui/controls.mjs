// Small builders for the board's built-in controls, in Basecoat's markup (basecoatui.com): .btn
// with data-variant and data-size, a toggle group of radio buttons, .select, .input and a switch.
// They are native buttons, radios, checkboxes and selects underneath, so keyboard and screen
// reader behaviour come from the browser. The styles live in styles.mjs, scoped to .goban.

let groups = 0;
const svg = 'http://www.w3.org/2000/svg';

/**
 * A 16px line icon on Basecoat's 24-unit grid, drawn in the text colour and hidden from screen readers.
 * @param {Document} doc @param {[tag: string, attributes: Record<string, string|number>][]} shapes
 */
export function icon(doc, shapes) {
  const element = doc.createElementNS(svg, 'svg');
  for (const [name, value] of Object.entries({
    viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) element.setAttribute(name, String(value));
  for (const [tag, attributes] of shapes) {
    const shape = doc.createElementNS(svg, tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, String(value));
    element.append(shape);
  }
  return element;
}

/**
 * @param {Document} doc @param {string|Node} text
 * @param {{ variant?: 'primary'|'outline'|'ghost', icon?: boolean, label?: string, onClick?: () => void }} [options]
 */
export function button(doc, text, { variant = 'outline', icon = false, label, onClick } = {}) {
  const element = doc.createElement('button');
  element.type = 'button';
  element.className = 'btn';
  // Basecoat's primary button is the one without a variant.
  if (variant !== 'primary') element.dataset.variant = variant;
  if (icon) element.dataset.size = 'icon';
  element.append(text);
  if (label) element.setAttribute('aria-label', label);
  if (onClick) element.addEventListener('click', onClick);
  return element;
}

/** @param {Document} doc @param {string} text */
export function fieldLabel(doc, text) {
  const element = doc.createElement('span');
  element.className = 'label';
  element.textContent = text;
  return element;
}

/**
 * A labelled toggle group: radio buttons drawn as one row of joined buttons.
 * @param {Document} doc @param {string} label
 * @param {[value: string, text: string|Node, name?: string][]} options `name` is the accessible name when `text` is a symbol or icon
 * @param {string} value @param {(value: string) => void} onChange
 */
export function segmented(doc, label, options, value, onChange) {
  const name = `goban-segmented-${++groups}`;
  const field = doc.createElement('div');
  field.className = 'goban-field';
  const caption = fieldLabel(doc, label);
  caption.id = `${name}-label`;
  const group = doc.createElement('div');
  group.className = 'button-group goban-toggle-group';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', caption.id);
  for (const [optionValue, text, accessibleName] of options) {
    const option = doc.createElement('label');
    option.className = 'btn';
    option.dataset.variant = 'outline';
    const input = doc.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = optionValue;
    input.checked = optionValue === value;
    if (accessibleName) {
      input.setAttribute('aria-label', accessibleName);
      option.title = accessibleName;
    }
    input.addEventListener('change', () => { if (input.checked) onChange(optionValue); });
    option.append(input, text);
    group.append(option);
  }
  field.append(caption, group);
  const inputs = () => /** @type {NodeListOf<HTMLInputElement>} */ (group.querySelectorAll('input'));
  return {
    field,
    get value() { return [...inputs()].find(input => input.checked)?.value ?? value; },
    set value(next) { for (const input of inputs()) input.checked = input.value === next; },
    /** @param {boolean} off */
    set disabled(off) { for (const input of inputs()) input.disabled = off; },
  };
}

/** A checkbox with role="switch", its label before it. @param {Document} doc @param {string} label @param {boolean} checked @param {(checked: boolean) => void} onChange */
export function toggle(doc, label, checked, onChange) {
  const element = doc.createElement('label');
  element.className = 'label goban-switch';
  const input = doc.createElement('input');
  input.type = 'checkbox';
  input.className = 'input';
  input.setAttribute('role', 'switch');
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  element.append(label, input);
  return { element, input };
}

/**
 * @param {Document} doc @param {string} label @param {[value: string, text: string][]} options
 * @param {string} value @param {(value: string) => void} onChange
 */
export function select(doc, label, options, value, onChange) {
  const element = doc.createElement('select');
  element.className = 'select';
  element.setAttribute('aria-label', label);
  for (const [optionValue, text] of options) element.add(new Option(text, optionValue, false, optionValue === value));
  element.addEventListener('change', () => onChange(element.value));
  return element;
}
