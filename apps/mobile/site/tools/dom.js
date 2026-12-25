const $ = (id) => document.getElementById(id);
/** Creates an element. Text always goes in as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function field(label, input) { return el("label", {}, label + " ", input); }
function table(caption, head, rows) {
  return el("div", { className: "scroll" }, el("table", {},
    el("caption", { textContent: caption }),
    el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { scope: "col", textContent: h })))),
    el("tbody", {}, ...rows.map((row) => el("tr", {},
      ...row.map((cell, i) => i === 0 ? el("th", { scope: "row", textContent: cell }) : el("td", { textContent: cell }))))),
  ));
}
function show(...nodes) { $("result").replaceChildren(...nodes); }
const money = (n) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace("-", "\u2212");
const number = (input) => Number(input.value) || 0;
/** Splits "Ana, Ben" into names and makes duplicates distinct. */
function parseNames(text) {
  const seen = new Map();
  return text.split(",").map((n) => n.trim()).filter(Boolean).slice(0, 12).map((n) => {
    const count = (seen.get(n) ?? 0) + 1;
    seen.set(n, count);
    return count > 1 ? `${n} (${count})` : n;
  });
}
function removeButton(label, row, update) {
  return el("button", { type: "button", className: "remove", ariaLabel: label, textContent: "Remove",
    onclick: () => { row.remove(); update(); $("add").focus(); } });
}
$("tool").addEventListener("submit", (e) => e.preventDefault());
