const MAX_BYTES = 1_000_000;
const MAX_ROWS = 2500;
const MAX_DAYS = 366;
const DAY = 1440;

export const demoCSV = `person,start,end,label
Alex,2026-06-04 08:40,2026-06-04 11:40,Studio setup
Alex,2026-06-04 09:50,2026-06-04 12:20,Workshop delivery
Alex,2026-06-04 10:10,2026-06-04 10:40,Client call
Alex,2026-06-04 13:00,2026-06-04 15:30,Editing
Alex,2026-06-04 22:50,2026-06-05 00:30,Overnight pickup
Alex,2026-06-05 00:05,2026-06-05 01:20,Media transfer
Jordan,2026-06-04 08:00,2026-06-04 11:00,Camera prep
Jordan,2026-06-04 11:00,2026-06-04 14:00,Camera handoff
`;

export function splitCSV(raw) {
  if (typeof raw !== "string" || raw.length > MAX_BYTES) {
    throw new Error("Input exceeds the 1 MB limit.");
  }
  const s = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const out = [];
  let row = [], field = "", quoted = false, after = false, line = 1, first = 1;
  function pushRow() {
    row.push(field);
    if (row.some((part) => part.trim())) out.push({ line: first, fields: row });
    if (out.length > MAX_ROWS + 1) throw new Error("Use at most 2,500 entries.");
    row = []; field = ""; after = false;
  }
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; after = true; }
      else { field += c; if (c === "\n") line++; }
    } else if (c === "\n") {
      pushRow(); line++; first = line;
    } else if (c === ",") {
      row.push(field); field = ""; after = false;
    } else if (c === '"' && !field && !after) {
      quoted = true;
    } else if (c === '"' || after) {
      throw new Error(`Line ${line}: malformed CSV quotation.`);
    } else {
      field += c;
    }
  }
  if (quoted) throw new Error(`Line ${line}: the quoted value was not closed.`);
  pushRow();
  return out;
}

export function parseStamp(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, month, d, h, min] = m.slice(1).map(Number);
  if (y < 1900 || y > 9998 || month < 1 || month > 12 || d < 1 || d > 31 || h > 23 || min > 59) return null;
  // UTC is a timezone-independent calendar coordinate here, not a timezone conversion.
  const dt = new Date(Date.UTC(y, month - 1, d, h, min));
  return dt.getUTCDate() === d ? dt.getTime() / 60000 : null;
}

export const dateKey = (day) => new Date(day * DAY * 60000).toISOString().slice(0, 10);
export const timeLabel = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
export const duration = (n) => n < 60 ? `${n}m` : `${Math.floor(n / 60)}h${n % 60 ? ` ${n % 60}m` : ""}`;

export function readLedger(raw) {
  const input = splitCSV(raw);
  if (input.length < 2) throw new Error("Add a CSV header and at least one timesheet entry.");
  const columns = input[0].fields.map((c) => c.trim().toLowerCase());
  const must = ["person", "start", "end"];
  if (new Set(columns).size !== columns.length || !must.every((c) => columns.includes(c))) {
    throw new Error("Use one person, start, and end column. The label column is optional.");
  }
  const at = Object.fromEntries([...must, "label"].map((c) => [c, columns.indexOf(c)]));
  const people = new Map();
  let earliest = Infinity, latest = -Infinity;
  for (const { line, fields } of input.slice(1)) {
    if (fields.length !== columns.length) throw new Error(`Line ${line}: expected ${columns.length} columns, got ${fields.length}.`);
    const person = fields[at.person].trim();
    const label = (fields[at.label] ?? "").trim();
    if (!person || person.length > 72 || /[\u0000-\u001F\u007F]/.test(person)) {
      throw new Error(`Line ${line}: person must be 1–72 characters on one line.`);
    }
    if (label.length > 120 || /[\u0000-\u001F\u007F]/.test(label)) {
      throw new Error(`Line ${line}: label must be at most 120 characters on one line.`);
    }
    const start = parseStamp(fields[at.start].trim());
    const end = parseStamp(fields[at.end].trim());
    if (start === null || end === null) throw new Error(`Line ${line}: use YYYY-MM-DD HH:MM for both timestamps.`);
    if (end <= start) throw new Error(`Line ${line}: end must be after start. For overnight work, enter the next date.`);
    earliest = Math.min(earliest, start);
    latest = Math.max(latest, end);
    if (Math.ceil(latest / DAY) - Math.floor(earliest / DAY) > MAX_DAYS) {
      throw new Error("The earliest and latest entries must fit within 366 calendar days.");
    }
    const entry = { line, label: label || `Line ${line}`, start, end };
    if (!people.has(person)) people.set(person, []);
    people.get(person).push(entry);
  }
  return { people, entries: input.length - 1 };
}

