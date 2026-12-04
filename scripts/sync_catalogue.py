#!/usr/bin/env python3
"""Refresh Game Launch's static catalogue using IGDB.

Credentials are supplied only by GitHub Actions secrets:
TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET.
"""
from __future__ import annotations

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
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DATA_FILE = ROOT / "data" / "games.json"

CLIENT_ID = os.environ.get("TWITCH_CLIENT_ID", "").strip()
CLIENT_SECRET = os.environ.get("TWITCH_CLIENT_SECRET", "").strip()

PAGE_SIZE = 500
MAX_RELEASE_RECORDS = 5000
GAME_ID_CHUNK = 250

# These are Game Launch's initial weights, not an official IGDB formula.
WEIGHTS = {
    "igdb_visits": 0.40,
    "igdb_want_to_play": 0.25,
    "steam_wishlisted_upcoming": 0.25,
    "steam_global_top_sellers": 0.10,
}
TYPE_ALIASES = {
    "igdb_visits": ("igdb visits", "visits"),
    "igdb_want_to_play": ("igdb want to play", "want to play"),
    "steam_wishlisted_upcoming": (
        "steam wishlist",
        "steam wishlists",
        "most wishlisted upcoming",
        "most wishlisted",
    ),
    "steam_global_top_sellers": (
        "steam global top sellers",
        "global top sellers",
    ),
}


# IGDB enforces request-rate limits. Space out every API request and retry
# transient rate-limit/server responses instead of failing the whole update.
IGDB_MIN_INTERVAL_SECONDS = 0.45
MAX_HTTP_ATTEMPTS = 6
_last_igdb_request_at = 0.0


def _wait_for_igdb_slot(url: str) -> None:
    global _last_igdb_request_at
    if "api.igdb.com" not in url:
        return
    now = time.monotonic()
    wait = IGDB_MIN_INTERVAL_SECONDS - (now - _last_igdb_request_at)
    if wait > 0:
        time.sleep(wait)
    _last_igdb_request_at = time.monotonic()


def http_json(url: str, data: bytes | None = None,
              headers: dict[str, str] | None = None) -> Any:
    request = urllib.request.Request(
        url,
        data=data,
        headers=headers or {},
        method="POST" if data is not None else "GET",
    )
    for attempt in range(MAX_HTTP_ATTEMPTS):
        _wait_for_igdb_slot(url)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            retryable = exc.code == 429 or exc.code in (500, 502, 503, 504)
            if retryable and attempt < MAX_HTTP_ATTEMPTS - 1:
                retry_after = exc.headers.get("Retry-After")
                try:
                    delay = float(retry_after) if retry_after else 2 ** (attempt + 1)
                except (TypeError, ValueError):
                    delay = 2 ** (attempt + 1)
                delay = min(max(delay, 1.0), 60.0)
                print(
                    f"API returned HTTP {exc.code}; retrying in "
                    f"{delay:.1f}s (attempt {attempt + 2}/{MAX_HTTP_ATTEMPTS})."
                )
                time.sleep(delay)
                continue
            raise RuntimeError(
                f"API request failed ({exc.code}): {detail[:600]}"
            ) from exc
        except urllib.error.URLError as exc:
            if attempt < MAX_HTTP_ATTEMPTS - 1:
                delay = min(2 ** (attempt + 1), 30)
                print(
                    f"Network request failed; retrying in {delay}s "
                    f"(attempt {attempt + 2}/{MAX_HTTP_ATTEMPTS})."
                )
                time.sleep(delay)
                continue
            raise RuntimeError(f"Network request failed: {exc}") from exc
    raise RuntimeError("API request exhausted retry attempts.")


def get_access_token() -> str:
    if not CLIENT_ID or not CLIENT_SECRET:
        raise RuntimeError(
            "Missing TWITCH_CLIENT_ID or TWITCH_CLIENT_SECRET. "
            "Add both as GitHub Actions repository secrets."
        )
    body = urllib.parse.urlencode({
        "client_id": CLIENT_ID,
        "client_secret": CLIENT_SECRET,
        "grant_type": "client_credentials",
    }).encode()
    result = http_json(
        "https://id.twitch.tv/oauth2/token",
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    token = result.get("access_token")
    if not token:
        raise RuntimeError("Twitch did not return an access token.")
    return token


def igdb(endpoint: str, query: str, token: str) -> list[dict[str, Any]]:
    result = http_json(
        f"https://api.igdb.com/v4/{endpoint}",
        data=query.encode("utf-8"),
        headers={
            "Client-ID": CLIENT_ID,
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "Content-Type": "text/plain",
        },
    )
    if not isinstance(result, list):
        raise RuntimeError(f"Unexpected IGDB response for {endpoint}.")
    return result


def clean_name(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.casefold())


def slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.casefold()).strip("-")


