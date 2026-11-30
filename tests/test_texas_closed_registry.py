import copy
import importlib.util
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("scratch_tracker_updater", ROOT / "scripts/update_live_content.py")
up = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = up
spec.loader.exec_module(up)

CURRENT_HTML = '<tr><td><a href="details">2755</a></td><td>08/17/26</td><td>$5</td><td></td><td>Houston Texans</td></tr>'
CLOSED_HTML = (
    '<table><tr><td>Azulejos</td><td>2751</td><td>11/18/2026</td><td>05/17/2027</td><td></td></tr>'
    '<tr><td>50X The Cash</td><td>2712</td><td>11/18/2026</td><td>05/17/2027</td><td></td></tr></table>'
)
SOURCE_BY_ID = {item.game_number: item for item in up.SOURCES}


class ClosedRegistryTests(unittest.TestCase):
    def test_current_game_still_has_strict_original_registry_check(self):
        state = up.resolve_registry_state(SOURCE_BY_ID["2755"], CURRENT_HTML, CLOSED_HTML)
        self.assertEqual(state, {"status": "current"})

    def test_closed_games_have_real_dates_and_original_source_link(self):
        for game_id in ("2751", "2712"):
            state = up.resolve_registry_state(SOURCE_BY_ID[game_id], CURRENT_HTML, CLOSED_HTML)
            self.assertEqual(state, {
                "status": "closed",
                "closedOn": "2026-11-18",
                "redeemBy": "2027-05-17",
                "statusSourceUrl": up.CLOSED_GAMES_URL,
            })

    def test_unlisted_game_remains_a_hard_failure(self):
        source = up.Source("2999", "Unverified Ticket", 5, "https://example.invalid/")
        with self.assertRaisesRegex(RuntimeError, "not found exactly once"):
            up.resolve_registry_state(source, CURRENT_HTML, CLOSED_HTML)

    def test_closed_name_mismatch_is_rejected(self):
        bad = CLOSED_HTML.replace("<td>Azulejos</td>", "<td>Wrong Game</td>")
        with self.assertRaisesRegex(RuntimeError, "name mismatch"):
            up.resolve_registry_state(SOURCE_BY_ID["2751"], CURRENT_HTML, bad)

    def test_ambiguous_closed_id_is_rejected(self):
        bad = CLOSED_HTML.replace("</table>", '<tr><td>Azulejos</td><td>2751</td><td>11/18/2026</td><td>05/17/2027</td></tr></table>')
        with self.assertRaisesRegex(RuntimeError, "not found exactly once"):
            up.resolve_registry_state(SOURCE_BY_ID["2751"], CURRENT_HTML, bad)

    def test_invalid_deadline_does_not_pass(self):
        bad = CLOSED_HTML.replace("05/17/2027", "04/17/2026")
        with self.assertRaisesRegex(RuntimeError, "deadline precedes closure"):
            up.resolve_registry_state(SOURCE_BY_ID["2751"], CURRENT_HTML, bad)

    def test_state_change_preserves_existing_histories(self):
        existing = json.loads(up.DATA_PATH.read_text())
        lengths = {gid: len(game["history"]) for gid, game in existing["games"].items()}
        expected = {gid: copy.deepcopy(game["current"]) for gid, game in existing["games"].items()}

        def fetch_page(url):
            if url == up.ALL_GAMES_URL:
                return CURRENT_HTML
            if url == up.CLOSED_GAMES_URL:
                return CLOSED_HTML
            if url in {source.url for source in up.SOURCES}:
                return "<html>fixture detail handled by mocked parser</html>"
            raise AssertionError("Unexpected live request")

        def parse_fixed(source, raw):
            return copy.deepcopy(expected[source.game_number])

        with patch.object(up, "fetch", side_effect=fetch_page), \
             patch.object(up, "parse_source", side_effect=parse_fixed):
            output, changed = up.update_data()
        expected_status_change = any(
            existing["games"][gid].get("status") != output["games"][gid]["status"]
            for gid in existing["games"]
        )
        self.assertEqual(changed, expected_status_change)
        self.assertEqual({gid: len(game["history"]) for gid, game in output["games"].items()}, lengths)
        self.assertEqual(output["games"]["2755"]["status"], "current")
        for gid in ("2751", "2712"):
            self.assertEqual(output["games"][gid]["status"], "closed")
            self.assertEqual(output["games"][gid]["history"], existing["games"][gid]["history"])
            self.assertIn("Sales closed 2026-11-18", up.render_game(output["games"][gid]))
            self.assertIn("last day to redeem 2027-05-17", up.render_game(output["games"][gid]))

    def test_existing_source_signature_unchanged(self):
        sample = json.loads(up.DATA_PATH.read_text())["games"]["2751"]["current"]
        self.assertEqual(up.snapshot_signature(sample), up.snapshot_signature(copy.deepcopy(sample)))


if __name__ == "__main__":
    unittest.main()
