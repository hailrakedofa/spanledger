const $ = (id) => document.getElementById(id);
const el = (tag, className = "", text = "") => {
  const target = document.createElement(tag);
  if (className) target.className = className;
  if (text) target.textContent = text;
  return target;
};

let ledger, audit, person, day, selected, flagged, importToken = 0;
const dialog = $("import-dialog");
const dayName = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const range = (s) => timeLabel(s.start) + " – " + timeLabel(s.end);

function install(next, origin) {
  ledger = next;
  flagged = flaggedPersonDays(ledger);
  $("flag-count").textContent = `${flagged.length} flagged ${flagged.length === 1 ? "person-day" : "person-days"}`;
  $("export-all").disabled = !flagged.length;
  $("dataset").textContent = `${origin} · ${ledger.entries} ${ledger.entries === 1 ? "entry" : "entries"} · ${ledger.people.size} ${ledger.people.size === 1 ? "person" : "people"}`;
  $("person").replaceChildren(...[...ledger.people.keys()].map((p) => new Option(p, p)));
  person = $("person").value;
  changePerson();
  $("status").textContent = `Loaded ${ledger.entries} entries for ${ledger.people.size} people.`;
}

function changePerson() {
  person = $("person").value;
  const days = activeDays(ledger.people.get(person));
  $("day").replaceChildren(...days.map((d) => new Option(dayName.format(new Date(d * 86400000)), String(d))));
  changeDay();
}

function changeDay() {
  day = Number($("day").value);
  audit = dayAudit(ledger.people.get(person), day);
  const here = flagIndex();
  $("next-flag").disabled = !flagged.length || (flagged.length === 1 && here === 0);
  $("flag-action").textContent = here < 0 ? "Jump to overlap" : "Next flagged day";
  selected = audit.collisions.reduce((best, candidate, i, all) => {
    if (best < 0) return i;
    const impact = (s) => (s.end - s.start) * (s.count - 1);
    return impact(candidate) > impact(all[best]) ? i : best;
  }, -1);
  for (const key of ["logged", "covered", "overlap", "excess"]) $(key).textContent = duration(audit[key]);
  $("plot-count").textContent = `${audit.rows.length} ${audit.rows.length === 1 ? "ROW" : "ROWS"}`;
  const list = $("collision-list");
  list.replaceChildren();
  if (!audit.collisions.length) list.append(el("p", "no-collisions", "No overlaps for this person on this day."));
  audit.collisions.forEach((s, i) => {
    const button = el("button");
    button.type = "button";
    button.dataset.collision = String(i);
    button.append(el("span", "", range(s)), el("span", "", `${s.count} active · ${duration(s.end - s.start)}`));
    list.append(button);
  });
  $("export").disabled = !audit.collisions.length;
  selectCollision(selected);
  const chosen = list.children[selected];
  if (chosen) list.scrollTop = Math.max(0, chosen.offsetTop - list.firstElementChild.offsetTop - 52);
}

function selectCollision(index) {
  selected = index;
  for (const button of $("collision-list").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.collision) === index));
  }
  const panel = $("inspect");
  panel.replaceChildren();
  const s = audit.collisions[index];
  if (s) {
    const summary = el("p");
    const mins = s.end - s.start;
    summary.append(el("strong", "", `${duration((s.count - 1) * mins)} excess`), ` across ${duration(mins)} of actual time.`);
    const sources = el("ul");
    const labels = new Map(audit.rows.map((r) => [r.line, r.label]));
    for (const line of s.lines) {
      sources.append(el("li", "", `Line ${line} · ${labels.get(line)}`));
    }
    panel.append(summary, sources);
  } else {
    panel.append(el("p", "", "Entries that only touch at their endpoints do not overlap."));
  }
  paintPlot();
}

