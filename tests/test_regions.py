"""Ensure non-AP archives cannot overwrite or prune the AP archive."""
import os
import subprocess
import sys
import textwrap
import unittest

class Tests(unittest.TestCase):
    def test_region_isolation(self):
        code = textwrap.dedent("""
            import os, sqlite3, tempfile
            from pathlib import Path
            from unittest.mock import patch
            import collector as c
            import github_store as g
            region = os.environ['LADDER_REGION']
            assert c.REGION == g.REGION == region
            tag = f'ladder-data-{region.lower()}-s158'
            marker = f'{region.lower()}-standard-ladder-archive:v1'
            assert g.TAG.fullmatch(tag)
            assert g.MARKER == marker
            assert not g.TAG.fullmatch('ladder-data-s158')
            rels = [
                {'tag_name': 'ladder-data-s156', 'body': 'ap-standard-ladder-archive:v1'},
                {'tag_name': 'ladder-data-eu-s156', 'body': 'eu-standard-ladder-archive:v1'},
                {'tag_name': 'ladder-data-us-s156', 'body': 'us-standard-ladder-archive:v1'},
            ]
            assert g.old_release_seasons(rels, (158, 157)) == [
                r for r in rels if r['body'] == marker
            ]
            store = g.GitHubStore('owner/repo', 'fake-token')
            rel = {'tag_name': tag, 'body': marker}
            with patch.object(store, 'request', return_value=rel) as request:
                assert store.release(158) == rel
                assert request.call_args.args[1].endswith('/releases/tags/' + tag)
            data = {
                'region': region, 'seasonId': 158,
                'seasonMetaData': {region: {'standard': {'seasons': [{'season_id': 158}]}}},
                'leaderboard': {'pagination': {'totalSize': 1, 'totalPages': 1},
                                'rows': [{'rank': 1, 'accountid': 'example'}]},
            }
            assert c.parse_page(data, 1, 158, 2000).rows == ((1, 'example'),)
            for missing in (None, "", "   "):
                data['leaderboard']['rows'][0]['accountid'] = missing
                assert c.parse_page(data, 1, 158, 2000).rows == ((1, ''),)
            data['leaderboard']['rows'][0]['accountid'] = 123
            try:
                c.parse_page(data, 1, 158, 2000)
            except c.CaptureError:
                pass
            else:
                raise AssertionError('accepted unexpected name type')
            data['leaderboard']['rows'][0]['accountid'] = 'example'
            data['region'] = 'AP'
            try:
                c.parse_page(data, 1, 158, 2000)
            except c.CaptureError:
                pass
            else:
                raise AssertionError('accepted wrong region')
            snap = c.Snapshot(158, (158, 157), c.utc_now(), c.utc_now(),
                              1, ('example',), 2000, 2)
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / 'archive.sqlite'
                c.save_snapshot(path, snap)
                with sqlite3.connect(path) as db:
                    assert db.execute("SELECT value FROM metadata WHERE key='region'").fetchone()[0] == region
                assert c.read_rows(path) == [(1,'example')]
        """)
        for region in ('EU', 'US'):
            with self.subTest(region=region):
                subprocess.run([sys.executable, '-c', code],
                               env={**os.environ, 'LADDER_REGION': region}, check=True)

if __name__ == '__main__':
    unittest.main()
