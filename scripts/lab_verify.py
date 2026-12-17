"""Check the published edition offline, independently of openpyxl and the importer."""
from collections import Counter
from datetime import date
from hashlib import sha256
from pathlib import Path
import json
import re

# Reviewed agreement with a separate pass on the publisher workbooks.
# Year: raw result rows, supplementary rows, unique linked results, repeated IDs.
EXPECTED = {
    '2016': (652201, 4538, 23261, 0),
    '2017': (719361, 4711, 22404, 0),
    '2018': (706881, 4920, 23794, 0),
    '2019': (685755, 3971, 22000, 0),
    '2020': (627422, 4675, 19179, 0),
    '2021': (660716, 4754, 22214, 0),
    '2022': (665115, 4581, 25138, 2111),
    '2023': (652023, 2219, 24111, 0),
    '2024': (658043, 2291, 24675, 0),
}


def check(ok, message):
    if not ok:
        raise ValueError('Ontario water tests — ' + message)


def verify(web, folder=None, *, deep=False):
    folder = folder or web / 'lab'
    index = json.loads((folder / 'index.json').read_text())
    history = json.loads((web / 'facilities/water.json').read_text())
    config = json.loads(Path(__file__).with_name('lab_parameters.json').read_text())
    date.fromisoformat(index['checked'])
    check(index['schema'] == 1 and all(index[k] == v for k, v in config.items()), 'series definitions changed')
    check(index['start'] == history['start'] and index['end'] == history['end']
          and set(index['years']) == set(EXPECTED), 'edition mismatch')
    check(index['systems'] == len(index['sites']) and index['systems'] == 2513, 'system count changed')
    check(sum(s[1] for s in index['sites'].values()) == index['count'] ==
          sum(e[2] for e in EXPECTED.values()), 'result total changed')
    for key, (name, n, place) in index['sites'].items():
        ref = history['sites'].get(key)
        check(ref and ref['name'] == name and ref['place'] == place and n > 0, f'unlinked system {key}')
    expected_files = Counter()
    for year, source in index['years'].items():
        ref = history['files'][year + '-inspection']
        check(all(source[k] == ref[k] for k in ('url', 'sha256')), 'archive mismatch in ' + year)
        main, extra = source['files']
        check((main['rows'], extra['rows'], main['kept'] + extra['kept'], extra['repeated']) == EXPECTED[year],
              'source or selected counts changed in ' + year)
        for which, file in enumerate(source['files']):
            check(file['file'] and file['sheet'] and file['rows'] == sum(
                file[k] for k in ('blank','noHistory','otherType','otherTest','kept','repeated')), 'source reconciliation')
            expected_files[year, which] = file['kept']
    check(set(index['hashes']) == {key[-2:] for key in index['sites']} ==
          {p.stem for p in folder.glob('*.json') if p.stem != 'index'}, 'missing or extra file')
    ids, lines, totals, counts = set(), set(), Counter(), Counter()
    for part, digest in index['hashes'].items():
        payload = (folder / f'{part}.json').read_bytes()
        check(sha256(payload).hexdigest() == digest, 'content checksum mismatch in ' + part)
        if not deep:
            continue
        for key, site in json.loads(payload).items():
            check(key.endswith(part) and key in index['sites'] and site['rows'] == sorted(site['rows'], reverse=True),
                  'wrong system or row ordering')
            for sample, year, which, line, rid, n, kind, name, point, value, limit, qualifier, flag in site['rows']:
                ref = index['years'][str(year)]['files'][which]
                d = date.fromisoformat(sample)
                check(date(year,4,1) <= d < date(year+1,4,1), 'sample outside edition')
                check(rid.isdigit() and rid not in ids and (year, which, line) not in lines, 'duplicate result')
                check(which in (0,1) and 2 <= line <= ref['rows'] + 1 and name >= 0 and point >= 0
                      and site['points'][point] and site['names'][name], 'invalid source reference')
                check(0 <= n < len(config['parameters']) and 0 <= kind < len(config['types']), 'unknown series')
                check(not value or re.fullmatch(r'\d+(?:\.\d+)?', value), 'invalid value')
                check(not limit or re.fullmatch(r'\d*\.?\d+\s*[UM]G/L', limit), 'unrecognised limit')
                check(flag in ('Y','N','Yes','No') and re.fullmatch(r'(<MDL|<RDL|<|>|ND[A-Z0-9]{2})?', qualifier),
                      'unrecognised source flag')
                ids.add(rid)
                lines.add((year, which, line))
                totals[str(year), which] += 1
                counts[key] += 1
    if deep:
        check(totals == expected_files and counts == {k:v[1] for k,v in index['sites'].items()},
              'results differ from source or system totals')