export function activeDays(entries) {
  const days = new Set();
  for (const e of entries) {
    for (let d = Math.floor(e.start / DAY); d * DAY < e.end; d++) days.add(d);
  }
  return [...days].sort((a, b) => a - b);
}

export function overlapDays(entries) {
  const flagged = new Set();
  let coveredUntil = -Infinity;
  for (const e of [...entries].sort((a, b) => a.start - b.start || a.end - b.end)) {
    // The furthest prior end covers the current start precisely when there is a collision.
    const end = Math.min(coveredUntil, e.end);
    if (end > e.start) for (let d = Math.floor(e.start / DAY); d * DAY < end; d++) flagged.add(d);
    coveredUntil = Math.max(coveredUntil, e.end);
  }
  return [...flagged].sort((a, b) => a - b);
}

export function flaggedPersonDays(ledger) {
  return [...ledger.people].flatMap(([p, entries]) => overlapDays(entries).map((d) => ({ p, d })));
}

export function dayAudit(entries, day) {
  const zero = day * DAY;
  const rows = [];
  const events = new Map();
  for (const e of entries) {
    const start = Math.max(e.start - zero, 0);
    const end = Math.min(e.end - zero, DAY);
    if (end <= start) continue;
    rows.push({ ...e, start, end });
    for (const [time, type] of [[start, "starts"], [end, "ends"]]) {
      if (!events.has(time)) events.set(time, { starts: [], ends: [] });
      events.get(time)[type].push(e.line);
    }
  }
  rows.sort((a, b) => a.start - b.start || a.end - b.end || a.line - b.line);
  const active = new Set(), segments = [];
  let last = 0, logged = 0, covered = 0, overlap = 0, excess = 0, max = 0;
  for (const [time, event] of [...events.entries()].sort((a, b) => a[0] - b[0])) {
    const n = active.size;
    if (time > last && n) {
      const minutes = time - last;
      logged += n * minutes; covered += minutes; max = Math.max(n, max);
      if (n > 1) { overlap += minutes; excess += (n - 1) * minutes; }
      segments.push({ start: last, end: time, count: n, lines: [...active].sort((a, b) => a - b) });
    }
    // A row ending exactly as another begins does not overlap it.
    for (const x of event.ends) active.delete(x);
    for (const x of event.starts) active.add(x);
    last = time;
  }
  return { rows, segments, collisions: segments.filter((s) => s.count > 1), logged, covered, overlap, excess, max };
}

function csvCell(value) {
  let str = String(value);
  // Neutralize formula-looking data while keeping the original input unchanged.
  if (/^[\s\uFEFF]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/u.test(str)) str = "'" + str;
  return /[",\n\r]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
}

const reviewHeader = "person,date,start,end,active_entries,overlap_minutes,excess_minutes,source_lines\r\n";

function* reviewRows(person, day, audit) {
  const date = dateKey(day);
  for (const s of audit.collisions) {
    const minutes = s.end - s.start;
    yield [person, date, timeLabel(s.start), timeLabel(s.end), s.count,
      minutes, minutes * (s.count - 1), s.lines.join(" ")].map(csvCell).join(",") + "\r\n";
  }
}

export function reviewCSV(person, day, audit) {
  return reviewHeader + [...reviewRows(person, day, audit)].join("");
}

export function* allReviewCSV(ledger, flagged = flaggedPersonDays(ledger)) {
  yield reviewHeader;
  // Process one group at a time, in the same order as Next flagged day.
  for (const { p, d } of flagged) yield* reviewRows(p, d, dayAudit(ledger.people.get(p), d));
}
