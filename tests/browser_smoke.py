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
    expect.set_options(timeout=30000)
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
                reviewed=base+"?edition=20261204T211314Z"
                page.goto(reviewed+"&by=act#browse")
                expect(page.locator("#bars a").first).to_contain_text("Fisheries Act")
                page.locator("#bars a").first.click()
                expect(page.locator("#status")).to_contain_text("25 matching")
                page.locator("#applied").get_by_text("Show all entries").click()
                page.locator("#order").select_option("amount")
                expect(page.locator("#results article").first).to_contain_text("$8,000,000")
                page.locator("#share").click()
                expect(page.locator("#order")).to_have_value("amount")
                page.locator("#q").fill("Perfluorononyl Dimethicone")
                expect(page.locator("#status")).to_contain_text("2 matching")
                page.locator("#results article").first.get_by_text("Link to this entry").click()
                expect(page.locator("#status")).to_contain_text("1 matching")
                expect(page.locator("#results")).to_contain_text("eyeliner")
                page.go_back()
                expect(page.locator("#q")).to_have_value("Perfluorononyl Dimethicone")
                expect(page.locator("#status")).to_contain_text("2 matching")
                expect(page.locator("#order")).to_have_value("amount")
                page.go_forward()
                expect(page.locator("#status")).to_contain_text("1 matching")
                page.locator("#results summary").click()
                page.locator("#results").get_by_text("All in Ontario").click()
                expect(page.locator("#province")).to_have_value("Ontario")
                page.set_viewport_size({"width":320,"height":720})
                page.goto(reviewed)
                page.locator("#examples").get_by_text("Billiard tables").click()
                expect(page.locator("#results")).to_contain_text("119 rosewood")
                page.locator("#results").get_by_text("Why did wildlife officers inspect billiard table legs?").click()
                expect(page.locator("main")).to_contain_text("20 wood samples")
                page.get_by_text("Explore other wildlife and plant imports").click()
                expect(page.locator("#status")).to_contain_text("5 matching")
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                page.locator("#reset").click()
                page.locator("button[data-by=year]").click()
                page.locator("#bars a").filter(has_text="2024").click()
                expect(page.locator("#year")).to_have_value("2024")
                page.locator("#q").fill("railway")
                expect(page.locator("#results")).to_contain_text("derailments")
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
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
                if not page.locator("#advanced").evaluate("el=>el.open"):page.locator("#advanced summary").click()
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
                nojs.goto(base+"results/tufts-cove/")
                expect(nojs.locator("main")).to_contain_text("$175,000")
                assert nojs.evaluate("document.documentElement.scrollWidth<=innerWidth")
                nojs.goto(base+"editions/")
                expect(nojs.get_by_text(fixed["checked_at"],exact=True).first).to_be_visible()
                nojs.goto(base+"results/fisheries-act-2024/")
                expect(nojs.locator("table tbody tr")).to_have_count(len(example))
                assert nojs.evaluate("document.documentElement.scrollWidth<=innerWidth")
                # The top switch keeps federal conviction counts separate from Ontario records.
                page.set_viewport_size({"width":1200,"height":900})
                page.goto(base)
                page.locator("#facilities-link").click()
                expect(page.locator("#site-title")).to_contain_text("Toronto")
                expect(page.locator("#federal")).not_to_be_visible()
                page.locator("#measure").select_option("rating")
                expect(page.locator("#site-chart button").first).to_contain_text("85.21%")
                page.locator("#site-summary button[data-kind=order]").click()
                page.locator("#site-chart button").first.click()
                expect(page.locator("#site-events article")).to_have_count(2)
                assert "period=2016" in page.url
                page.reload()
                expect(page.locator("#site-events article")).to_have_count(2)
                page.locator("#site-search").fill("220001682")
                expect(page.locator("#site-title")).to_contain_text("Cardiff")
                assert "search=" not in page.url
                page.locator("#site-search").fill("nonexistent-system-zz")
                expect(page.locator("#site-details")).not_to_be_visible()
                page.locator("#collection").select_option("reports")
                expect(page.locator("#site-title")).to_contain_text("Dundas")
                page.screenshot(path=str(out/"facilities.png"))
                page.set_viewport_size({"width":360,"height":800})
                page.get_by_text("Kearney Mine",exact=True).first.click()
                expect(page.locator("#event-heading")).to_contain_text("317")
                page.locator("#more-events").click()
                expect(page.locator("#site-events article")).to_have_count(20)
                assert page.locator("#site-events article a").first.get_attribute("href").startswith("https://files.ontario.ca/")
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                page.locator("#site-search").fill("Shelburne")
                page.locator("#site-stream").select_option("municipal")
                expect(page.locator("#site-title")).to_contain_text("Shelburne")
                page.locator("#site-heading").scroll_into_view_if_needed()
                page.screenshot(path=str(out/"facilities-mobile.png"))
                page.goto(base+"?view=facilities&site=unknown")
                expect(page.locator("#site option").first).to_contain_text("unavailable")
                expect(page.locator("#site-details")).not_to_be_visible()
                page.locator("#federal-link").click()
                expect(page.locator("#status")).to_contain_text(f"{latest['records']} matching")
                page.set_viewport_size({"width":1200,"height":900})
                page.locator("#tap-link").click()
                expect(page.locator("#lab-period")).to_contain_text("128 tests")
                expect(page.locator("#lab-scope")).to_contain_text("206,776")
                expect(page.locator("#lab-name")).to_contain_text("Toronto")
                expect(page.locator("#lab-chart button")).to_have_count(9)
                expect(page.locator("#lab-entries strong").first).to_contain_text("Below 0.05 µg/L")
                expect(page.locator("#lab-entries article").first).to_contain_text("10 µg/L (.01 MG/L)")
                page.locator("#lab-entries summary").first.click()
                expect(page.locator("#lab-entries details").first).to_contain_text("25962029")
                assert page.locator("#lab-entries details a").first.get_attribute("href").startswith("https://")
                page.locator("#lab-more").click()
                expect(page.locator("#lab-entries article")).to_have_count(24)
                page.locator("#lab-heading").scroll_into_view_if_needed()
                page.locator("#lab").screenshot(path=str(out/"tap.png"))
                page.locator("#lab-chart button[data-year='2017']").click()
                page.locator("#lab-flags").click()
                assert "flagged=1" in page.url
                page.reload()
                expect(page.locator("#lab-entries article")).to_have_count(2)
                expect(page.locator("#lab-entries")).to_contain_text("73.2 µg/L")
                page.locator("#lab-chart button").first.click()
                assert "period=2016" in page.url
                page.reload()
                expect(page.locator("#lab-period")).to_contain_text("2016–17")
                with page.expect_download() as downloaded:
                    page.locator("#lab-export").click()
                assert len(Path(downloaded.value.path()).read_text().splitlines()) == 1062
                page.locator("#lab-breakdown a").click()
                expect(page.locator("#site-title")).to_contain_text("Toronto")
                assert "period=2016" in page.url
                page.locator("#site-tests").click()
                expect(page.locator("#lab-period")).to_contain_text("128 tests")
                page.set_viewport_size({"width":320,"height":760})
                page.locator("#lab-query").fill("unmatched search")
                expect(page.locator("#lab-series")).not_to_be_visible()
                page.locator("#lab-query").fill("pelee west")
                page.locator("#lab-site").select_option("220008177")
                expect(page.locator("#lab-name")).to_contain_text("Pelee")
                page.locator("#lab-test").select_option("8")
                expect(page.locator("#lab-range")).to_contain_text("Microcystin")
                assert "pelee" not in page.url
                assert "site=220008177" in page.url and "test=microcystin" in page.url
                page.locator("#lab-point").select_option(index=1)
                assert "point=" in page.url
                page.reload()
                expect(page.locator("#lab-point")).not_to_have_value("")
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                page.evaluate("window.scrollTo(0,0)")
                page.screenshot(path=str(out/"tap-mobile.png"))
                page.goto(base+"?view=tap&site=000000000")
                expect(page.locator("#lab-status")).to_contain_text("no matching tests")
                expect(page.locator("#lab-series")).not_to_be_visible()
                page.goto(base+"?view=tap&site=260090363&test=unavailable")
                expect(page.locator("#lab-status")).to_contain_text("series is unavailable")
                expect(page.locator("#lab-results")).not_to_be_visible()
                assert "unavailable" in page.url
                assert not errors,errors
                b.close()
        finally:
            server.shutdown()
    print("Browser checks passed for latest and dated editions, company, share, empty/invalid dates, mobile, no-JavaScript records and Ontario water tests.")


if __name__=="__main__":
    main()
