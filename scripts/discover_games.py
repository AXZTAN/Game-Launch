
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_FILE = ROOT / "data" / "games.json"

CLIENT_ID = os.environ.get("TWITCH_CLIENT_ID")
CLIENT_SECRET = os.environ.get("TWITCH_CLIENT_SECRET")

PAGE_SIZE = 500
MAX_RELEASE_RECORDS = 500

def api_request(url, data=None, headers=None):
    request = urllib.request.Request(
        url,
        data=data,
        headers=headers or {},
        method="POST" if data is not None else "GET",
    )

    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        details = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(
            f"IGDB request failed ({error.code}): {details[:500]}"
        ) from error


def get_token():
    payload = urllib.parse.urlencode({
        "client_id": CLIENT_ID,
        "client_secret": CLIENT_SECRET,
        "grant_type": "client_credentials",
    }).encode()

    result = api_request(
        "https://id.twitch.tv/oauth2/token",
        data=payload,
        headers={
            "Content-Type": "application/x-www-form-urlencoded"
        },
    )

    return result["access_token"]


def igdb(endpoint, query, token):
    return api_request(
        f"https://api.igdb.com/v4/{endpoint}",
        data=query.encode("utf-8"),
        headers={
            "Client-ID": CLIENT_ID,
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "Content-Type": "text/plain",
        },
    )


def clean_name(value):
    return re.sub(r"[^a-z0-9]", "", value.lower())


def slugify(value):
    value = value.lower()
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return value.strip("-")


def names(items):
    return [
        item["name"]
        for item in items or []
        if isinstance(item, dict) and item.get("name")
    ]


def company_names(companies, role):
    result = []

    for item in companies or []:
        if not isinstance(item, dict):
            continue

        if item.get(role):
            company = item.get("company", {})
            if isinstance(company, dict) and company.get("name"):
                result.append(company["name"])

    return list(dict.fromkeys(result))



def map_release_status(status):
    if not isinstance(status, dict):
        return "estimated"

    name = status.get("name", "").strip().lower()

    if any(word in name for word in ("rumored", "rumoured", "tbd", "cancelled", "canceled")):
        return "unverified"

    if "confirmed" in name:
        return "confirmed"

    if "estimated" in name or "tentative" in name:
        return "estimated"

    # IGDB supplied a future release date, but did not
    # explicitly identify its certainty.
    return "estimated"



def fetch_release_records(token):
    now = int(datetime.now(timezone.utc).timestamp())
    records = []

    query = """
        fields
            date,
            human,
            status.name,
            platform.name,
            game.id,
            game.name,
            game.slug,
            game.first_release_date,
            game.version_parent,
            game.platforms.name,
            game.genres.name,
            game.cover.image_id,
            game.involved_companies.developer,
            game.involved_companies.publisher,
            game.involved_companies.company.name;
        where date > %s;
        sort date asc;
        limit %s;
    """ % (now, PAGE_SIZE)

    results = igdb("release_dates", query, token)
    records.extend(results)

    return records[:MAX_RELEASE_RECORDS]


def build_catalogue(records, existing_games):
    existing_by_igdb = {
        str(game["igdb_id"]): game
        for game in existing_games
        if game.get("igdb_id") is not None
    }

    existing_by_name = {
        clean_name(game.get("title", "")): game
        for game in existing_games
        if game.get("title")
    }

    discovered = {}

    for record in records:
        game = record.get("game")

        if not isinstance(game, dict):
            continue

        game_id = game.get("id")
        title = game.get("name")

        if not game_id or not title:
            continue

        # Exclude editions and alternate versions.
        if game.get("version_parent"):
            continue

        # Keep the earliest upcoming release date for each game.
        if game_id not in discovered:
            date_value = record.get("date")

            if not date_value:
                continue

            release_date = datetime.fromtimestamp(
                date_value, timezone.utc
            ).strftime("%Y-%m-%d")

            platforms = names(game.get("platforms"))
            genres = names(game.get("genres"))
            cover = game.get("cover") or {}

            image_id = (
                cover.get("image_id")
                if isinstance(cover, dict)
                else None
            )

            artwork = (
                f"https://images.igdb.com/igdb/image/upload/"
                f"t_cover_big/{image_id}.jpg"
                if image_id else None
            )

            discovered[game_id] = {
                "igdb_id": game_id,
                "title": title,
                "release_date": release_date,
                "release_date_status": map_release_status(
                    record.get("status")
                ),
                "platforms": platforms,
                "genres": genres,
                "developer": ", ".join(
                    company_names(
                        game.get("involved_companies"), "developer"
                    )
                ),
                "publisher": ", ".join(
                    company_names(
                        game.get("involved_companies"), "publisher"
                    )
                ),
                "artwork": artwork,
                "source": "IGDB",
                "popularity_score": None,
                "popularity_rank": None,
                "popularity_status": "unranked",
                "popularity_signals": {},
                "popularity_signal_count": 0,
                "status": "upcoming",
            }

        # Add additional platforms from other release-date records.
        platform = record.get("platform", {})

        if isinstance(platform, dict) and platform.get("name"):
            platform_name = platform["name"]

            if platform_name not in discovered[game_id]["platforms"]:
                discovered[game_id]["platforms"].append(platform_name)

    added = 0
    updated = 0

    for game_id, fresh in discovered.items():
        existing = (
            existing_by_igdb.get(str(game_id))
            or existing_by_name.get(clean_name(fresh["title"]))
        )

        if existing:
            # Preserve existing manual information when IGDB lacks a value.
            for key in (
                "release_date",
                "release_date_status",
                "platforms",
                "genres",
                "developer",
                "publisher",
                "artwork",
            ):
                value = fresh.get(key)

                if value:
                    existing[key] = value

            existing["igdb_id"] = game_id
            existing["source"] = "IGDB"
            updated += 1
        else:
            fresh["id"] = (
                slugify(fresh["title"]) or f"game-{game_id}"
            ) + f"-{game_id}"

            existing_games.append(fresh)
            added += 1

    return added, updated


def main():
    if not CLIENT_ID or not CLIENT_SECRET:
        raise RuntimeError("Missing Twitch API credentials.")

    with DATA_FILE.open("r", encoding="utf-8") as file:
        data = json.load(file)

    games = data.setdefault("games", [])

    print("Authenticating with IGDB...")
    token = get_token()

    print("Fetching upcoming release records...")
    records = fetch_release_records(token)

    print(f"Retrieved {len(records)} release records.")

    added, updated = build_catalogue(records, games)

    data.setdefault("metadata", {})
    data["metadata"]["last_updated"] = (
        datetime.now(timezone.utc).isoformat()
    )
    data["metadata"]["discovery_source"] = "IGDB"
    data["metadata"]["discovery_records"] = len(records)
    data["metadata"]["discovered_games"] = len(games)

    with DATA_FILE.open("w", encoding="utf-8") as file:
        json.dump(data, file, indent=2, ensure_ascii=False)
        file.write("\n")

    print(f"New games added: {added}")
    print(f"Existing games refreshed: {updated}")
    print(f"Total catalogue size: {len(games)}")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Discovery failed: {error}", file=sys.stderr)
        sys.exit(1)
