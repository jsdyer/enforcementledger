"""Generate the dated registry example, geographical directory and reproducible edition archive."""
from collections import Counter
from html import escape
import hashlib
import json
from urllib.parse import urlencode
from xml.etree import ElementTree as ET

SCOPE = "https://www.canada.ca/en/environment-climate-change/services/environmental-enforcement/important-information.html"
HOME = "https://environmental-protection.canada.ca/offenders-registry/Home"
RECORD = HOME+"/Record?RefNumber="
ROUTE = "results/fisheries-act-2024/"


def table(head, rows):
    columns = "".join(f'<th scope="col">{escape(h)}</th>' for h in head)
    data = "".join("<tr>"+"".join(f'<td>{cell}</td>' for cell in row)+"</tr>" for row in rows)
    return f'<div class="table-wrap"><table class="guide-table"><thead><tr>{columns}</tr></thead><tbody>{data}</tbody></table></div>'


def link(url,label):
    return f'<a href="{escape(url,quote=True)}">{escape(label)}</a>'


def search(prefix, **values):
    return prefix+"?"+urlencode(values)+"#lookup"


def format_page(tool,route,title,description,body):
    prefix = "../"*len(route.strip("/").split("/"))
    canonical = "https://coolcode.ca"+tool["url"]+route
    official = tool["source"].rstrip("/")==f'https://github.com/jsdyer/{tool["id"]}' and tool["id"]!="coolcode-tool-template"
    graph = {"@context":"https://schema.org","@type":"WebPage","name":title,"description":description}
    if official:
        graph["url"] = canonical
    encoded = json.dumps(graph,ensure_ascii=False).replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")
    metadata = f'<link rel="canonical" href="{escape(canonical)}"><meta property="og:url" content="{escape(canonical)}">' if official else ""
    metrics = '<script defer src="/assets/tool-metrics.js" referrerpolicy="no-referrer"></script>' if official else ""
    return f"""<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)} · Enforcement Ledger</title><meta name="description" content="{escape(description)}"><meta property="og:title" content="{escape(title)}">
<meta property="og:description" content="{escape(description)}">{metadata}<script type="application/ld+json">{encoded}</script>
<link rel="stylesheet" href="{prefix}style.css">{metrics}</head><body><a class="skip" href="#main">Skip to content</a><header>
{link(prefix,"← Enforcement Ledger")}{link("https://coolcode.ca/","CoolCode.ca")}</header><main id="main">
<h1>{escape(title)}</h1><p class="intro">{escape(description)}</p>{body}</main>
<footer>{link(SCOPE,"Federal registry scope")} · {link(HOME+"/Export","Federal workbook (Excel)")} · {link(tool["source"],"Source and methods")}</footer></body></html>"""