function paintPlot() {
  const out = $("plot");
  const previousScroll = out.querySelector(".plot-scroll")?.scrollTop || 0;
  const first = Math.min(...audit.rows.map((r) => r.start));
  const last = Math.max(...audit.rows.map((r) => r.end));
  const step = [15, 30, 60, 120, 180, 240, 360].find((m) => Math.ceil(last / m) - Math.floor(first / m) <= 7) || 360;
  const low = Math.floor(first / step) * step;
  const high = Math.min(1440, Math.ceil(last / step) * step);
  const x = (minute) => (minute - low) / (high - low) * 100;
  const collision = audit.collisions[selected];
  const ticks = [];
  for (let tick = low; tick < high; tick += step) ticks.push(tick);
  ticks.push(high);
  const axis = el("div", "axis-row");
  const axisPlot = el("div", "axis-plot");
  axis.append(el("span", "", "CSV TIMES"), axisPlot);
  ticks.forEach((t, i) => {
    const label = el("span", "tick" + (i === 0 ? " first" : i === ticks.length - 1 ? " last" : ""), timeLabel(t));
    label.style.left = x(t) + "%";
    axisPlot.append(label);
  });
  function track(klass) {
    const t = el("div", klass);
    for (const tick of ticks.slice(1, -1)) {
      const line = el("i", "tick-line");
      line.style.left = x(tick) + "%";
      t.append(line);
    }
    return t;
  }
  function band(parent, klass, start, end) {
    const bar = el("span", klass);
    bar.style.left = x(start) + "%";
    bar.style.width = x(end) - x(start) + "%";
    parent.append(bar);
  }
  const rail = el("div", "rail-row");
  const railTrack = track("rail-track");
  rail.append(el("span", "rail-label", "Coverage"), railTrack);
  for (const s of audit.segments) band(railTrack, s.count > 1 ? "coverage-band many" : "coverage-band", s.start, s.end);
  if (collision) band(railTrack, "selected-bounds", collision.start, collision.end);

  const lanes = el("div", "plot-scroll");
  const affected = new Set(collision?.lines);
  for (const r of audit.rows) {
    const on = affected.has(r.line);
    const row = el("div", on ? "lane-row involved" : "lane-row");
    const name = el("span", "lane-name", r.label);
    name.title = `Line ${r.line} · ${r.label} · ${range(r)}`;
    const t = track("track");
    band(t, on ? "entry-bar involved" : "entry-bar", r.start, r.end);
    if (collision) band(t, "selected-bounds", collision.start, collision.end);
    row.append(name, t); lanes.append(row);
  }
  out.setAttribute("aria-label", `Timeline for ${person}: ${audit.rows.length} entries, ${duration(audit.overlap)} of overlap. Use Review overlap for precise intervals and source lines.`);
  out.replaceChildren(axis, rail, lanes);
  lanes.scrollTop = previousScroll;
}

function saveCSV(body, filename) {
  const chunks = typeof body === "string" ? [body] : [...body];
  const url = URL.createObjectURL(new Blob(["\uFEFF", ...chunks], { type: "text/csv;charset=utf-8" }));
  const link = el("a");
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  $("status").textContent = `Prepared ${filename} for download.`;
}

function resetError() {
  $("error").textContent = "";
  $("error").hidden = true;
}
function showError(error) {
  $("error").textContent = error instanceof Error ? error.message : "Could not open the CSV file.";
  $("error").hidden = false;
}

$("open").addEventListener("click", () => {
  resetError();
  dialog.showModal();
});
$("close").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => { importToken++; });
$("demo").addEventListener("click", () => install(readLedger(demoCSV), "Sample timesheet"));
$("person").addEventListener("change", changePerson);
$("day").addEventListener("change", changeDay);
function flagIndex() {
  return flagged.findIndex(({ p, d }) => p === person && d === day);
}
$("next-flag").addEventListener("click", () => {
  if (!flagged.length) return;
  const next = flagged[(flagIndex() + 1) % flagged.length];
  if (next.p !== person) { $("person").value = next.p; changePerson(); }
  $("day").value = String(next.d);
  changeDay();
  $("status").textContent = `${person}, ${$("day").selectedOptions[0].text}, ${duration(audit.overlap)} in overlap.`;
});
$("collision-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-collision]");
  if (button) selectCollision(Number(button.dataset.collision));
});
$("export").addEventListener("click", () => saveCSV(reviewCSV(person, day, audit), `Spanledger-review-${dateKey(day)}.csv`));
$("export-all").addEventListener("click", () => {
  if (flagged.length) saveCSV(allReviewCSV(ledger, flagged), "Spanledger-review-all-overlaps.csv");
});
$("template").addEventListener("click", () => saveCSV(demoCSV, "Spanledger-sample.csv"));
$("paste-apply").addEventListener("click", () => {
  importToken++;
  resetError();
  try {
    const raw = $("paste").value;
    if (new TextEncoder().encode(raw).length > MAX_BYTES) throw new Error("Input exceeds the 1 MB limit.");
    install(readLedger(raw), "Pasted CSV");
    dialog.close();
  } catch (error) { showError(error); }
});
$("file").addEventListener("change", async () => {
  const input = $("file"), file = input.files?.[0];
  input.value = "";
  if (!file) return;
  const token = ++importToken;
  resetError();
  try {
    if (file.size > MAX_BYTES) throw new Error("Input exceeds the 1 MB limit.");
    const body = await file.text();
    if (token !== importToken || !dialog.open) return;
    install(readLedger(body), file.name);
    dialog.close();
  } catch (error) { if (token === importToken && dialog.open) showError(error); }
});

install(readLedger(demoCSV), "Sample timesheet");
