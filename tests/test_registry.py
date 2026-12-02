from datetime import date, datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
import openpyxl

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
from registry import COLUMNS, five_year_start, normalize, official_index, publish, read_workbook


def row(company="Fictional Example Ltd.",day=date(2024,1,3)):
    return {"company":company,"date":day,"province":"Ontario","legislation":"Law A / Reg A / 1 |Law A / Reg B / 2|Law B / / 5","result":"Guilty Plea"}


class RegistryTests(unittest.TestCase):
    def test_workbook_extraction_uses_allowlisted_headers_only(self):
        book=openpyxl.Workbook()
        sheet=book.active
        sheet.append([*COLUMNS.values(),"Case summary"])
        fixture=row()
        sheet.append([*(fixture[key] for key in COLUMNS),"excluded field"])
        out=io.BytesIO()
        book.save(out)
        values=read_workbook(out.getvalue())
        self.assertEqual(set(values[0]),set(COLUMNS))
        self.assertNotIn("excluded",str(values))

    def test_index_references_html_entities_and_preserves_name_format(self):
        html='<tr><td><a href="/offenders-registry/Home/Record?RefNumber=17">Example &amp; Sons</a><div>2024-01-03</div></td></tr>'
        refs=official_index(html)
        values,first,last=normalize([row("Example & Sons  ")],refs,date(2026,12,2))
        self.assertEqual(values[0]["company"],"Example & Sons  ")
        self.assertEqual(values[0]["acts"],["Law A","Law B"])
        self.assertEqual(values[0]["ref"],"17")
        with self.assertRaises(ValueError):
            official_index(html+html)

    def test_inclusive_anniversary_and_older_workbook_rows(self):
        end=date(2024,2,29)
        self.assertEqual(five_year_start(end),date(2019,2,28))
        rows=[row("Early",date(2019,2,27)),row("Boundary",date(2019,2,28)),row("Last",end)]
        refs={(r["company"],r["date"].isoformat()):[str(i)] for i,r in enumerate(rows)}
        data,first,last=normalize(rows,refs,end)
        self.assertEqual([r["company"] for r in data],["Last","Boundary"])
        self.assertEqual(first,"2019-02-27")

    def test_ambiguous_missing_reference_and_future_date_fail_before_publication(self):
        r=row()
        key=(r["company"],r["date"].isoformat())
        for rows,refs in [([r],{}),([r,r],{key:["8","9"]}),([r],{("Other","2024-01-03"):["8"]}),([row(day=date(2030,1,1))],{key:["8"]})]:
            with self.subTest(rows=rows,refs=refs), self.assertRaises(ValueError):
                normalize(rows,refs,date(2026,12,2))

    def test_repeated_checks_reuse_content_and_preserve_original_capture(self):
        r=row()
        refs={(r["company"],r["date"].isoformat()):["7"]}
        with TemporaryDirectory() as temp:
            d=Path(temp)
            def capture(month): return publish(d,b"bytes",[r],refs,datetime(2026,month,2,tzinfo=timezone.utc))
            a,b=capture(10),capture(11)
            self.assertNotEqual(a["id"],b["id"])
            self.assertEqual(a["file"],b["file"])
            self.assertEqual(len(json.loads((d/"editions.json").read_text())),2)
            before=(d/"status.json").read_bytes()
            with self.assertRaises(ValueError):
                publish(d,b"bad",[r],{},datetime(2026,12,2,tzinfo=timezone.utc))
            self.assertEqual(before,(d/"status.json").read_bytes())

    def test_all_saved_editions_match_counts_hashes_and_source_scope(self):
        data=ROOT/"web/data"
        for e in json.loads((data/"editions.json").read_text()):
            raw=(data/e["file"]).read_bytes()
            self.assertEqual(hashlib.sha256(raw).hexdigest(),e["records_sha256"])
            records=json.loads(raw)
            self.assertEqual(e["records"],len(records))
            self.assertEqual(len(records),len({r['ref'] for r in records}))
            self.assertTrue(all(e['start']<=r['date']<=e['end'] for r in records))
            self.assertGreaterEqual(e['workbook_rows'],e['records'])
