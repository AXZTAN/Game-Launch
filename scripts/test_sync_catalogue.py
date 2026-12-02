import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("sync_catalogue.py")
SPEC = importlib.util.spec_from_file_location("sync_catalogue", SCRIPT)
sync = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sync)


class CatalogueTests(unittest.TestCase):
    def test_old_original_release_excludes_future_port(self):
        game = {"release_date": "2030-01-01", "release_date_status": "unverified", "popularity_score": 99}
        sync.refresh_lifecycle(game, {"first_release_date": 1577836800})
        self.assertEqual(game["status"], "released")
        self.assertIsNone(game["popularity_score"])

    def test_cancelled_and_postponed(self):
        for name, expected in [("Cancelled", "cancelled"), ("Postponed", "postponed"), ("Early Access", "released")]:
            game = {"release_date": "2030-01-01"}
            sync.refresh_lifecycle(game, {"game_status": {"status": name}})
            self.assertEqual(game["status"], expected)
            if expected == "postponed":
                self.assertIsNone(game["release_date"])

    def test_percentiles_are_comparable(self):
        result = sync.percentile_scores({1: 10.0, 2: 20.0, 3: 30.0})
        self.assertLess(result[1], result[2])
        self.assertLess(result[2], result[3])
        self.assertTrue(all(0 <= score <= 100 for score in result.values()))

    def test_release_record_matches_frontend_schema(self):
        record = {
            "date": 1893456000,
            "status": {"name": "Confirmed"},
            "platform": {"name": "PC"},
            "game": {
                "id": 123,
                "name": "Example Game",
                "first_release_date": 1893456000,
                "platforms": [{"name": "PC"}],
                "genres": [{"name": "Action"}],
                "cover": {"image_id": "cover123"},
                "involved_companies": [
                    {
                        "developer": True,
                        "publisher": True,
                        "company": {"name": "Example Studio"},
                    }
                ],
            },
        }
        game = sync.make_game_record(record)
        self.assertEqual(game["genre"], ["Action"])
        self.assertIn("cover_image", game)
        self.assertNotIn("genres", game)
        self.assertNotIn("artwork", game)
        self.assertEqual(game["release_date_status"], "confirmed")

    def test_merge_updates_existing_without_duplicate(self):
        existing = [{
            "id": "example-game",
            "title": "Example Game",
            "igdb_id": 123,
            "genre": ["RPG"],
            "platforms": ["PC"],
            "description": "Hand-written description",
            "status": "preview",
        }]
        raw = {
            "date": 1893456000,
            "status": {"name": "Confirmed"},
            "platform": {"name": "PlayStation 5"},
            "game": {
                "id": 123,
                "name": "Example Game",
                "first_release_date": 1893456000,
                "platforms": [{"name": "PC"}],
                "genres": [{"name": "Action"}],
                "involved_companies": [],
            },
        }
        added, updated = sync.merge_catalogue([raw], existing)
        self.assertEqual(added, 0)
        self.assertEqual(updated, 1)
        self.assertEqual(len(existing), 1)
        self.assertEqual(existing[0]["description"], "Hand-written description")
        self.assertIn("PlayStation 5", existing[0]["platforms"])
        self.assertEqual(existing[0]["genre"], ["Action"])
        self.assertEqual(existing[0]["status"], "upcoming")

    def test_unverified_status_is_not_promoted_to_confirmed(self):
        self.assertEqual(sync.release_status(None), "unverified")
        self.assertEqual(
            sync.release_status({"name": "TBD"}),
            "unverified",
        )



    def test_igdb_rate_limit_retry_configuration(self):
        self.assertGreaterEqual(sync.IGDB_MIN_INTERVAL_SECONDS, 0.4)
        self.assertGreaterEqual(sync.MAX_HTTP_ATTEMPTS, 5)

    def test_existing_catalogue_uses_frontend_field_names(self):
        data_file = SCRIPT.parents[1] / "data" / "games.json"
        data = __import__("json").loads(data_file.read_text(encoding="utf-8"))
        self.assertIsInstance(data.get("games"), list)
        for game in data["games"]:
            self.assertIn("title", game)
            self.assertIsInstance(game.get("genre", []), list)
            self.assertIsInstance(game.get("platforms", []), list)
            self.assertNotIn("genres", game)
            self.assertNotIn("artwork", game)


if __name__ == "__main__":
    unittest.main()
