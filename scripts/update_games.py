
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_FILE = ROOT / "data" / "games.json"

CLIENT_ID = os.environ.get("TWITCH_CLIENT_ID")
CLIENT_SECRET = os.environ.get("TWITCH_CLIENT_SECRET")

# Starting weights for Game Launch's hybrid popularity score.
WEIGHTS = {
    "igdb_visits": 0.40,
    "igdb_want_to_play": 0.25,
    "steam_wishlisted_upcoming": 0.25,
    "steam_global_top_sellers": 0.10,
}

TYPE_ALIASES = {
    "igdb_visits": ["visits", "igdb visits"],
    "igdb_want_to_play": ["want to play"],
    "steam_wishlisted_upcoming": [
        "most wishlisted upcoming",
        "most wishlisted",
    ],
    "steam_global_top_sellers": [
        "global top sellers",
        "steam global top sellers",
    ],
}


def request_json(url, data=None, headers=None):
    request = urllib.request.Request(
        url,
        data=data,
        headers=headers or {},
        method="POST" if data is not None else "GET",
    )

    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        details = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(
            f"API request failed ({error.code}): {details[:500]}"
        ) from error


def normalize_name(value):
    return re.sub(r"[^a-z0-9]", "", value.lower())


def get_access_token():
    payload = urllib.parse.urlencode({
        "client_id": CLIENT_ID,
        "client_secret": CLIENT_SECRET,
        "grant_type": "client_credentials",
    }).encode()

    result = request_json(
        "https://id.twitch.tv/oauth2/token",
        data=payload,
        headers={
            "Content-Type": "application/x-www-form-urlencoded"
        },
    )

    return result["access_token"]


def igdb_request(endpoint, query, token):
    return request_json(
        f"https://api.igdb.com/v4/{endpoint}",
        data=query.encode("utf-8"),
        headers={
            "Client-ID": CLIENT_ID,
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "Content-Type": "text/plain",
        },
    )


def find_game_id(title, token):
    safe_title = title.replace("\\", "\\\\").replace('"', '\\"')

    results = igdb_request(
        "games",
        f'search "{safe_title}"; fields id,name; limit 10;',
        token,
    )

    target = normalize_name(title)

    for result in results:
        if normalize_name(result.get("name", "")) == target:
            return result["id"], result["name"]

    return None, None


def get_popularity_types(token):
    return igdb_request(
        "popularity_types",
        "fields id,name; limit 500;",
        token,
    )


def resolve_signal_types(types):
    resolved = {}

    for signal, aliases in TYPE_ALIASES.items():
        for item in types:
            name = item.get("name", "").strip().lower()

            if name in aliases:
                resolved[signal] = item["id"]
                break

    return resolved


def get_primitives(game_ids, signal_types, token):
    if not game_ids:
        return {}

    ids = ",".join(str(game_id) for game_id in game_ids)
    signals = {signal: {} for signal in WEIGHTS}

    for signal, type_id in signal_types.items():
        query = (
            "fields game_id,value,popularity_type;"
            f"where game_id = ({ids}) & popularity_type = {type_id};"
            "limit 500;"
        )

        results = igdb_request(
            "popularity_primitives",
            query,
            token,
        )

        for item in results:
            game_id = item.get("game_id")
            value = item.get("value")

            if game_id is not None and value is not None:
                signals[signal][game_id] = float(value)

    return signals


def percentile_scores(values):
    """Convert a signal's raw values into comparable 0–100 scores."""
    if not values:
        return {}

    ordered = sorted(values.values())
    count = len(ordered)
    result = {}

    for game_id, value in values.items():
        below = sum(1 for item in ordered if item < value)
        equal = sum(1 for item in ordered if item == value)

        result[game_id] = 100 * (below + equal / 2) / count

    return result


def main():
    if not CLIENT_ID or not CLIENT_SECRET:
        raise RuntimeError("Missing Twitch API credentials.")

    with DATA_FILE.open("r", encoding="utf-8") as file:
        data = json.load(file)

    games = data.get("games", [])

    if not games:
        raise RuntimeError("No games found in data/games.json.")

    token = get_access_token()

    print("Connected to IGDB.")

    game_ids = {}

    for game in games:
        title = game.get("title", "").strip()

        if not title:
            continue

        game_id, matched_name = find_game_id(title, token)

        if game_id is None:
            game["igdb_id"] = None
            game["popularity_score"] = None
            game["popularity_rank"] = None
            game["popularity_status"] = "unranked"
            game["popularity_signals"] = {}
            print(f"Unmatched: {title}")
            continue

        game["igdb_id"] = game_id
        game_ids[game_id] = game

        print(f"Matched: {title} -> {matched_name} ({game_id})")

    types = get_popularity_types(token)
    signal_types = resolve_signal_types(types)

    missing = set(WEIGHTS) - set(signal_types)

    if missing:
        print("Unavailable IGDB signals:", ", ".join(sorted(missing)))

    raw_signals = get_primitives(
        list(game_ids.keys()),
        signal_types,
        token,
    )

    normalized_signals = {
        signal: percentile_scores(values)
        for signal, values in raw_signals.items()
    }

    ranked_games = []

    for game_id, game in game_ids.items():
        raw_values = {}
        available_scores = []

        for signal, weight in WEIGHTS.items():
            raw_value = raw_signals.get(signal, {}).get(game_id)

            if raw_value is None:
                continue

            raw_values[signal] = raw_value

            normalized = normalized_signals.get(signal, {}).get(game_id)

            if normalized is not None:
                available_scores.append((normalized, weight))

        game["popularity_signals"] = raw_values
        game["popularity_signal_count"] = len(available_scores)

        if len(available_scores) >= 2:
            total_weight = sum(weight for _, weight in available_scores)

            score = sum(
                value * weight
                for value, weight in available_scores
            ) / total_weight

            game["popularity_score"] = round(score, 1)
            game["popularity_status"] = "ranked"
            ranked_games.append(game)
        else:
            game["popularity_score"] = None
            game["popularity_status"] = "unranked"

        game["popularity_rank"] = None

    ranked_games.sort(
        key=lambda item: item["popularity_score"],
        reverse=True,
    )

    for rank, game in enumerate(ranked_games, start=1):
        game["popularity_rank"] = rank

    now = datetime.now(timezone.utc).isoformat()

    data.setdefault("metadata", {})
    data["metadata"]["last_updated"] = now
    data["metadata"]["data_type"] = "live"
    data["metadata"]["popularity_source"] = "IGDB PopScore"
    data["metadata"]["popularity_method"] = (
        "Weighted normalized popularity signals"
    )

    with DATA_FILE.open("w", encoding="utf-8") as file:
        json.dump(data, file, indent=2, ensure_ascii=False)
        file.write("\n")

    print(
        f"Updated {len(game_ids)} games. "
        f"Ranked: {len(ranked_games)}. "
        f"Unranked: {len(games) - len(ranked_games)}."
    )


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Update failed: {error}", file=sys.stderr)
        sys.exit(1)
