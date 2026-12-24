"""Discover archive candidates on an explicitly linked captain's Twitch channel.

Uses official Twitch Helix metadata endpoints; no footage URLs, scraping, user
credentials, clip creation, database imports or publication. A candidate is not
proof that a VOD covers the club or even that it contains readable statistics.
"""
import argparse
from datetime import datetime, timedelta, timezone
import json
import os
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen

API = "https://api.twitch.tv/helix/"
ID = re.compile(r"[0-9]{1,30}\Z")
LOGIN = re.compile(r"[A-Za-z0-9_]{1,25}\Z")
DURATION = re.compile(r"(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?\Z")
GAME = re.compile(r"\b(?:EA(?:\s+SPORTS)?\s+FC(?:\s*\d+)?|FIFA|CLUBES\s+PRO|PRO\s+CLUBS)\b", re.I)


def instant(value):
    stamp = datetime.fromisoformat(value)
    if stamp.tzinfo is None:
        raise ValueError("A timezone is required")
    return stamp.astimezone(timezone.utc)


def duration(value):
    if not isinstance(value, str):
        raise ValueError("Invalid archive duration")
    match = DURATION.fullmatch(value)
    if not match or not any(match.groups()):
        raise ValueError("Invalid archive duration")
    h, m, s = (int(item or 0) for item in match.groups())
    result = timedelta(hours=h, minutes=m, seconds=s)
    if not timedelta(0) < result <= timedelta(days=14):
        raise ValueError("Invalid archive duration")
    return result


def require_id(value):
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise ValueError("Invalid Twitch ID")
    return value


def archive_candidate(channel_id, row, start, end, live_stream_ids=()):
    """Strict channel/period matching, never relabel an unrelated broadcast."""
    try:
        if (row.get("user_id") != channel_id or row.get("type") != "archive"
                or row.get("viewable") != "public"):
            return None
        video_id = require_id(row["id"])
        stream_id = require_id(row["stream_id"])
        if stream_id in live_stream_ids:
            return None
        created = instant(row["created_at"])
        finish = created + duration(row["duration"])
        if finish <= start or created >= end:
            return None
        title = row.get("title", "")
        if not isinstance(title, str):
            return None
    except (TypeError, ValueError, KeyError, OverflowError):
        return None
    return {
        "provider": "twitch", "id": video_id, "user_id": channel_id,
        "stream_id": stream_id, "title": title,
        "created_at": created.isoformat(), "estimated_end_at": finish.isoformat(),
        "url": "https://www.twitch.tv/videos/" + video_id,
        # No title exclusion: many streamers use generic titles. This hint
        # only prioritises review and never proves which game they played.
        "football_title_hint": bool(GAME.search(title)),
        "status": "needs_club_and_match_verification",
    }


class Helix:
    def __init__(self, client_id, token, opener=urlopen):
        if not client_id or not token:
            raise ValueError("Server Twitch Client ID and access token are required")
        self.headers = {"Client-Id": client_id, "Authorization": "Bearer " + token}
        self.opener = opener

    def get(self, endpoint, query):
        if endpoint not in {"users", "streams", "videos"}:
            raise ValueError("Unsupported Twitch endpoint")
        request = Request(API + endpoint + "?" + urlencode(query), headers=self.headers)
        with self.opener(request, timeout=15) as result:
            # One metadata response should never approach this size.
            raw = result.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("Twitch metadata response too large")
        body = json.loads(raw)
        if not isinstance(body, dict) or not isinstance(body.get("data"), list):
            raise ValueError("Unexpected Twitch response")
        if any(not isinstance(row, dict) for row in body["data"]):
            raise ValueError("Unexpected Twitch metadata row")
        return body

    def resolve(self, login):
        """Stable user ID for an admin-confirmed link; not owner authentication."""
        if not LOGIN.fullmatch(login):
            raise ValueError("Invalid Twitch channel login")
        matches = self.get("users", {"login": login.lower()})["data"]
        if len(matches) != 1 or matches[0].get("login", "").lower() != login.lower():
            raise ValueError("No matching Twitch channel")
        user = matches[0]
        return {"user_id": require_id(user["id"]), "login": user["login"]}

    def discover(self, channel_id, start, end, *, eligible, max_pages=5):
        """Scan for candidates among archives. Caller verifies linked lineup eligibility.

        Repeated queries can yield the same provider/video_id for a retry.
        A downstream queue must acknowledge/deduplicate only after enqueue.
        """
        require_id(channel_id)
        if not isinstance(start, datetime) or not isinstance(end, datetime) or start.tzinfo is None or end.tzinfo is None or not start < end or end - start > timedelta(days=2):
            raise ValueError("Invalid convocatoria window")
        if not 1 <= max_pages <= 20:
            raise ValueError("Invalid page bound")
        if eligible is not True:
            return {"candidates": [], "truncated": False, "reason": "not_in_confirmed_lineup"}

        live = self.get("streams", {"user_id": channel_id})["data"]
        live_stream_ids = {require_id(row["id"]) for row in live if row.get("user_id") == channel_id}
        out = {}
        cursor = None
        seen_cursors = set()
        for _ in range(max_pages):
            query = {"user_id": channel_id, "type": "archive", "sort": "time", "first": 100}
            if cursor:
                query["after"] = cursor
            page = self.get("videos", query)
            for row in page["data"]:
                value = archive_candidate(channel_id, row, start, end, live_stream_ids)
                if value:
                    out[value["id"]] = value
            pagination = page.get("pagination", {})
            if not isinstance(pagination, dict):
                raise ValueError("Unexpected Twitch pagination")
            cursor = pagination.get("cursor")
            if not cursor:
                break
            if not isinstance(cursor, str) or cursor in seen_cursors:
                raise ValueError("Unexpected Twitch cursor")
            seen_cursors.add(cursor)
            # Do not silently drop older long VODs which began before the
            # window but overlap it; scan within cap and report truncation.
        return {"candidates": sorted(out.values(), key=lambda row: (row["created_at"], row["id"])),
                "truncated": bool(cursor)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--resolve-login")
    group.add_argument("--channel-id", help="Previously linked, verified Twitch user ID")
    parser.add_argument("--start", type=instant)
    parser.add_argument("--end", type=instant)
    parser.add_argument("--confirmed-lineup", action="store_true",
                        help="Set only if this linked player was in the club's confirmed XI")
    args = parser.parse_args()
    client = Helix(os.environ.get("TWITCH_CLIENT_ID"), os.environ.get("TWITCH_ACCESS_TOKEN"))
    if args.resolve_login:
        result = client.resolve(args.resolve_login)
    else:
        if args.start is None or args.end is None:
            parser.error("--start and --end are required for an archive scan")
        result = client.discover(args.channel_id, args.start, args.end, eligible=args.confirmed_lineup)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
