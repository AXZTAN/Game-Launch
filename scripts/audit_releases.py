"""Report release-catalogue issues before publishing. Network checks are optional."""
import argparse
import collections
import concurrent.futures
from datetime import date
import json
from pathlib import Path
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def audit(games, today, max_age_days):
    issues = []
    urls = set()
    ids = collections.Counter(game["id"] for game in games)
    identities = collections.defaultdict(list)
    for game in games:
        base_title = re.sub(r"[: -]+(?:deluxe|ultimate|standard|collector'?s|gold|complete) edition$", "",
                            game["title"].casefold()).strip()
        identities[re.sub(r"[^a-z0-9]", "", base_title)].append(game["id"])
        if game.get("status") in {"released", "cancelled", "excluded"}:
            continue
        by_platform = collections.defaultdict(set)
        for row in game.get("platform_releases") or []:
            if row.get("confidence") == "confirmed":
                by_platform[row["platform"]].add(row["date"])
        if game.get("release_date_status") == "confirmed" and game.get("release_date"):
            for platform in re.split(r",\s*| and ", game.get("release_date_platform") or ""):
                if platform:
                    by_platform[platform].add(game["release_date"])
        for platform, dates in by_platform.items():
            if len(dates) > 1:
                issues.append(f'{game["id"]}: conflicting confirmed dates for {platform}')
        checked = game.get("release_date_verified_at")
        if game.get("release_date_status") == "confirmed" and checked:
            try:
                if (today - date.fromisoformat(checked[:10])).days > max_age_days:
                    issues.append(f'{game["id"]}: confirmation is older than {max_age_days} days')
            except ValueError:
                issues.append(f'{game["id"]}: invalid verification date')
        for entry in game.get("store_links") or []:
            link = entry.get("url") if isinstance(entry, dict) else entry
            try:
                parsed = urlsplit(link) if isinstance(link, str) else None
            except ValueError:
                parsed = None
            if not parsed or parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
                issues.append(f'{game["id"]}: malformed store URL')
            else:
                urls.add(link)
    issues.extend(f"{id}: duplicate catalogue ID" for id, count in ids.items() if count > 1)
    issues.extend("Possible duplicate editions: " + ", ".join(ids)
                  for ids in identities.values() if len(ids) > 1)
    return issues, urls


def check_url(link):
    request = Request(link, method="HEAD", headers={"User-Agent": "GameLaunchCatalogueAudit/1.0"})
    try:
        with urlopen(request, timeout=8):
            return None
    except HTTPError as error:
        if error.code in (404, 410):
            return f"Broken store link (HTTP {error.code}): {link}"
        return f"Store link needs review (HTTP {error.code}): {link}"
    except (URLError, TimeoutError, ValueError):
        return f"Could not verify store link: {link}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-links", action="store_true", help="Check store URLs over HTTPS")
    parser.add_argument("--max-age-days", type=int, default=30)
    parser.add_argument("--strict", action="store_true", help="Return an error if review items are found")
    args = parser.parse_args()
    path = Path(__file__).resolve().parents[1] / "data" / "games.json"
    games = json.loads(path.read_text(encoding="utf-8"))["games"]
    issues, urls = audit(games, date.today(), args.max_age_days)
    if args.check_links:
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            issues.extend(issue for issue in pool.map(check_url, sorted(urls)) if issue)
    print(f"Checked {len(games)} entries and {len(urls)} store URLs. {len(issues)} review items.")
    for issue in issues:
        print(f"- {issue}")
    return 1 if issues and args.strict else 0


if __name__ == "__main__":
    raise SystemExit(main())