def named_values(items: Any) -> list[str]:
    if not isinstance(items, list):
        return []
    return list(dict.fromkeys(
        item["name"] for item in items
        if isinstance(item, dict) and item.get("name")
    ))


def company_values(companies: Any, role: str) -> str:
    found = []
    if isinstance(companies, list):
        for item in companies:
            if not isinstance(item, dict) or not item.get(role):
                continue
            company = item.get("company")
            if isinstance(company, dict) and company.get("name"):
                found.append(company["name"])
    return ", ".join(dict.fromkeys(found))


def release_status(status: Any) -> str:
    if not isinstance(status, dict):
        return "unverified"
    name = str(status.get("name", "")).strip().casefold()
    if name in {"confirmed", "release date confirmed", "officially confirmed"}:
        return "confirmed"
    if name in {"estimated", "tentative"}:
        return "estimated"
    return "unverified"


def fetch_upcoming_release_records(token: str) -> list[dict[str, Any]]:
    """Fetch future release records in bounded pages, oldest first."""
    now = int(datetime.now(timezone.utc).timestamp())
    records: list[dict[str, Any]] = []

    fields = (
        "date,human,status.name,platform.name,"
        "game.id,game.name,game.slug,game.first_release_date,"
        "game.version_parent,game.game_status.status,game.platforms.name,game.genres.name,"
        "game.cover.image_id,game.websites.url,"
        "game.involved_companies.developer,"
        "game.involved_companies.publisher,"
        "game.involved_companies.company.name"
    )

    for offset in range(0, MAX_RELEASE_RECORDS, PAGE_SIZE):
        query = (
            f"fields {fields}; "
            f"where date > {now}; "
            "sort date asc; "
            f"limit {PAGE_SIZE}; offset {offset};"
        )
        page = igdb("release_dates", query, token)
        if not page:
            break
        records.extend(page)
        print(f"Fetched {len(records)} future release records...")
        if len(page) < PAGE_SIZE:
            break
        time.sleep(0.25)

    return records[:MAX_RELEASE_RECORDS]


def date_precision(record):
    human = str(record.get("human") or "").strip()
    if re.fullmatch(r"[A-Za-z]{3,9} \d{1,2},? \d{4}|\d{1,2} [A-Za-z]{3,9} \d{4}|\d{4}-\d{2}-\d{2}", human):
        return "day"
    if re.fullmatch(r"[A-Za-z]{3,9} \d{4}", human):
        return "month"
    if re.fullmatch(r"Q[1-4] \d{4}", human, re.I):
        return "quarter"
    if re.fullmatch(r"\d{4}", human):
        return "year"
    return "unknown"


def lifecycle_status(info, today=None):
    """Use original launch, not a later platform release, for eligibility."""
    today = today or datetime.now(timezone.utc).date()
    status = info.get("game_status") or {}
    name = str(status.get("status", status.get("name", "")) if isinstance(status, dict) else "").casefold()
    if "cancel" in name:
        return "cancelled"
    if "rumor" in name or "rumour" in name:
        return "excluded"
    if "released" == name.strip() or "early access" in name or "offline" in name or "delisted" in name:
        return "released"
    first = info.get("first_release_date")
    if first and datetime.fromtimestamp(first, timezone.utc).date() < today:
        return "released"
    if "postpon" in name:
        return "postponed"
    return "upcoming"


def clear_release_evidence(game):
    for field in ("release_date_verified_at", "release_date_platform",
                  "release_date_source", "release_date_source_url"):
        game.pop(field, None)


def refresh_lifecycle(game, info, today=None):
    today = today or datetime.now(timezone.utc).date()
    status = lifecycle_status(info, today)
    first = info.get("first_release_date")
    game["first_release_date"] = datetime.fromtimestamp(first, timezone.utc).date().isoformat() if first else None
    game["status"] = status
    if status == "postponed" or (status == "upcoming" and (game.get("release_date") or "9999") < today.isoformat()):
        game.update(release_date=None, release_date_status="unverified", release_date_precision="unknown", release_date_label="")
        clear_release_evidence(game)
    if status in ("released", "cancelled", "excluded"):
        game.update(popularity_score=None, popularity_rank=None, popularity_status="unranked", popularity_signals={}, popularity_signal_count=0)


