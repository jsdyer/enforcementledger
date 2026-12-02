"""Exercise real released data, fixed worked filters and source links at the Pages subpath."""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
from playwright.sync_api import expect,sync_playwright

ROOT=Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def main():
    out=ROOT/"browser-checks"
    out.mkdir(exist_ok=True)
    latest=json.loads((ROOT/"web/data/status.json").read_text())
    cfg=json.loads((ROOT/"web/guide.json").read_text())
    editions=json.loads((ROOT/"web/data/editions.json").read_text())
    fixed=next(e for e in editions if e["id"]==cfg["edition"])
    rows=json.loads((ROOT/"web/data"/fixed["file"]).read_text())
    example=[r for r in rows if cfg["act"] in r["acts"] and r["date"].startswith(str(cfg["year"])+"-")]
    with tempfile.TemporaryDirectory() as temp:
        shutil.copytree(ROOT/"dist",Path(temp)/"enforcementledger")
        server=ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=temp))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            base=f"http://127.0.0.1:{server.server_port}/enforcementledger/"
            with sync_playwright() as p:
                b=p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or None)
                page=b.new_page(viewport={"width":1200,"height":900})
                errors=[]
                page.on("pageerror",lambda ex:errors.append(str(ex)))
                page.goto(base)
                expect(page.locator("#status")).to_contain_text(f"{latest['records']} matching")
                page.screenshot(path=str(out/"desktop.png"))
                page.set_viewport_size({"width":390,"height":844})
                page.goto(base+"results/fisheries-act-2024/")
                expect(page.locator("table tbody tr")).to_have_count(len(example))
                page.get_by_role("link",name="Open the legislative text search").click()
                expect(page.locator("#status")).to_contain_text("8 matching")
                expect(page.locator("#lawText")).to_have_value("Fisheries Act")
                expect(page.locator("#act")).to_have_value("")
                page.goto(base+"results/fisheries-act-2024/")
                page.get_by_role("link",name="Open these filters in the lookup").click()
                expect(page.locator("#status")).to_contain_text(f"{len(example)} matching")
                expect(page.locator("#edition")).to_have_value(fixed["id"])
                focus=example[0]
                page.locator("#q").fill(focus["company"].strip())
                page.locator("#q").press("Enter")
                expect(page.locator("article").first).to_contain_text(focus["company"].strip())
                expect(page.locator("article a").first).to_have_attribute("href",f"https://environmental-protection.canada.ca/offenders-registry/Home/Record?RefNumber={focus['ref']}")
                page.locator("#share").click()
                expect(page.locator("#q")).to_have_value(focus["company"].strip())
                page.locator("#q").fill("zzzz-unpublished-example")
                page.locator("#q").press("Enter")
                expect(page.locator("#status")).to_contain_text("No matching registry entry")
                page.locator("#reset").click()
                page.locator("#from").fill("2024-01-01")
                page.locator("#to").fill("2023-01-01")
                page.get_by_role("button",name="Find entries").click()
                expect(page.locator("#status")).to_contain_text("on or before")
                page.locator("#reset").click()
                if fixed["records"]>8:
                    page.locator("#next").click()
                    expect(page.locator("#status")).to_contain_text("Showing 9")
                    page.locator("#prev").click()
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                page.screenshot(path=str(out/"mobile.png"))
                page.goto(base+"?edition=unknown")
                expect(page.locator("#status")).to_contain_text("requested edition is unavailable")
                nojs=b.new_page(java_script_enabled=False,viewport={"width":360,"height":750})
                nojs.goto(base+"editions/")
                expect(nojs.get_by_text(fixed["checked_at"],exact=True).first).to_be_visible()
                nojs.goto(base+"results/fisheries-act-2024/")
                expect(nojs.locator("table tbody tr")).to_have_count(len(example))
                assert nojs.evaluate("document.documentElement.scrollWidth<=innerWidth")
                assert not errors,errors
                b.close()
        finally:
            server.shutdown()
    print("Browser checks passed for latest and dated editions, company, share, empty/invalid dates, mobile and no-JavaScript records.")


if __name__=="__main__":
    main()
