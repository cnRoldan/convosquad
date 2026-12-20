"""Discover public EA FC uploads from an explicitly linked YouTube channel.

This reads public metadata only. It never requests video/audio or infers a match.
Use a fresh state file per test environment; no import into the official archive.
"""
import argparse
from datetime import datetime, timezone
import json
import re
import sqlite3
from urllib.request import urlopen
import xml.etree.ElementTree as ET

ATOM = "{http://www.w3.org/2005/Atom}"
YT = "{http://www.youtube.com/xml/schemas/2015}"
MAX_FEED = 512_000
CHANNEL = re.compile(r"UC[A-Za-z0-9_-]{22}\Z")
VIDEO = re.compile(r"[A-Za-z0-9_-]{11}\Z")
GAME = re.compile(r"\b(?:EA(?:\s+SPORTS)?\s+FC|FIFA|CLUBES\s+PRO)\b", re.I)


def instant(v):
    d = datetime.fromisoformat(v)
    if d.tzinfo is None:
        raise ValueError("A timezone is required")
    return d.astimezone(timezone.utc)


def candidates(channel_id, xml, since):
    if not CHANNEL.fullmatch(channel_id):
        raise ValueError("Invalid YouTube channel ID")
    if len(xml) > MAX_FEED or re.search(br"<!\s*(?:DOCTYPE|ENTITY)", xml, re.I):
        raise ValueError("Unexpected YouTube feed")
    root = ET.fromstring(xml)
    if root.tag != ATOM + "feed":
        raise ValueError("Unexpected response from YouTube")
    for e in root.findall(ATOM + "entry"):
        vid = e.findtext(YT + "videoId", "")
        title = e.findtext(ATOM + "title", "")
        if e.findtext(YT + "channelId") != channel_id or not VIDEO.fullmatch(vid) or not GAME.search(title):
            continue
        try:
            published = instant(e.findtext(ATOM + "published", ""))
        except ValueError:
            continue
        if published >= since:
            yield {"id": vid, "title": title, "published": published.isoformat(),
                   "url": "https://www.youtube.com/watch?v=" + vid}


def new_uploads(db, channel_id, results):
    with db:
        db.execute("""create table if not exists seen_youtube (
            channel_id text not null, video_id text not null,
            primary key(channel_id,video_id))""")
        out = []
        for v in results:
            if db.execute("insert or ignore into seen_youtube values (?,?)",
                          (channel_id, v["id"])).rowcount:
                out.append(v)
        return out


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--channel", required=True)
    p.add_argument("--since", required=True, type=instant)
    p.add_argument("--state", required=True, help="Local SQLite state")
    args = p.parse_args()
    if not CHANNEL.fullmatch(args.channel):
        p.error("Invalid YouTube channel ID")
    url = "https://www.youtube.com/feeds/videos.xml?channel_id=" + args.channel
    with urlopen(url, timeout=15) as response:
        xml = response.read(MAX_FEED + 1)
    results = sorted(candidates(args.channel, xml, args.since), key=lambda x: (x["published"], x["id"]))
    db = sqlite3.connect(args.state)
    try:
        print(json.dumps(new_uploads(db, args.channel, results), ensure_ascii=False))
    finally:
        db.close()


if __name__ == "__main__":
    main()
