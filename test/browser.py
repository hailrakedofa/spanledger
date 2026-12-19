"""Exercise the downloadable HTML directly, without starting a web server."""
from pathlib import Path
from tempfile import TemporaryDirectory
from collections import Counter
import csv
import hashlib
import io
import os
import sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "Spanledger.html"
axe = os.environ.get("AXE_JS")
checks = Counter()

def ck(condition, note, group="behavior"):
    assert condition, note
    checks[group] += 1

def read_csv(path):
    return list(csv.reader(io.StringIO(path.read_text(encoding="utf-8-sig"))))

def audit(page, group):
    if axe:
        if not page.evaluate("Boolean(window.axe)"):
            page.evaluate(Path(axe).read_text())
        errors = page.evaluate("""async () => (await axe.run({runOnly: {
            type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa']
        }})).violations.map(v => [v.id,v.nodes.map(n=>n.target)])""")
        ck(not errors, f"{group}: {errors}", "accessibility")

def capture(page, name):
    if os.environ.get("CAPTURE"):
        page.screenshot(path=str(root / "assets" / name), full_page=True)

with TemporaryDirectory() as tmp, sync_playwright() as p:
    target = Path(tmp) / "Spanledger.html"
    target.write_bytes(src.read_bytes())
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM"),
        args=["--no-sandbox","--disable-dev-shm-usage"])
    ctx = browser.new_context(offline=True, viewport={"width":1440,"height":1000}, accept_downloads=True)
    requests, errors = [], []
    ctx.on("request", lambda req: requests.append(req.url))
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(target.as_uri())
    ck(page.title().startswith("Spanledger"), "title")
    ck(page.locator("#dataset").inner_text() == "Sample timesheet · 8 entries · 2 people", "initial corpus")
    ck(page.locator("#person").input_value() == "Alex", "default person")
    ck(page.locator("#day").locator("option").all_text_contents() == ["Jun 4, 2026","Jun 5, 2026"], "two days")
    exp = {"logged":"9h 40m","covered":"7h 20m","overlap":"1h 50m","excess":"2h 20m"}
    for key,want in exp.items(): ck(page.locator("#"+key).inner_text()==want,key)
    ck(page.locator("#collision-list button").count()==3,"three exact intervals")
    ck(page.locator("#inspect li").all_text_contents()==["Line 2 · Studio setup","Line 3 · Workshop delivery","Line 4 · Client call"], "triple source rows")
    ck(page.locator(".rail-track .coverage-band.many").count()==3,"three striped bands")
    ck(page.locator(".lane-row.involved").count()==3,"three visually highlighted source rows")
    audit(page,"desktop demo")
    capture(page,"demo.png")
    first=page.locator("#collision-list button").first
    first.focus()
    page.keyboard.press("Space")
    ck(first.get_attribute("aria-pressed")=="true", "keyboard selection")
    ck(page.evaluate("document.activeElement.dataset.collision")=="0","focus retained")
    ck(page.locator("#inspect li").count()==2,"first pair only")
    ck(page.locator("#inspect strong").inner_text()=="20m excess","selected pair exact")
    with page.expect_download() as dl: page.locator("#export").click()
    d=dl.value
    ck(d.suggested_filename=="Spanledger-review-2026-06-04.csv","day in CSV filename")
    rows=read_csv(d.path())
    ck(rows[0]==["person","date","start","end","active_entries","overlap_minutes","excess_minutes","source_lines"],"CSV schema")
    ck(rows[2]==["Alex","2026-06-04","10:10","10:40","3","30","60","2 3 4"],"CSV keyed triple")
    ck(sum(int(r[6]) for r in rows[1:])==140,"CSV excess sum")
    first_day_csv=rows
    page.locator("#day").select_option(label="Jun 5, 2026")
    ck(page.locator("#overlap").inner_text()=="25m","overnight 25 minutes")
    ck(page.locator("#inspect li").all_text_contents()==["Line 6 · Overnight pickup","Line 7 · Media transfer"],"overnight sources")
    with page.expect_download() as dl: page.locator("#export").click()
    rows=read_csv(dl.value.path())
    ck(rows[1]==["Alex","2026-06-05","00:05","00:30","2","25","25","6 7"],"selected-day CSV not stale")
    second_day_csv=rows
    page.locator("#person").select_option("Jordan")
    ck(page.locator("#day option").count()==1,"filter updates active days")
    ck(page.locator("#covered").inner_text()=="6h","touching rows covered")
    ck(page.locator("#export").is_disabled(),"empty collisions disabled")
    ck(page.locator("#export-all").is_enabled(),"all scope ignores clean selected person")
    with page.expect_download() as dl: page.locator("#export-all").press("Enter")
    whole=read_csv(dl.value.path())
    ck(dl.value.suggested_filename=="Spanledger-review-all-overlaps.csv","all scope distinct filename")
    ck(whole==first_day_csv+second_day_csv[1:],"whole file exactly matches both daily reports with one header")
    ck(sum(int(r[6]) for r in whole[1:])==165,"all scope counts 165 excess minutes")
    ck(page.locator("#person").input_value()=="Jordan","whole file download does not alter selection")
    ck("No overlaps" in page.locator("#collision-list").inner_text(),"helpful no collision state")
    audit(page,"no overlap")
    ck(page.locator("#flag-count").inner_text()=="2 flagged person-days","scope counts all people and dates")
    ck(page.locator("#flag-action").inner_text()=="Jump to overlap","jump from clean day")
    page.locator("#next-flag").click()
    ck(page.locator("#person").input_value()=="Alex","jump across person boundary")
    ck(page.locator("#day").locator("option:checked").inner_text()=="Jun 4, 2026","jumps to first flagged day")
    page.locator("#next-flag").click()
    ck(page.locator("#day").locator("option:checked").inner_text()=="Jun 5, 2026","next flagged day")
    page.locator("#next-flag").click()
    ck(page.locator("#day").locator("option:checked").inner_text()=="Jun 4, 2026","next wraps deterministically")
    page.locator("#open").click()
    ck(page.locator("#import-dialog").is_visible(),"dialog open")
    audit(page,"import dialog",)
    with page.expect_download() as dl: page.locator("#template").click()
    d=dl.value
    ck(d.suggested_filename=="Spanledger-sample.csv","sample filename")
    ck(len(read_csv(d.path()))==9,"sample is importable")
    page.locator("#paste").fill("person,start,end\nAlex,2026-06-04 09:00,broken")
    page.locator("#paste-apply").click()
    ck("Line 2" in page.locator("#error").inner_text(),"bad row error")
    ck(page.locator("#import-dialog").is_visible(),"invalid data kept for repair")
    ck("Sample" in page.locator("#dataset").inner_text(),"no partial ledger replacement")
    audit(page,"import error")
    page.keyboard.press("Escape")
    ck(not page.locator("#import-dialog").is_visible(),"escape dismisses dialog")
    ck(page.evaluate("document.activeElement.id")=="open","focus returns to importer")
    page.locator("#open").click()
    ck(not page.locator("#error").is_visible(),"error clears when reopening")
    data='person,start,end,label\n=3+4,2024-02-29 23:00,2024-03-01 00:10,<svg onload=alert(9)>\n=3+4,2024-02-29 23:45,2024-03-01 00:00,Drive\n'
    page.locator("#paste").fill(data)
    page.locator("#paste-apply").click()
    ck(not page.locator("#import-dialog").is_visible(),"paste closes on success")
    ck(page.locator("#person").input_value()=="=3+4","source person preserved")
    ck(page.locator("#next-flag").is_disabled(),"single flagged day already selected")
    ck(page.locator("#plot .lane-name").first.inner_text()=="<svg onload=alert(9)>","text not evaluated")
    ck(page.locator("#plot svg").count()==0,"untrusted HTML not inserted")
    ck(page.locator("#overlap").inner_text()=="15m","leap day overlap")
    with page.expect_download() as dl: page.locator("#export").click()
    rows=read_csv(dl.value.path())
    ck(rows[1]==["'=3+4","2024-02-29","23:45","24:00","2","15","15","2 3"],"formula protected and midnight exact")
    with page.expect_download() as dl: page.locator("#export-all").click()
    ck(read_csv(dl.value.path())==rows,"new import drops old flags and preserves text-safe output")
    page.locator("#open").click()
    page.locator("#file").set_input_files({"name":"verified-fixture.csv","mimeType":"text/csv","buffer":data.replace("=3+4","Casey").encode()})
    page.locator("#import-dialog").wait_for(state="hidden")
    ck(page.locator("#dataset").inner_text().startswith("verified-fixture.csv"),"real file import")
    ck(page.locator("#person").input_value()=="Casey","file read offline")
    page.locator("#open").click()
    page.locator("#file").set_input_files({"name":"too-large.csv","mimeType":"text/csv","buffer":b"x"*1_000_001})
    ck("1 MB" in page.locator("#error").inner_text(),"file boundary")
    page.locator("#close").click()
    page.locator("#open").click()
    two_people='person,start,end\nB,2026-06-06 09:00,2026-06-06 10:00\nB,2026-06-06 09:30,2026-06-06 10:30\nA,2026-06-05 08:00,2026-06-05 09:00\nA,2026-06-05 08:40,2026-06-05 08:55\n'
    page.locator("#paste").fill(two_people)
    page.locator("#paste-apply").click()
    with page.expect_download() as dl: page.locator("#export-all").click()
    ck(read_csv(dl.value.path())[1:]==[["B","2026-06-06","09:30","10:00","2","30","30","2 3"],["A","2026-06-05","08:40","08:55","2","15","15","4 5"]],"all people, first-seen group order, exact source lines")
    page.locator("#open").click()
    page.locator("#paste").fill('person,start,end\nA,2026-06-05 08:00,2026-06-05 09:00\nA,2026-06-05 09:00,2026-06-05 10:00\n')
    page.locator("#paste-apply").click()
    ck(page.locator("#export-all").is_disabled(),"clear whole scope when new input has no overlap")
    ck(page.locator("#flag-count").inner_text()=="0 flagged person-days","zero clean groups")
    audit(page,"whole file has no overlaps")
    page.locator("#demo").click()
    ck(page.locator("#person").input_value()=="Alex","reset to sample")
    ck(page.locator("#overlap").inner_text()=="1h 50m","reset restores selected day")
    for w in [320,340,360,375,390,430,450,451,540,620,740,741,768,820,950,1024,1200,1440,1700]:
        page.set_viewport_size({"width":w,"height":950})
        ck(page.evaluate("document.documentElement.scrollWidth===innerWidth"),f"horizontal overflow at {w}","layout")
        for sel in [".primary","#person","#day","#plot","#export","#export-all"]:
            box=page.locator(sel).first.bounding_box()
            ck(box is not None and box["x"]>=0 and box["x"]+box["width"] <= w+1,f"{sel} within {w}","layout")
        if w in [320,375,620,741,950,1440]:
            audit(page,f"audit {w}")
        if w==390:
            capture(page,"mobile.png")
            page.locator("#open").click()
            audit(page,"phone dialog")
            page.locator("#close").click()
    page.reload()
    ck(page.locator("#person").input_value()=="Alex","no source persistence on reload")
    ck(not errors, f"no page errors: {errors}")
    ck(not [r for r in requests if r.startswith(("http:","https:"))],f"no HTTP requests: {requests}")
    browser.close()
print(f"{sum(checks.values())} Chromium checks: {dict(checks)}; SHA-256 {hashlib.sha256(src.read_bytes()).hexdigest()}")