def store_urls(websites: Any) -> list[str]:
    hosts = {
        "store.steampowered.com", "www.gog.com", "store.epicgames.com",
        "www.nintendo.com", "store.playstation.com", "www.xbox.com",
    }
    links = []
    for website in websites if isinstance(websites, list) else []:
        url = website.get("url") if isinstance(website, dict) else None
        if not isinstance(url, str):
            continue
        try:
            parsed = urllib.parse.urlsplit(url)
        except ValueError:
            continue
        if parsed.scheme == "https" and parsed.netloc.lower() in hosts:
            links.append(urllib.parse.urlunsplit(("https", parsed.netloc, parsed.path, "", "")))
    return list(dict.fromkeys(links))


def make_game_record(record: dict[str, Any]) -> dict[str, Any] | None:
    game = record.get("game")
    if not isinstance(game, dict):
        return None

    game_id = game.get("id")
    title = game.get("name")
    release_timestamp = record.get("date")
    if game_id is None or not title or not release_timestamp:
        return None

    # Ignore ports/editions of games that originally launched in the past.
    first_release = game.get("first_release_date")
    now = int(datetime.now(timezone.utc).timestamp())
    if lifecycle_status(game) in ("released", "cancelled", "excluded") or game.get("version_parent"):
        return None

    release_day = datetime.fromtimestamp(
        int(release_timestamp), timezone.utc
    ).strftime("%Y-%m-%d")

    cover = game.get("cover")
    image_id = cover.get("image_id") if isinstance(cover, dict) else None
    cover_url = (
        f"https://images.igdb.com/igdb/image/upload/t_cover_big/{image_id}.jpg"
        if image_id else None
    )

    platforms = named_values(game.get("platforms"))
    platform = record.get("platform")
    if isinstance(platform, dict) and platform.get("name"):
        platforms.append(platform["name"])

    return {
        "id": f"{slugify(title) or 'game'}-{game_id}",
        "igdb_id": game_id,
        "title": title,
        "release_date": release_day,
        "release_date_status": release_status(record.get("status")),
        "release_date_precision": date_precision(record),
        "release_date_label": record.get("human") or "",
        "platforms": list(dict.fromkeys(platforms)),
        "platform_releases": [{
            "platform": "PC" if platform["name"] == "PC (Microsoft Windows)" else platform["name"],
            "date": release_day,
            "precision": date_precision(record), "label": record.get("human") or "",
            "confidence": release_status(record.get("status")), "source": "IGDB",
        }] if isinstance(platform, dict) and platform.get("name") else [],
        "genre": named_values(game.get("genres")),
        "release_type": "Game",
        "developer": company_values(
            game.get("involved_companies"), "developer"
        ),
        "publisher": company_values(
            game.get("involved_companies"), "publisher"
        ),
        "description": "",
        "cover_image": cover_url,
        "store_links": store_urls(game.get("websites")),
        "source": "IGDB",
        "status": lifecycle_status(game),
        "popularity_score": None,
        "popularity_rank": None,
        "popularity_status": "unranked",
        "popularity_signals": {},
        "popularity_signal_count": 0,
    }


def merge_platform_releases(old, fresh):
    records = {item["platform"]: item for item in old}
    for item in fresh:
        current = records.get(item["platform"])
        if current and current.get("source_url") and current["date"] == item["date"]:
            continue
        records[item["platform"]] = item
    return list(records.values())


