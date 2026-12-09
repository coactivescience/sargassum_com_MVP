// Tagged template that escapes every interpolated value unless it is itself
// html`...` output, so views can compose markup without injecting data as HTML.
class Markup {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text) => text.replace(/[&<>"']/g, (char) => ESCAPES[char]);

function render(value) {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(render).join("");
  return escape(String(value));
}

export function html(strings, ...values) {
  return new Markup(strings.reduce((out, part, i) => out + render(values[i - 1]) + part));
}

export function mount(element, markup) {
  element.innerHTML = render(markup);
}
