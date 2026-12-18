# Spanledger

**An offline timesheet overlap checker.** Compare CSV start/end times for one person at a time, see exactly where records collide, and export a review sheet with the source line numbers. Built for freelancers and team leads who combine entries from multiple timers or review shifts before sending them on.

![Spanledger showing the timeline for Alex with three striped overlap sections and two hours twenty minutes counted in excess](assets/demo.webp)

## Quick start

1. Open [Spanledger.html](Spanledger.html) on GitHub and click **Download raw file**.
2. Open the saved file in a browser. The sample is already loaded; no installation, sign-in, or network is needed.
3. Choose **Import timesheet** to open a local CSV or paste its contents. Use **Next flagged day** to step through overlaps across people and days. Select a range to find its original rows, or download the selected person's day as a review CSV.

## Try it in 30 seconds

In the sample, Alex has **9h 40m submitted** on June 4 but only **7h 20m covered**. The overlapping period lasts **1h 50m** on the clock; the sum is **2h 20m** over because three entries are active for part of that period.

Select **10:10–10:40** to see lines 2, 3, and 4 highlighted together. Three entries over those 30 minutes represent 90 submitted minutes but only 30 covered, so this one range adds **60 minutes of excess**. The review CSV gives the same figures and the three line numbers. Next flagged day shows a **25-minute** overnight overlap. Jordan's two entries touch at 11:00 without overlapping.

## Bring your own CSV

```csv
person,start,end,label
Alex,2026-06-04 09:00,2026-06-04 11:30,Studio prep
Alex,2026-06-04 10:45,2026-06-04 12:00,Workshop
Alex,2026-06-04 23:30,2026-06-05 00:30,Overnight pickup
```

- The required headings are `person,start,end` in any order; `label` is optional. Other columns are ignored. Names are grouped by exact spelling after trimming; identical entries are not silently discarded.
- Use `YYYY-MM-DD HH:MM` (or `YYYY-MM-DDTHH:MM`), including the next date for an overnight end. The audit uses minute precision and includes the start minute, not the end minute. Timestamps must already be in the same time basis; the app does not interpret timezone offsets or daylight-saving clock changes.
- Review CSV exports **only the selected person and date**. Each row describes an interval with one fixed set of concurrently active entries: clock minutes, excess minutes, concurrent count, and physical source line numbers. The importer never edits the original. Fields that look like spreadsheet formulas are written as text in the review export.
- CSV can contain quoted commas and escaped quotes, UTF-8 BOMs, and CRLF or LF row breaks. Limits: 1 MB, 2,500 entries, and 366 calendar days in one input. Imported data is kept only in the open page. No payroll, rounding, or break rules are applied.

<details>
<summary>Mobile layout</summary>

![Spanledger on a narrow screen with the metrics above the timeline and source-row review](assets/mobile.webp)

</details>

## Developer checks

```sh
node scripts/build.mjs
node --test test/core.test.mjs
```

The build uses only Node's standard library. The optional browser regression test uses Python Playwright and Chromium:

```sh
python -m playwright install chromium
python test/browser.py
```

Set `CHROMIUM` to use an existing executable and `AXE_JS` to enable the accessibility suite using a local copy of axe-core. The harness opens the generated file from an empty directory with networking disabled. The browser UI, arithmetic, import errors, overnight continuity, source-row selection, and downloaded report were checked in Chromium.

**Share blurb:** Spanledger spots where timesheet rows count the same minutes twice and exports precisely which rows need review. Download one HTML file and run it offline.