def merge_catalogue(records: list[dict[str, Any]],
                    existing_games: list[dict[str, Any]]) -> tuple[int, int]:
    by_igdb = {
        str(game["igdb_id"]): game
        for game in existing_games
        if game.get("igdb_id") is not None
    }
    by_name = {
        clean_name(str(game.get("title", ""))): game
        for game in existing_games if game.get("title")
    }

    discovered: dict[int, dict[str, Any]] = {}
    for raw in records:
        fresh = make_game_record(raw)
        if not fresh:
            continue
        game_id = int(fresh["igdb_id"])
        current = discovered.get(game_id)
        if current is None:
            discovered[game_id] = fresh
        else:
            # Merge platforms across platform-specific release records.
            current["platforms"] = list(dict.fromkeys(
                current["platforms"] + fresh["platforms"]
            ))
            earlier = {item["platform"]: item for item in current["platform_releases"]}
            for item in fresh["platform_releases"]:
                previous = earlier.get(item["platform"])
                if previous is None or item["date"] < previous["date"]:
                    earlier[item["platform"]] = item
            current["platform_releases"] = list(earlier.values())
            # Earliest future date is retained because records are sorted.
            if fresh["release_date"] < current["release_date"]:
                current["release_date"] = fresh["release_date"]
                current["release_date_status"] = fresh["release_date_status"]
                current["release_date_precision"] = fresh["release_date_precision"]
                current["release_date_label"] = fresh["release_date_label"]

    added = 0
    updated = 0
    for game_id, fresh in discovered.items():
        existing = by_igdb.get(str(game_id)) or by_name.get(
            clean_name(fresh["title"])
        )
        if existing is None:
            existing_games.append(fresh)
            by_igdb[str(game_id)] = fresh
            by_name[clean_name(fresh["title"])] = fresh
            added += 1
            continue

        if existing.get("release_date_source_url"):
            same_date = (fresh["release_date"] == existing.get("release_date")
                         and fresh["release_date_precision"] == "day"
                         and fresh["release_date_status"] != "estimated")
            if same_date:
                fresh["release_date_status"] = "confirmed"
            else:
                clear_release_evidence(existing)

        # Keep hand-authored content; refresh factual fields when IGDB has data.
        for key in (
            "release_date", "release_date_status", "release_date_precision", "release_date_label", "platforms", "genre",
            "developer", "publisher", "cover_image",
        ):
            value = fresh.get(key)
            if value or key == "release_date_label":
                if key == "platforms":
                    existing[key] = list(dict.fromkeys(
                        (existing.get(key) or []) + value
                    ))
                elif key == "genre":
                    existing[key] = value
                else:
                    existing[key] = value

        if fresh["store_links"]:
            existing_links = existing.get("store_links") or []
            existing["store_links"] = existing_links + [
                link for link in fresh["store_links"] if link not in existing_links
            ]
        existing["platform_releases"] = merge_platform_releases(
            existing.get("platform_releases") or [], fresh["platform_releases"]
        )
        existing["igdb_id"] = game_id
        existing["source"] = "IGDB"
        if existing.get("status") == "preview":
            existing["status"] = "upcoming"
        updated += 1

    return added, updated


def resolve_popularity_types(types: list[dict[str, Any]]) -> dict[str, int]:
    resolved: dict[str, int] = {}
    for signal, aliases in TYPE_ALIASES.items():
        for item in types:
            name = str(item.get("name", "")).strip().casefold()
            if any(alias in name for alias in aliases):
                if item.get("id") is not None:
                    resolved[signal] = int(item["id"])
                    break
    return resolved


def fetch_popularity_signals(game_ids: list[int], signal_types: dict[str, int],
                             token: str) -> dict[str, dict[int, float]]:
    values: dict[str, dict[int, float]] = {key: {} for key in WEIGHTS}
    for start in range(0, len(game_ids), GAME_ID_CHUNK):
        chunk = game_ids[start:start + GAME_ID_CHUNK]
        ids = ",".join(str(value) for value in chunk)
        for signal, type_id in signal_types.items():
            query = (
                "fields game_id,value,popularity_type;"
                f"where game_id = ({ids}) & popularity_type = {type_id}; "
                "limit 500;"
            )
            for item in igdb("popularity_primitives", query, token):
                game_id = item.get("game_id")
                value = item.get("value")
                if game_id is not None and value is not None:
                    values[signal][int(game_id)] = float(value)
        time.sleep(0.2)
    return values


def percentile_scores(values: dict[int, float]) -> dict[int, float]:
    """Map each signal to catalogue-relative percentile scores from 0–100."""
    if not values:
        return {}
    ordered = sorted(values.values())
    count = len(ordered)
    output = {}
    for game_id, value in values.items():
        below = sum(candidate < value for candidate in ordered)
        equal = sum(candidate == value for candidate in ordered)
        output[game_id] = 100.0 * (below + equal / 2) / count
    return output


