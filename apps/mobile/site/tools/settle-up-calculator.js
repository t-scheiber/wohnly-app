let names = parseNames($("names").value);

function addExpense(what = "", amount = "", payer = 0, sharedBy = null) {
  const row = el("div", { className: "entry" });
  row.append(el("div", { className: "row" },
    field("What for", el("input", { type: "text", value: what, autocomplete: "off" })),
    field("Amount", el("input", { type: "number", value: amount, inputMode: "decimal", step: "any" })),
    field("Paid by", el("select")),
    removeButton("Remove this expense", row, update)),
    el("div", { className: "checks" }));
  $("expenses").append(row);
  fillPeople(row, payer, sharedBy ?? names.map(() => true));
}

function fillPeople(row, payer, ticked) {
  const select = row.querySelector("select");
  select.replaceChildren(...names.map((n, i) => el("option", { value: String(i), textContent: n })));
  select.value = String(Math.min(payer, Math.max(0, names.length - 1)));
  row.querySelector(".checks").replaceChildren("Shared by ", ...names.map((n, i) =>
    el("label", {}, el("input", { type: "checkbox", checked: ticked[i] ?? true }), " " + n)));
}

function readRow(row) {
  return {
    amount: Math.round(number(row.querySelector("input[type=number]")) * 100) / 100,
    payer: Number(row.querySelector("select").value),
    ticked: [...row.querySelectorAll("input[type=checkbox]")].map((c) => c.checked),
  };
}

function update() {
  if (names.length < 2) return show(el("p", { textContent: "Enter at least two names." }));
  const paid = names.map(() => 0);
  const used = names.map(() => 0);
  let skipped = false;
  for (const row of $("expenses").children) {
    const { amount, payer, ticked } = readRow(row);
    if (amount === 0) continue;
    if (!ticked.some(Boolean)) { skipped = true; continue; }
    paid[payer] += amount;
    const shares = splitByWeight(Math.abs(amount), ticked.map(Number));
    shares.forEach((share, i) => { used[i] += Math.sign(amount) * share; });
  }
  const balances = names.map((_, i) => Math.round((paid[i] - used[i]) * 100) / 100);
  const payments = simplifyDebts(balances.map((balance, i) => ({ memberId: String(i), balance })));
  show(
    ...(skipped ? [el("p", { textContent: "An expense with nobody ticked was left out." })] : []),
    el("h2", { textContent: payments.length === 0 ? "Everyone is even" : payments.length === 1 ? "1 payment settles it" : `${payments.length} payments settle it` }),
    el("ul", {}, ...payments.map((p) => el("li", { textContent: `${names[p.from]} pays ${names[p.to]} ${money(p.amount)}` }))),
    table("Balances", ["Person", "Paid", "Used", "Balance"],
      names.map((n, i) => [n, money(paid[i]), money(used[i]), (balances[i] > 0 ? "+" : "") + money(balances[i])])),
  );
}

addExpense("Groceries", 120, 0);
addExpense("Internet", 45, 1);
addExpense("Taxi", 30, 2, [true, false, true]);
$("add").onclick = () => { addExpense(); $("expenses").lastChild.querySelector("input").focus(); update(); };
$("names").addEventListener("input", () => {
  const rows = [...$("expenses").children].map((row) => [row, readRow(row)]);
  names = parseNames($("names").value);
  rows.forEach(([row, { payer, ticked }]) => fillPeople(row, payer, ticked));
});
$("tool").addEventListener("input", update);
update();
