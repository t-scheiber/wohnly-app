const efforts = ["Trivial", "Light", "Medium", "Heavy", "Major"];
const intervals = [[1, "Every week"], [2, "Every 2 weeks"], [4, "Every 4 weeks"]];

function addChore(name = "", effort = 2, everyWeeks = 1) {
  const row = el("div", { className: "row entry" });
  const effortSelect = el("select", {}, ...efforts.map((label, i) => el("option", { value: String(i + 1), textContent: `${i + 1} ${label}` })));
  const intervalSelect = el("select", {}, ...intervals.map(([value, label]) => el("option", { value: String(value), textContent: label })));
  effortSelect.value = String(effort);
  intervalSelect.value = String(everyWeeks);
  row.append(field("Chore", el("input", { type: "text", value: name, autocomplete: "off" })),
    field("Effort", effortSelect), field("How often", intervalSelect), removeButton("Remove this chore", row, update));
  $("chores").append(row);
}

function update() {
  const names = parseNames($("names").value);
  const chores = [...$("chores").children].map((row, i) => {
    const [effort, everyWeeks] = row.querySelectorAll("select");
    return { name: row.querySelector("input").value.trim() || `Chore ${i + 1}`, effort: Number(effort.value), everyWeeks: Number(everyWeeks.value) };
  });
  if (names.length === 0) return show(el("p", { textContent: "Enter at least one name." }));
  if (chores.length === 0) return show(el("p", { textContent: "Add at least one chore." }));
  const { weeks, points } = buildRota(names.length, chores, Number($("weeks").value));
  show(
    table("Chore rota", ["Week", ...chores.map((c) => c.name)],
      weeks.map((row, w) => [String(w + 1), ...row.map((p) => p === null ? "\u2013" : names[p])])),
    table("Effort points in total", ["Person", "Points"], names.map((n, i) => [n, String(points[i])])),
  );
}

addChore("Bathroom", 4);
addChore("Kitchen", 3);
addChore("Vacuuming", 2);
addChore("Bins", 1);
addChore("Fridge", 3, 4);
$("add").onclick = () => { addChore(); $("chores").lastChild.querySelector("input").focus(); update(); };
$("print").onclick = () => window.print();
$("tool").addEventListener("input", update);
update();