def publish_guides(stage,tool,common):
    data = stage / "data"
    history = json.loads((data/"editions.json").read_text())
    current = json.loads((data/"status.json").read_text())
    if not history or history[0]!=current or len(set(e["id"] for e in history))!=len(history):
        raise ValueError("Edition index does not match the latest status")
    def load(edition):
        raw = (data/edition["file"]).read_bytes()
        if hashlib.sha256(raw).hexdigest()!=edition["records_sha256"]:
            raise ValueError("Edition record digest mismatch")
        rows = json.loads(raw)
        if len(rows)!=edition["records"]:
            raise ValueError("Edition count mismatch")
        return rows

    preset = json.loads((stage/"guide.json").read_text())
    fixed = next(e for e in history if e["id"]==preset["edition"])
    year,act = str(preset["year"]),preset["act"]
    ordered = sorted((r for r in load(fixed) if r["date"].startswith(year+"-") and act in r["acts"]),key=lambda r:r["date"])
    fixed_params = {"edition":fixed["id"],"act":act,"from":year+"-01-01","to":year+"-12-31"}
    legislative_text = "Fisheries Act"
    keyword = [r for r in load(fixed) if r["date"].startswith(year+"-") and legislative_text.lower() in r["legislation"].lower()]
    extra = [r for r in keyword if r not in ordered]
    keyword_params = {"edition":fixed["id"],"lawText":legislative_text,"from":year+"-01-01","to":year+"-12-31"}
    extra_source = "".join(f'<li>{link(RECORD+r["ref"],"Federal record "+r["ref"])} · {escape(r["company"])} · Published Act category {escape(", ".join(r["acts"]))}</li>' for r in extra)
    locations = Counter(r["province"] or "Unreported" for r in ordered)
    example = f"""<p>{link('../','All lookup examples')} · {link('../../editions/','Edition archive')}</p>
<section class="example"><h2>Reproduce the lookup</h2><p>Choose the edition checked {escape(fixed['checked_at'])}, select the Fisheries Act pollution prevention provisions, and set the conviction dates to January 1 through December 31, {year} inclusive.</p>
<p><strong>{len(ordered)} matching registry entries across {len(locations)} offence locations.</strong> Each row below links to its federal reference number. An entry citing several acts appears once.</p>
{link(search('../../',**fixed_params),'Open these filters in the lookup')}</section>
<section><h2>Convictions in date order</h2>{table(["Conviction date","Corporation as reported","Offence location","Source"],[
    (escape(r['date']),escape(r['company']),escape(r['province'] or 'Unreported'),link(RECORD+r['ref'],'Record '+r['ref'])) for r in ordered])}</section>
<section><h2>Search the legislative text</h2><p>Clearing the category and searching the legislative details for “Fisheries Act” gives <strong>{len(keyword)} entries</strong> in the same year. The workbook can place an Act name inside the details of a category labelled “Other”.</p><ul>{extra_source}</ul><p>{link(search('../../',**keyword_params),'Open the legislative text search')}</p></section>
<section><h2>Check the denominator</h2><p>Building this edition started with {fixed['workbook_rows']} exported rows. {fixed['records']} had a conviction date in the five-year window from {fixed['start']} through {fixed['end']}. The year and legislation filters narrow those rows to the result above. The dates refer to convictions, while the edition date records when the source was checked.</p>
<p>{link('../../data/'+fixed['file'],'Download the exact normalized edition (JSON)')}</p></section>"""

    current_rows = load(current)
    by_province = Counter(r["province"] or "Unreported" for r in current_rows)
    cases=json.loads((stage/"cases.json").read_text())
    reviewed=next(e for e in history if e["id"]==cases["edition"])
    rows={r["ref"]:r for r in load(reviewed)}
    if not set(cases["notes"])<=rows.keys() or not set(cases["examples"])<=cases["notes"].keys():
        raise ValueError("Review case references against the pinned edition")
    stories=[]
    links=[]
    for ref,story in cases["stories"].items():
        row, note = rows[ref], cases["notes"][ref]
        title,slug=story["title"],story["slug"]
        route="results/"+slug+"/"
        if not slug.replace("-","").isalnum() or route not in [u["path"] for u in tool["use_cases"]]:
            raise ValueError("Check the registered case guide path")
        detail="".join(f"<p>{escape(paragraph)}</p>" for paragraph in story["paragraphs"])
        entry="../../?"+urlencode(dict(edition=reviewed["id"],ref=ref))+"#matches"
        related="../../?"+urlencode(dict(edition=reviewed["id"],**story["related"]))+"#matches"
        body=f"""
<section class="example"><h2>{escape(row['company'])}</h2>
<p>{escape(row['province'])} · Conviction {row['date']} · {escape(row['result'])}</p>
<p><strong>{escape(note['outcome'])} CAD ordered</strong> · Sentencing date {note['sentenced']}</p>
<div class="sources">{link(RECORD+ref,'Federal record '+ref)} {link(entry,'Open this entry in the ledger')}</div></section>
<section><h2>Behind the entry</h2>{detail}<p>{link(related,story['action'])}</p></section>
<p>CoolCode reviewed the federal case record on {cases['reviewed']}. The linked searches use the edition checked {reviewed['checked_at']}. The federal record gives the full sentencing details and any later updates.</p>
<p>{link('../','Explore other cases')} · {link('../../editions/','Check the saved editions')}</p>"""
        stories.append((route,title,note["summary"],body))
        links.append("<p>"+link("./"+slug+"/",title)+"</p>")
    directory = "<section><h2>Inside a case</h2>"+"".join(links)+"</section>"
    directory += f"""<section class="example"><h2>Fisheries Act in {year}</h2><p>Walk through a date-and-legislation lookup with the original reported names, offence provinces and federal reference numbers.</p>
{link('./fisheries-act-2024/','Read the dated worked example')}</section>
<section><h2>Browse by offence province or territory</h2><p>Edition checked {current['checked_at']}. Counts are published rows with conviction dates from {current['start']} through {current['end']}. Corporations can have several entries.</p>
{table(["Offence location","Registry entries"],[(link(search('../',edition=current['id'],province=key),key),str(count)) for key,count in sorted(by_province.items())])}</section>
<p>{link('../editions/','Browse dated editions and source fingerprints')}</p>"""

    archive_items=[]
    for ed in history:
        archive_items.append(f"""<article><h2>{escape(ed['checked_at'])}</h2><p>{ed['records']} rows in the conviction-date window from {ed['start']} through {ed['end']}. The full federal export has {ed['workbook_rows']} rows dated {ed['workbook_first_date']} through {ed['workbook_last_date']}.</p>
<p>{link(search('../',edition=ed['id']),'Open this edition')} · {link('../data/'+ed['file'],'Download normalized rows (JSON)')}</p><details><summary>SHA-256 fingerprints</summary><p>Fetched workbook <code>{ed['workbook_sha256']}</code></p><p>Normalized rows <code>{ed['records_sha256']}</code></p></details></article>""")
    archive = """<p>Each capture records a successful check. The federal workbook can contain conviction dates older than the five-year scope described by ECCC. Each date window is inclusive and ends on its recorded check date (UTC). A record leaving that window does not establish a change to a court decision.</p>"""+"".join(archive_items)
    routes = [("results/","Federal environmental registry lookup examples","Explore corporate conviction records by offence province or territory and follow a dated legislation lookup.",directory),
              (ROUTE,"Fisheries Act corporate convictions in 2024","Reproduce a federal environmental registry search for corporate convictions under the Fisheries Act pollution prevention provisions.",example),
              ("editions/","Environmental registry edition archive","Download the captured record fields and inspect the workbook fingerprint and date coverage for each successful check.",archive)]
    routes.extend(stories)
    for route,title,desc,body in routes:
        out=stage/route
        out.mkdir(parents=True)
        (out/"index.html").write_text(format_page(tool,route,title,desc,body),encoding="utf-8")
    root=ET.Element("urlset",xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
    for route in ["",*(p[0] for p in routes),*(p["slug"]+"/" for p in common)]:
        ET.SubElement(ET.SubElement(root,"url"),"loc").text="https://coolcode.ca"+tool["url"]+route
    ET.ElementTree(root).write(stage/"sitemap.xml",encoding="utf-8",xml_declaration=True)
    return current
