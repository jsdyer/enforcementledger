import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from lab import FIELDS, WEB, columns, identity, select
from lab_verify import verify


class LabTests(unittest.TestCase):
    def setUp(self):
        self.row = [260090363, 'Toronto', '2025-03-31', 'Distributed Drinking Water',
                    'Distribution A', 'Lead', 0.05, 'UG/L', '.01 MG/L', 'N', 25962029, '<MDL']
        self.sites = {'260090363': {}}

    def read(self):
        return select(self.row, self.sites, 2024)

    def test_named_headers_only(self):
        reversed_fields = [x.lower() for x in reversed(FIELDS)]
        self.assertEqual(columns(['ignored', *reversed_fields]), list(range(len(FIELDS), 0, -1)))
        for bad in [FIELDS[:-1], (*FIELDS, 'DWS #')]:
            with self.assertRaises(ValueError):
                columns(bad)

    def test_stable_join_and_qualifiers(self):
        keep = self.read()
        self.assertEqual(keep[0], '260090363')
        self.assertEqual(keep[6:], ('0.05', '.01 MG/L', 'N', '25962029', '<MDL'))
        self.row[0] = '260090364'
        self.assertEqual(self.read(), 'noHistory')  # same name, different ID
        self.row[0] = '260090363'
        self.row[1] = 'Toronto Distribution System'
        self.row[4] = 'Revised location label'
        self.row[9] = 'No'
        self.assertEqual(identity(self.read()), identity(keep))
        self.row[6] = None
        self.row[-1] = 'NDQU'
        self.assertNotEqual(identity(self.read()), identity(keep))
        self.assertEqual(self.read()[6], '')

    def test_reject_incompatible_readings(self):
        for index, value in [(2,'2025-04-01'), (2,'2024-03-31'), (4,''), (6,'bad'),
                             (7,'MG/L'), (9,'?'), (10,None), (11,'ND?')]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                row = self.row.copy()
                row[index] = value
                select(row, self.sites, 2024)
        self.row[3] = 'RAW GROUND WATER'
        self.assertEqual(self.read(), 'otherType')
        self.row[3] = 'PLUMBING DRINKING WATER'
        self.assertEqual(self.read(), 'otherType')
        self.row[5] = 'Nitrate (as nitrogen)'
        self.assertEqual(self.read(), 'otherTest')

    def test_entire_edition(self):
        verify(WEB, deep=True)
        meta = json.loads((WEB / 'lab/index.json').read_text())
        self.assertEqual(meta['years']['2022']['files'][1]['repeated'], 2111)
        self.assertEqual(meta['years']['2022']['files'][1]['kept'], 0)
        self.assertEqual(meta['count'], 206776)
        self.assertEqual(meta['sites']['260090363'][1], 1082)

    def test_corrupted_shard_aborts_build(self):
        with patch.object(Path, 'read_bytes', return_value=b'{}'):
            with self.assertRaisesRegex(ValueError, 'checksum'):
                verify(WEB)
