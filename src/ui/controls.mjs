// Small builders for the board's built-in controls. They are native buttons, radios, checkboxes
// and selects underneath, so keyboard and screen reader behaviour come from the browser.

let groups = 0;

/**
 * @param {Document} doc @param {string} text
 * @param {{ variant?: 'primary'|'icon', label?: string, onClick?: () => void }} [options]
 */
export function button(doc, text, { variant, label, onClick } = {}) {
  const element = doc.createElement('button');
  element.type = 'button';
  element.className = `goban-btn${variant ? ` goban-${variant}` : ''}`;
  element.textContent = text;
  if (label) element.setAttribute('aria-label', label);
  if (onClick) element.addEventListener('click', onClick);
  return element;
}

/** @param {Document} doc @param {string} text */
export function fieldLabel(doc, text) {
  const element = doc.createElement('span');
  element.className = 'goban-label';
  element.textContent = text;
  return element;
}

/**
 * A labelled segmented control: a radio group drawn as one pill.
 * @param {Document} doc @param {string} label
 * @param {[value: string, text: string, name?: string][]} options `name` is the accessible name when `text` is a symbol
 * @param {string} value @param {(value: string) => void} onChange
 */
export function segmented(doc, label, options, value, onChange) {
  const name = `goban-segmented-${++groups}`;
  const field = doc.createElement('div');
  field.className = 'goban-field';
  const caption = fieldLabel(doc, label);
  caption.id = `${name}-label`;
  const group = doc.createElement('div');
  group.className = 'goban-segmented';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', caption.id);
  for (const [optionValue, text, accessibleName] of options) {
    const option = doc.createElement('label');
    const input = doc.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = optionValue;
    input.checked = optionValue === value;
    if (accessibleName) input.setAttribute('aria-label', accessibleName);
    input.addEventListener('change', () => { if (input.checked) onChange(optionValue); });
    const span = doc.createElement('span');
    span.textContent = text;
    if (accessibleName) span.title = accessibleName;
    option.append(input, span);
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

/** A checkbox with role="switch". @param {Document} doc @param {string} label @param {boolean} checked @param {(checked: boolean) => void} onChange */
export function toggle(doc, label, checked, onChange) {
  const element = doc.createElement('label');
  element.className = 'goban-switch';
  const input = doc.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  element.append(input, label);
  return { element, input };
}

/**
 * @param {Document} doc @param {string} label @param {[value: string, text: string][]} options
 * @param {string} value @param {(value: string) => void} onChange
 */
export function select(doc, label, options, value, onChange) {
  const element = doc.createElement('select');
  element.className = 'goban-select';
  element.setAttribute('aria-label', label);
  for (const [optionValue, text] of options) element.add(new Option(text, optionValue, false, optionValue === value));
  element.addEventListener('change', () => onChange(element.value));
  return element;
}
