import test from "node:test";
import assert from "node:assert/strict";
import { activeDays, allReviewCSV, dateKey, dayAudit, demoCSV, flaggedPersonDays, overlapDays, parseStamp, readLedger, reviewCSV, splitCSV, timeLabel, duration } from "../src/core.mjs";
const date = "2026-06-04";
const day = parseStamp(date + " 00:00") / 1440;
const src = (lines, header = "person,start,end,label") => [header,...lines].join("\n");
const span = (line, start, end) => ({ line, label: "#" + line, start: day*1440+start, end: day*1440+end });

test("demo distinguishes 110 overlapped minutes from 140 excess", () => {
  const ledger = readLedger(demoCSV);
  const a = dayAudit(ledger.people.get("Alex"), day);
  assert.deepEqual([a.logged,a.covered,a.overlap,a.excess,a.max],[580,440,110,140,3]);
  assert.deepEqual(a.collisions.map(s=>s.lines),[[2,3],[2,3,4],[2,3]]);
  assert.equal(ledger.entries,8);
});
test("overnight row clips across midnight and finds next-day collision", () => {
  const entries = readLedger(demoCSV).people.get("Alex");
  assert.deepEqual(activeDays(entries),[day,day+1]);
  const a = dayAudit(entries,day+1);
  assert.deepEqual([a.logged,a.covered,a.overlap,a.excess],[105,80,25,25]);
  assert.deepEqual(a.collisions,[{start:5,end:30,count:2,lines:[6,7]}]);
});
test("touching endpoints and different people do not collide", () => {
  const entries = readLedger(demoCSV).people.get("Jordan");
  const a=dayAudit(entries,day);
  assert.equal(a.excess,0); assert.equal(a.covered,360); assert.equal(a.collisions.length,0);
});
test("exact midnight boundaries not counted on wrong day", () => {
  const a=span(1,0,1440);
  assert.deepEqual(activeDays([a]),[day]); assert.equal(dayAudit([a],day+1).logged,0);
  assert.equal(dayAudit([a],day).covered,1440);
});
test("identical repeated rows stay visible and count as separate entries", () => {
  const a=dayAudit([span(4,2,72),span(5,2,72),span(6,2,72)],day);
  assert.equal(a.overlap,70); assert.equal(a.excess,140);
  assert.deepEqual(a.collisions[0].lines,[4,5,6]);
});
test("one ending and another starting at the same minute is not a phantom triple", () => {
  const a=dayAudit([span(1,50,75),span(2,63,80),span(3,75,90)],day);
  assert.deepEqual(a.collisions.map(s=>[s.start,s.end,s.count,s.lines]),[[63,75,2,[1,2]],[75,80,2,[2,3]]]);
});
test("BOM, CRLF, blank lines, escaped quotes, and comma in quoted labels", () => {
  const input="\uFEFFperson,start,end,label\r\n\r\n\"A, B\",2026-06-04T09:00,2026-06-04T11:00,\"He says \"\"Hi\"\"\"\r\n";
  const data=readLedger(input);
  assert.equal(data.people.get("A, B")[0].label,'He says "Hi"');
  assert.equal(data.people.get("A, B")[0].line,3);
});
test("physical line tracking for quoted multiline cells", () => {
  assert.deepEqual(splitCSV('a,b\r\nc,"d\r\nline two"\r\ne,f\r\n'),[
    {line:1,fields:["a","b"]},{line:2,fields:["c","d\nline two"]},{line:4,fields:["e","f"]}]);
  assert.throws(()=>readLedger(src(['A,2026-06-04 09:00,2026-06-04 10:00,"two\nlines"'])),/label.*one line/);
});
test("optional label and unknown fields with arbitrary column ordering", () => {
  const data=readLedger(src(["2026-06-04 13:05,A,2026-06-04 13:00,ignored"]," END , Person ,START,notes"));
  assert.equal(data.people.get("A")[0].label,"Line 2");
});
test("strict calendar validation and no timezone coercion", () => {
  for(const bad of ["2025-02-29 00:00", "1900-02-29 00:00","2026-04-31 12:00","2026-06-04 24:00","2026-06-04 06:60","2026-14-04 06:00","2026-06-04 08:00Z","2026-06-04 08:00+02:00","2026-06-04","26-06-04 08:00"]) assert.equal(parseStamp(bad),null,bad);
  assert.equal(parseStamp("2024-02-29 17:00") + 420, parseStamp("2024-03-01 00:00"));
  assert.equal(dateKey(day),date); assert.equal(timeLabel(1440),"24:00"); assert.equal(duration(125),"2h 5m");
});
test("malformed CSV and invalid rows are rejected, not silently skipped", () => {
  assert.throws(()=>readLedger(""),/header/);
  assert.throws(()=>readLedger("person,start,start\nA,a,b"),/column/);
  assert.throws(()=>readLedger(src(["A,2026-06-04 09:00,2026-06-04 10:00"])),/Line 2.*expected 4/);
  assert.throws(()=>readLedger(src(['A,"unclosed'])),/quoted value/);
  assert.throws(()=>readLedger(src(['A,"x"y,b,c'])),/quotation/);
  assert.throws(()=>readLedger(src(["A,2026-06-04 10:00,2026-06-04 09:00,Check"])),/next date/);
  assert.throws(()=>readLedger(src(["A,2026-06-04 10:00,2026-06-04 10:00,Check"])),/after start/);
  assert.throws(()=>readLedger(src([" ,2026-06-04 10:00,2026-06-04 11:00,Check"])),/person/);
});
test("safe limits for bytes, row count, and calendar coverage", () => {
  assert.throws(()=>readLedger("x".repeat(1000001)),/1 MB/);
  assert.throws(()=>readLedger(src(Array(2501).fill("A,2026-06-04 10:00,2026-06-04 11:00,Check"))),/2,500/);
  assert.throws(()=>readLedger(src(["A,2024-01-01 00:00,2025-01-02 00:00,Check"])),/366/);
  assert.equal(readLedger(src(["A,2024-01-01 00:00,2025-01-01 00:00,Check"])).entries,1);
});
test("review CSV carries exact minutes, source lines and safe spreadsheet cells", () => {
  const a=dayAudit([span(2,5,20),span(5,10,35)],day);
  const rows = splitCSV(reviewCSV('=SUM("x",y)',day,a));
  assert.deepEqual(rows[1].fields,["'=SUM(\"x\",y)",date,"00:10","00:20","2","10","10","2 5"]);
  assert.equal(splitCSV(reviewCSV("No collisions",day,dayAudit([],day))).length,1);
});
test("flagged person-days skip touching times but include true overnight collisions", () => {
  assert.deepEqual(overlapDays([span(1,-5,1450),span(2,-2,1452),span(3,2850,2970)]),[day-1,day,day+1]);
  assert.deepEqual(overlapDays([span(1,2,10),span(2,10,20),span(3,21,22)]),[]);
});
test("whole-file export preserves day-export bytes, physical source lines and group order", () => {
  const ledger = readLedger(demoCSV + '\n"@Kay, J",2026-06-03 09:00,2026-06-03 10:00,Setup\n"@Kay, J",2026-06-03 09:45,2026-06-03 10:05,Review\n');
  const flagged = flaggedPersonDays(ledger);
  assert.deepEqual(flagged, [{p:"Alex",d:day}, {p:"Alex",d:day+1}, {p:"@Kay, J",d:day-1}]);
  const body = [...allReviewCSV(ledger, flagged)].join("");
  assert.equal(body, flagged.map(({p,d},i) => {
    const selected = reviewCSV(p,d,dayAudit(ledger.people.get(p),d));
    return i ? selected.slice(selected.indexOf("\r\n")+2) : selected;
  }).join(""));
  const rows = splitCSV(body).slice(1).map(({fields})=>fields);
  assert.equal(rows.length,5);
  assert.deepEqual(rows[1],["Alex",date,"10:10","10:40","3","30","60","2 3 4"]);
  assert.deepEqual(rows[3],["Alex","2026-06-05","00:05","00:30","2","25","25","6 7"]);
  assert.deepEqual(rows[4],["'@Kay, J","2026-06-03","09:45","10:00","2","15","15","11 12"]);
  assert.equal(rows.reduce((total,r)=>total+Number(r[6]),0),180);
});
test("whole-file report is header-only when no entries collide", () => {
  const ledger = {people:new Map([["Jordan", [span(1,2,10),span(2,10,20)]]])};
  assert.deepEqual(flaggedPersonDays(ledger), []);
  assert.equal([...allReviewCSV(ledger)].length,1);
});
test("whole-file rows split overlaps at midnight without dropping a source", () => {
  const ledger = {people:new Map([["Casey", [span(12,1430,1460),span(7,1435,1470)]]])};
  const rows = splitCSV([...allReviewCSV(ledger)].join("")).slice(1).map(({fields})=>fields);
  assert.deepEqual(rows, [
    ["Casey",date,"23:55","24:00","2","5","5","7 12"],
    ["Casey","2026-06-05","00:00","00:20","2","20","20","7 12"]
  ]);
});
test("600 seeded calendars agree minute-for-minute with independent enumeration", () => {
  let seed=0x3dda64e5;
  function randint(n) { seed=(Math.imul(seed, 1664525)+1013904223)>>>0; return seed%n; }
  for(let run=0;run<600;run++) {
    const n=1+randint(32);
    const entries=Array.from({length:n},(_,i)=>{const s=randint(2100)-400;return span(i+1,s,s+1+randint(250));});
    const a=dayAudit(entries,day);
    const counts=Array(1440).fill(0);
    for(const e of entries) for(let m=Math.max(0,e.start-day*1440);m<Math.min(1440,e.end-day*1440);m++) counts[m]++;
    assert.equal(a.logged,counts.reduce((sum,c)=>sum+c,0));
    assert.equal(a.covered,counts.filter(c=>c>=1).length);
    assert.equal(a.overlap,counts.filter(c=>c>=2).length);
    assert.equal(a.excess,counts.reduce((sum,c)=>sum+Math.max(0,c-1),0));
    assert.equal(a.max,Math.max(...counts));
    assert.equal(overlapDays(entries).includes(day),a.overlap>0);
    for(const s of a.collisions) assert.deepEqual(s.lines,entries.filter(e=>e.start<=day*1440+s.start&&e.end>=day*1440+s.end).map(e=>e.line));
  }
});