def update_popularity(games: list[dict[str, Any]], token: str) -> tuple[int, int]:
    game_ids = sorted({
        int(game["igdb_id"])
        for game in games
        if game.get("igdb_id") is not None
    })
    if not game_ids:
        print("No IGDB IDs available; popularity will remain unranked.")
        return 0, len(games)

    types = igdb("popularity_types", "fields id,name; limit 500;", token)
    signal_types = resolve_popularity_types(types)
    missing = sorted(set(WEIGHTS) - set(signal_types))
    if missing:
        print("Popularity types not available from IGDB: " + ", ".join(missing))

    raw = fetch_popularity_signals(game_ids, signal_types, token)
    normalized = {
        signal: percentile_scores(signal_values)
        for signal, signal_values in raw.items()
    }
    by_id = {
        int(game["igdb_id"]): game
        for game in games if game.get("igdb_id") is not None
    }

    ranked: list[dict[str, Any]] = []
    for game_id, game in by_id.items():
        signal_values: dict[str, float] = {}
        weighted: list[tuple[float, float]] = []

        for signal, weight in WEIGHTS.items():
            value = raw.get(signal, {}).get(game_id)
            score = normalized.get(signal, {}).get(game_id)
            if value is not None and score is not None:
                signal_values[signal] = value
                weighted.append((score, weight))

        game["popularity_signals"] = signal_values
        game["popularity_signal_count"] = len(weighted)
        game["popularity_rank"] = None

        if len(weighted) >= 2:
            total_weight = sum(weight for _, weight in weighted)
            score = sum(value * weight for value, weight in weighted) / total_weight
            game["popularity_score"] = round(score, 1)
            game["popularity_status"] = "ranked"
            ranked.append(game)
        else:
            game["popularity_score"] = None
            game["popularity_status"] = "unranked"

    ranked.sort(
        key=lambda item: (
            -(item["popularity_score"] or 0),
            str(item.get("title", "")).casefold(),
        )
    )
    for rank, game in enumerate(ranked, 1):
        game["popularity_rank"] = rank

    return len(ranked), len(games) - len(ranked)


def main() -> None:
    if not DATA_FILE.exists():
        raise RuntimeError(f"Catalogue not found: {DATA_FILE}")

    with DATA_FILE.open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    games = data.get("games")
    if not isinstance(games, list):
        raise RuntimeError("data/games.json must contain a games array.")

    print("Authenticating with Twitch...")
    token = get_access_token()
    print("Authenticated. Discovering future IGDB releases...")
    release_records = fetch_upcoming_release_records(token)
    added, updated = merge_catalogue(release_records, games)
    print(
        f"Release records: {len(release_records)} | "
        f"New games: {added} | Existing games refreshed: {updated}"
    )

    # Refresh missing artwork and original release information in batches.
    ids = sorted({int(g["igdb_id"]) for g in games if g.get("igdb_id")})
    by_id = {int(g["igdb_id"]): g for g in games if g.get("igdb_id")}
    today = datetime.now(timezone.utc).date().isoformat()
    for start in range(0, len(ids), 250):
        chunk = ",".join(map(str, ids[start:start+250]))
        for info in igdb("games", f"fields id,cover.image_id,summary,first_release_date,game_status.status,version_parent; where id = ({chunk}); limit 500;", token):
            g = by_id[info["id"]]
            cover = info.get("cover") or {}
            if isinstance(cover, dict) and cover.get("image_id"):
                g["cover_image"] = f'https://images.igdb.com/igdb/image/upload/t_cover_big/{cover["image_id"]}.jpg'
            if info.get("summary"):
                g["description"] = info["summary"]
            refresh_lifecycle(g, info)
            if info.get("version_parent"):
                g["status"] = "excluded"
    eligible = [g for g in games if g.get("status") in ("upcoming", "postponed", "preview")]
    print(f"Excluded from upcoming: {len(games) - len(eligible)}")
    print("Calculating catalogue-relative popularity...")
    ranked, unranked = update_popularity(eligible, token)

    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    metadata = data.setdefault("metadata", {})
    metadata["last_updated"] = now
    metadata["discovery_source"] = "IGDB"
    metadata["discovery_records"] = len(release_records)
    metadata["catalogue_size"] = len(games)
    metadata["ranked_games"] = ranked
    metadata["unranked_games"] = unranked
    metadata["popularity_source"] = "IGDB popularity primitives"
    metadata["popularity_method"] = (
        "Weighted catalogue-relative percentiles; minimum two signals"
    )
    metadata["data_type"] = "mixed"
    metadata["notice"] = (
        "Catalogue information is refreshed from IGDB where available. "
        "Popularity scores compare games in this catalogue and are not "
        "official IGDB PopScore values."
    )

    temporary = DATA_FILE.with_suffix(".json.tmp")
    with temporary.open("w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    temporary.replace(DATA_FILE)

    print(
        f"Finished. Catalogue: {len(games)} | "
        f"Ranked: {ranked} | Unranked: {unranked}"
    )


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Catalogue update failed: {exc}", file=sys.stderr)
        sys.exit(1)
