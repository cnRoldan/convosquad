import sqlite3
import unittest
from youtube_uploads import candidates, instant, new_uploads

CHANNEL = "UC" + "A" * 22

def entry(video, title, channel=CHANNEL, published="2026-12-20T23:11:00Z"):
    return f"""<entry><yt:videoId>{video}</yt:videoId><yt:channelId>{channel}</yt:channelId>
    <title>{title}</title><published>{published}</published></entry>"""

def feed(*entries):
    return ('<feed xmlns="http://www.w3.org/2005/Atom" '
            'xmlns:yt="http://www.youtube.com/xml/schemas/2015">' +
            ''.join(entries) + '</feed>').encode()

class YouTubeUploadsTest(unittest.TestCase):
    def test_only_recent_football_uploads_from_linked_channel(self):
        result = list(candidates(CHANNEL, feed(entry('a' * 11, 'EA SPORTS FC 27'),
            entry('b' * 11, 'FIFA', 'UC' + 'B' * 22),
            entry('c' * 11, 'Cooking'), entry('d' * 11, 'Clubes Pro', published='2026-12-01T22:00:00Z')),
            instant('2026-12-20T00:00:00Z')))
        self.assertEqual([v['id'] for v in result], ['a' * 11])

    def test_change_in_title_does_not_create_new_video(self):
        with sqlite3.connect(':memory:') as db:
            date = instant('2026-12-20T00:00:00Z')
            get = lambda title: candidates(CHANNEL, feed(entry('a' * 11, title)), date)
            self.assertEqual(len(new_uploads(db, CHANNEL, get('FIFA'))), 1)
            self.assertEqual(new_uploads(db, CHANNEL, get('EA FC 27 | Cuartos')), [])

    def test_unexpected_xml_fails_closed(self):
        with self.assertRaises(ValueError):
            list(candidates(CHANNEL, b'<!DOCTYPE feed><feed/>', instant('2026-12-20T00:00:00Z')))
