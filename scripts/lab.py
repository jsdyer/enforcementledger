"""Extract selected Ontario drinking-water tests from the pinned facility archives."""
import argparse
from collections import defaultdict
from datetime import date
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
import json
from multiprocessing import Pool
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from facilities import clean, day, fetch

WEB = Path(__file__).resolve().parents[1] / 'web'
CONFIG = json.loads(Path(__file__).with_name('lab_parameters.json').read_text())
PARAM = {name: i for i, (name, unit, detail) in enumerate(CONFIG['parameters'])}
TYPES = CONFIG['types']
FIELDS = ('DWS #', 'DWS Name', 'Sample Date', 'Sample Type Name', 'Sample Location',
          'Parameter Name', 'Result', 'Result Units', 'Parameter Limit', 'Exceedance',
          'DWIS Result Record ID', 'Qualifier')


def columns(headers):
    keys = [clean(k).casefold() for k in headers]
    if any(keys.count(k.casefold()) != 1 for k in FIELDS):
        raise ValueError('Missing or ambiguous test columns')
    return [keys.index(k.casefold()) for k in FIELDS]


def select(fields, sites, year):
    key, name, when, kind, point, test, value, unit, limit, flag, rid, qualifier = fields
    test = clean(test)
    if test not in PARAM:
        return 'otherTest'
    key = clean(key)
    if key not in sites:
        return 'noHistory'
    kind = clean(kind).upper()
    if kind not in TYPES:
        return 'otherType'
    n = PARAM[test]
    value, qualifier, rid = clean(value), clean(qualifier), clean(rid)
    if clean(unit) != CONFIG['parameters'][n][1]:
        raise ValueError(f'Unexpected unit for {test} in {year}')
    if not re.fullmatch(r'\d{9}', key) or not re.fullmatch(r'\d+', rid) or not clean(point) or not clean(name):
        raise ValueError(f'Invalid identifier, system or sample location in {year}')
    if value and not re.fullmatch(r'\d+(?:\.\d+)?', value):
        raise ValueError(f'Unexpected result in {year}')
    if flag not in ('Y', 'N', 'No', 'Yes') or not re.fullmatch(r'(<MDL|<RDL|<|>|ND[A-Z0-9]{2})?', qualifier):
        raise ValueError(f'Unknown qualifier or flag in {year}')
    sample = day(when)
    if not f'{year}-04-01' <= sample < f'{year+1}-04-01':
        raise ValueError(f'Sample outside fiscal year {year}')
    return (key, clean(name), sample, TYPES.index(kind), clean(point), n, value,
            clean(limit), flag, rid, qualifier)


def identity(record):
    key, _, sample, kind, _, n, value, limit, flag, _, qualifier = record
    return key, sample, kind, n, Decimal(value) if value else None, limit, flag[0], qualifier


def annual(args):
    from openpyxl import load_workbook
    cache, year, archive = args
    sites = json.loads((WEB / 'facilities/water.json').read_text())['sites']
    payload = fetch(cache / f'{year}.zip', archive['url'])
    if sha256(payload).hexdigest() != archive['sha256']:
        raise ValueError(f'Water archive changed for {year}, reconcile facility records first')
    files, records, seen = [], [], {}
    with ZipFile(BytesIO(payload)) as source:
        matches = [f for f in source.namelist() if re.match(
            r'^(Test Data - (Microcystin - )?Raw Data |Test Results (?:(?:- )?Microcystin )?20\d\d).*\.xlsx$',
            Path(f).name, re.I)]
        matches.sort(key=lambda f: 'microcystin' in f.lower())
        if len(matches) != 2 or 'microcystin' not in matches[1].lower():
            raise ValueError(f'Unexpected water workbooks for {year}: {matches}')
        for idx, file in enumerate(matches):
            book = load_workbook(BytesIO(source.read(file)), read_only=True, data_only=True)
            sheet, = book.worksheets
            rows = sheet.iter_rows(values_only=True)
            indexes = columns(next(rows))
            stats = dict(file=file, sheet=sheet.title, rows=0, blank=0, noHistory=0, otherType=0,
                         otherTest=0, kept=0, repeated=0)
            for i, row in enumerate(rows, 2):
                stats['rows'] += 1
                if not any(row):
                    stats['blank'] += 1
                    continue
                if clean(row[indexes[5]]) not in PARAM:
                    stats['otherTest'] += 1
                    continue
                result = select([row[j] for j in indexes], sites, year)
                if isinstance(result, str):
                    stats[result] += 1
                    continue
                rid = result[9]
                if rid in seen:
                    prior = seen[rid]
                    if (idx != 1 or prior[0] != 0 or PARAM['Microcystin'] != result[5]
                            or prior[1] != identity(result) or prior[2]):
                        raise ValueError(f'Conflicting DWIS result {rid} in {year}')
                    prior[2] = True
                    stats['repeated'] += 1
                    continue
                seen[rid] = [idx, identity(result), False]
                records.append((idx, i, result))
                stats['kept'] += 1
            files.append(stats)
            book.close()
    print(year, len(records), 'results', flush=True)
    return year, dict(url=archive['url'], sha256=archive['sha256'], files=files), records


def write(path, data):
    payload = (json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n').encode()
    path.write_bytes(payload)
    return sha256(payload).hexdigest()


def generate(cache, jobs, out):
    water = json.loads((WEB / 'facilities/water.json').read_text())
    parts, years, systems, seen = defaultdict(dict), {}, {}, set()
    args = [(cache, y, water['files'][f'{y}-inspection']) for y in range(water['start'], water['end']+1)]
    with Pool(jobs) as pool:
        for year, summary, data in pool.imap(annual, args):
            years[str(year)] = summary
            for which, line, record in data:
                key, name, sample, kind, point, n, value, limit, flag, rid, qualifier = record
                if rid in seen:
                    raise ValueError('Duplicate result across editions')
                seen.add(rid)
                site = parts[key[-2:]].setdefault(key, dict(names=[], points=[], rows=[]))
                for field, item in [('names', name), ('points', point)]:
                    if item not in site[field]:
                        site[field].append(item)
                site['rows'].append([sample,year,which,line,rid,n,kind,site['names'].index(name),
                                     site['points'].index(point),value,limit,qualifier,flag])
                ref = water['sites'][key]
                systems[key] = [ref['name'], len(site['rows']), ref['place']]
    hashes = {}
    for part, entries in sorted(parts.items()):
        for entry in entries.values():
            entry['rows'].sort(reverse=True)
        hashes[part] = write(out / f'{part}.json', entries)
    index = dict(schema=1, count=len(seen), checked=date.today().isoformat(), start=water['start'],
                 end=water['end'], systems=len(systems), sites=systems, years=years, hashes=hashes, **CONFIG)
    write(out / 'index.json', index)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    parser.add_argument('--jobs', type=int, default=1)
    opts = parser.parse_args()
    opts.cache.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=WEB.parent) as folder:
        out = Path(folder)
        generate(opts.cache, opts.jobs, out)
        from lab_verify import verify
        verify(WEB, out, deep=True)
        (WEB / 'lab').mkdir(exist_ok=True)
        for path in out.glob('*.json'):
            path.replace(WEB / 'lab' / path.name)
