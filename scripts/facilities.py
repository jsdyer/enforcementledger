"""Rebuild the dated Ontario facility collections independently of the federal archive."""
import argparse
import csv
import hashlib
import io
import json
import re
import urllib.request
from datetime import date, datetime
from pathlib import Path
from zipfile import ZipFile

OUT = Path(__file__).resolve().parents[1] / 'web' / 'facilities'
CKAN = 'https://data.ontario.ca/api/3/action/package_show?id='
WATER = 'drinking-water-quality-and-enforcement'
ECR = 'environmental-compliance-reports'
END = 2024  # start year for a fiscal-year edition
MEDIA = {'a': 'air', 'i': 'industrial', 'm': 'municipal'}


def clean(value):
    return '' if value is None else ' '.join(str(value).split())


def day(value):
    if not value:
        return ''
    if isinstance(value, (date, datetime)):
        return value.isoformat()[:10]
    for fmt in ('%Y-%m-%d', '%Y/%m/%d', '%m/%d/%Y'):
        try:
            return datetime.strptime(clean(value), fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError(f'Unknown date format {value!r}')


def rating(value):
    s = clean(value)
    if s.lower().strip('#').replace('/', '') in {'', 'na'}:
        return None
    result = float(s.removesuffix('%')) * (1 if '%' in s else 100)
    if not 0 <= result <= 100:
        raise ValueError(f'Unexpected rating {value!r}')
    return round(result, 2)


def fetch(path, url):
    if not path.exists():
        if not url.startswith(('https://data.ontario.ca/', 'https://files.ontario.ca/')):
            raise ValueError('Unexpected Ontario publisher')
        with urllib.request.urlopen(url, timeout=90) as response:
            payload = response.read()
        path.write_bytes(payload)
    return path.read_bytes()


def resources(cache, name, dataset):
    meta = json.loads(fetch(cache / name, CKAN + dataset))['result']
    if meta['name'] != dataset or meta['license_title'] != 'Open Government Licence – Ontario':
        raise ValueError('Review publisher or licence change')
    return [r for r in meta['resources'] if r['language'] == 'english' and r['format'] in ('ZIP', 'CSV')]


def source(resource, filename, payload):
    return dict(url=resource['url'].replace('http://', 'https://'), file=filename,
                updated=resource['data_last_updated'], sha256=hashlib.sha256(payload).hexdigest())


def group(sites, key, name, place=''):
    site = sites.setdefault(key, dict(name=name, place=place, names=[], records=[]))
    if not name:
        raise ValueError('Missing facility name')
    if name not in site['names']:
        site['names'].append(name)
    site['name'] = name
    if place:
        site['place'] = place
    return site


def water(cache):
    from openpyxl import load_workbook
    sites, files = {}, {}
    for r in sorted(resources(cache, 'ont.json', WATER), key=lambda r: r['name']):
        year = int(r['name'][:4])
        if not 2016 <= year <= END:
            continue
        payload = fetch(cache / f'{year}.zip', r['url'].replace('http://', 'https://'))
        z = ZipFile(io.BytesIO(payload))
        for path in z.namelist():
            name = Path(path).name
            if '__MAC' in path or not re.match(r'(Inspections? *-|Orders? *-|DWS (Inspect|Orders)).*xlsx$', name, re.I):
                continue
            inspection = 'inspect' in name.lower()
            kind = 'inspection' if inspection else 'order'
            file_key = f'{year}-{kind}'
            if file_key in files:
                raise ValueError(f'Multiple files for {file_key}')
            book = load_workbook(io.BytesIO(z.read(path)), read_only=True, data_only=True)
            sheet, = book.worksheets
            files[file_key] = source(r, name, payload) | {'sheet': sheet.title}
            rows = sheet.iter_rows(values_only=True)
            columns = [clean(s) for s in next(rows)]
            if columns[6:8] != (['Inspection Type', 'Date Inspection File Closed'] if inspection else ['Order Summary', columns[7]]):
                raise ValueError(columns)
            for i, row in enumerate(rows, 2):
                if not any(row):
                    continue
                values = dict(zip(columns, row))
                key = clean(values['DWS #'])
                if not re.fullmatch(r'\d{9}', key):
                    raise ValueError(f'Unexpected DWS number {key}')
                label = clean(values['DWS Name'])
                entry = group(sites, key, label, clean(values.get('Municipality Name')))
                event = dict(year=year, row=i, kind=kind, name=label, category=clean(values['DWS Category']))
                if inspection:
                    event.update(type=clean(row[6]), date=day(row[7]), rating=rating(row[8]),
                                 deficiencies=int(row[9]) if clean(row[9]) else None)
                else:
                    event.update(type=clean(row[7]), date=day(row[10]), status=clean(row[8]), summary=clean(row[6]))
                entry['records'].append(event)
            book.close()
    if len(files) != 2 * (END-2016+1):
        raise ValueError('Missing Ontario fiscal years')
    return {'sites': sites, 'files': files, 'start': 2016, 'end': END}


def reports(cache):
    sites, files = {}, {}
    for r in sorted(resources(cache, 'env.json', ECR), key=lambda r: r['name']):
        year = int(r['name'][:4])
        if not 2017 <= year <= END:
            continue
        url = r['url'].replace('http://', 'https://')
        if r['format'] == 'ZIP':
            payload = fetch(cache / f'ecr{year}.zip', url)
            z = ZipFile(io.BytesIO(payload))
            csvs = [(p, z.read(p)) for p in z.namelist() if p.lower().endswith('.csv')]
        else:
            payload = fetch(cache / f"ecr{year}{r['name'][5]}.csv", url)
            csvs = [(url.split('/')[-1], payload)]
        for name, data in csvs:
            kind = next(v for v in MEDIA.values() if v in name.lower())
            file_key = f'{year}-{kind}'
            if file_key in files:
                raise ValueError(f'Multiple files for {file_key}')
            files[file_key] = source(r, name, payload)
            try:
                text = data.decode('utf-8-sig')
            except UnicodeDecodeError:
                text = data.decode('cp1252')
            rows = csv.reader(io.StringIO(text))
            header = [clean(h).lower() for h in next(rows)]
            if header[1:4] != ['site name', 'site address', 'site municipality'] or header[16:18] != ['facility action', 'ministry action']:
                raise ValueError(header)
            for i, raw in enumerate(rows, 2):
                row = list(map(clean, raw))
                if not any(row) or any(s.startswith('This data is provided for information') for s in row):
                    continue
                name, addr, place = row[1:4]
                if not (name and addr and place and row[6]):
                    raise ValueError((file_key, i, name, addr, place))
                identity = '|'.join([name, addr, place]).casefold()
                key = hashlib.sha256(identity.encode()).hexdigest()[:14]
                site = group(sites, key, name, place)
                site['address'] = addr
                site['records'].append(dict(year=year, row=i, kind=kind, sector=row[header.index('sector')],
                                            substance=row[6], type=row[7], date=day(row[8]), end=day(row[9]),
                                            count=int(row[13]), action=row[16], ministry=row[17]))
    if len(files) != 3 * (END-2017+1):
        raise ValueError('Missing environmental reports')
    return {'sites': sites, 'files': files, 'start': 2017, 'end': END}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path, help='Local temporary download directory outside web/')
    args = parser.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    collections = {'reports': reports(args.cache), 'water': water(args.cache)}
    OUT.mkdir(exist_ok=True)
    for name, data in collections.items():
        sites = data['sites']
        total = sum(len(site['records']) for site in sites.values())
        if total < (10000 if name == 'water' else 8000):
            raise ValueError('Suspiciously few records')
        print(name, len(sites), 'sites', total, 'records')
        (OUT / (name + '.json')).write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
