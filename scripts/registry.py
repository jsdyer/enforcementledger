"""Capture published corporate conviction rows inside the federal registry's stated five-year window."""
from collections import defaultdict
from datetime import date, datetime, timezone
import hashlib
from html import unescape
import io
import json
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "web/data"
EXCEL = "https://environmental-protection.canada.ca/offenders-registry/Home/Export"
INDEX = "https://environmental-protection.canada.ca/offenders-registry/Home/Search"
COLUMNS = {
    "company": "Corporation name", "date": "Date of conviction", "province": "Offense province/territory",
    "result": "Result", "legislation": "Legislative details"
}


def five_year_start(end):
    try:
        return end.replace(year=end.year - 5)
    except ValueError:  # On leap day the prior anniversary falls on February 28.
        return end.replace(year=end.year - 5, day=28)


def read_workbook(raw):
    import openpyxl
    book = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    try:
        if len(book.worksheets) != 1:
            raise ValueError("Review changed workbook sheets")
        rows = book.active.values
        header = next(rows)
        if any(header.count(name) != 1 for name in COLUMNS.values()):
            raise ValueError("Review changed workbook headers")
        offsets = {field: header.index(name) for field, name in COLUMNS.items()}
        return [{field: row[offset] for field, offset in offsets.items()} for row in rows if any(v is not None for v in row)]
    finally:
        book.close()


def name_key(name):
    # Compare the HTML-decoded layout text while retaining the original workbook value for display.
    return " ".join(name.split())


def official_index(html):
    references = defaultdict(list)
    seen = set()
    for table_row in re.split(r"<tr\b[^>]*>", html, flags=re.I):
        link = re.search(r'<a\b[^>]*href="/offenders-registry/Home/Record\?RefNumber=(\d+)"[^>]*>([^<]+)</a>',table_row,flags=re.I)
        if link is None:
            continue
        dates = re.findall(r">\s*(\d{4}-\d{2}-\d{2})\s*</div>",table_row)
        if len(dates) != 1 or link[1] in seen:
            raise ValueError("Review changed federal registry index")
        seen.add(link[1])
        references[(name_key(unescape(link[2])),dates[0])].append(link[1])
    return references


def normalize(rows, refs, cutoff):
    start = five_year_start(cutoff)
    if not rows or sum(map(len,refs.values())) != len(rows):
        raise ValueError("Registry index and export differ in record count")
    out = []
    used = set()
    dates = []
    for row in rows:
        day = row["date"]
        if isinstance(day,datetime):
            day = day.date()
        if not isinstance(day,date) or day > cutoff:
            raise ValueError("Review missing or future conviction date")
        dates.append(day)
        if day < start:
            continue
        company = row["company"]
        law = row["legislation"]
        result = row["result"]
        if not company or not law or not result:
            raise ValueError("Missing company, legislation or court result")
        numbers = refs.get((name_key(company),day.isoformat()),[])
        if len(numbers) != 1 or numbers[0] in used:
            raise ValueError("Unable to reconcile a unique federal reference number")
        used.add(numbers[0])
        acts = list(dict.fromkeys(part.split("/",1)[0].strip() for part in law.split("|")))
        if not all(acts):
            raise ValueError("Review changed legislative-details format")
        out.append({"ref":numbers[0],"company":company,"date":day.isoformat(),"province":row["province"],
                    "result":result,"legislation":law,"acts":acts})
    if not out:
        raise ValueError("Review an empty date window before replacing the last capture")
    out.sort(key=lambda r:(r["date"],int(r["ref"])),reverse=True)
    return out, min(dates).isoformat(), max(dates).isoformat()


def encode(value):
    return (json.dumps(value,ensure_ascii=False,separators=(",",":"),allow_nan=False) + "\n").encode()


def fetch(url):
    req = Request(url,headers={"User-Agent":"CoolCode Enforcement Ledger (https://coolcode.ca/enforcementledger/)"})
    with urlopen(req,timeout=90) as response:
        return response.read()


def save(path, body):
    path.parent.mkdir(parents=True,exist_ok=True)
    with NamedTemporaryFile(dir=path.parent,delete=False) as temp:
        temp.write(body)
    Path(temp.name).replace(path)


def publish(directory, raw, rows, refs, checked):
    records, first, last = normalize(rows,refs,checked.date())
    encoded = encode(records)
    digest = hashlib.sha256(encoded).hexdigest()
    name = f"records-{digest}.json"
    stamp = checked.strftime("%Y%m%dT%H%M%SZ")
    edition = {"id":stamp,"checked_at":checked.isoformat(timespec="seconds").replace("+00:00","Z"),
               "start":five_year_start(checked.date()).isoformat(),"end":checked.date().isoformat(),
               "workbook_rows":len(rows),"records":len(records),"workbook_first_date":first,"workbook_last_date":last,
               "workbook_sha256":hashlib.sha256(raw).hexdigest(),"records_sha256":digest,"file":name}
    archive = directory / "editions.json"
    history = json.loads(archive.read_text()) if archive.exists() else []
    if history and stamp <= history[0]["id"]:
        raise ValueError("Edition timestamps must advance")
    save(directory / name, encoded)
    save(archive,encode([edition,*history]))
    save(directory / "status.json",encode(edition))
    return edition


def main():
    raw = fetch(EXCEL)
    rows = read_workbook(raw)
    # Request only as many references as the workbook contains; stop on any partial index.
    params = urlencode({"Page":1,"ItemPerPage":len(rows),"lang":"en"})
    refs = official_index(fetch(INDEX+"?"+params).decode())
    edition = publish(DATA,raw,rows,refs,datetime.now(timezone.utc))
    print(f'{edition["records"]} matched rows in a workbook of {edition["workbook_rows"]}. Edition {edition["id"]}')


if __name__=="__main__":
    main()
