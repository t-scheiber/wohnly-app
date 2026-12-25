const methods = [["Equal", "equal"], ["By room", "room"], ["By income", "income"], ["Halfway", "blend"]];

function addPerson(name = "", room = "", income = "") {
  const row = el("div", { className: "row entry" });
  const input = (type, value) => el("input", type === "text"
    ? { type, value, autocomplete: "off" }
    : { type, value, inputMode: "decimal", min: "0", step: "any" });
  row.append(field("Name", input("text", name)), field("Room in m²", input("number", room)),
    field("Take-home pay", input("number", income)), removeButton("Remove this person", row, update));
  $("people").append(row);
}

function update() {
  const rows = [...$("people").children].map((row, i) => {
    const [name, room, income] = row.querySelectorAll("input");
    return { name: name.value.trim() || `Person ${i + 1}`, room: Math.max(0, number(room)), income: Math.max(0, number(income)) };
  });
  const rent = number($("rent"));
  if (rows.length === 0) return show(el("p", { textContent: "Add at least one person." }));
  if (!(rent > 0)) return show(el("p", { textContent: "Enter the monthly rent." }));
  const results = methods.map(([, method]) => splitRent(rent, Math.max(0, number($("shared"))), rows, method));
  const missing = results.includes(null)
    ? [el("p", { textContent: "A dash means that method needs room sizes or incomes first." })] : [];
  show(table("Monthly rent per person", ["Person", ...methods.map(([label]) => label)],
    rows.map((p, i) => [p.name, ...results.map((r) => r ? money(r[i]) : "\u2013")])), ...missing);
}

addPerson("Ana", 20, 2800);
addPerson("Ben", 14, 2100);
addPerson("Cleo", 11, 1400);
$("add").onclick = () => { addPerson(); $("people").lastChild.querySelector("input").focus(); update(); };
$("tool").addEventListener("input", update);
update();
