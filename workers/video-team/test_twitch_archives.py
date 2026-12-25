import io
import json
import unittest
from urllib.parse import parse_qs, urlparse
from twitch_archives import Helix, archive_candidate, duration, instant

CHANNEL = "12345"
START = instant("2026-12-20T21:00:00Z")
END = instant("2026-12-21T02:00:00Z")


def vod(video_id="111", stream_id="222", **updates):
    return {"id": video_id, "stream_id": stream_id, "user_id": CHANNEL,
            "type": "archive", "viewable": "public", "title": "Buenas noches",
            "created_at": "2026-12-20T20:45:00Z", "duration": "3h4m5s", **updates}


class FakeHelix:
    def __init__(self, *responses):
        self.responses = iter(responses)
        self.requests = []

    def __call__(self, request, timeout):
        self.requests.append((urlparse(request.full_url), request.headers, timeout))
        return io.BytesIO(json.dumps(next(self.responses)).encode())


class TwitchArchiveTest(unittest.TestCase):
    def test_overlap_before_window_and_midnight(self):
        result = archive_candidate(CHANNEL, vod(), START, END)
        self.assertEqual(result["id"], "111")
        self.assertEqual(result["status"], "needs_club_and_match_verification")
        self.assertFalse(result["football_title_hint"])
        self.assertEqual(result["estimated_end_at"], "2026-12-20T23:49:05+00:00")

    def test_unrelated_or_hidden_or_running_stream_rejected(self):
        for row in (vod(user_id="54321"), vod(type="upload"), vod(viewable="private"),
                    vod(created_at="2026-12-19T20:00:00Z"), vod(created_at=END.isoformat()),
                    vod(created_at="notime"), vod(duration="3junk"), vod(stream_id=None)):
            self.assertIsNone(archive_candidate(CHANNEL, row, START, END))
        self.assertIsNone(archive_candidate(CHANNEL, vod(), START, END, {"222"}))

    def test_title_hint_only(self):
        self.assertTrue(archive_candidate(CHANNEL, vod(title="EA SPORTS FC 27 | Wabi"), START, END)["football_title_hint"])
        self.assertIsNotNone(archive_candidate(CHANNEL, vod(title="Rocket League y charlas"), START, END))

    def test_confirmed_lineup_gate_avoids_api_calls(self):
        transport = FakeHelix()
        result = Helix("client", "token", transport).discover(CHANNEL, START, END, eligible=False)
        self.assertEqual(result["reason"], "not_in_confirmed_lineup")
        self.assertEqual(transport.requests, [])

    def test_metadata_transport_pagination_dedup_and_live(self):
        transport = FakeHelix(
            {"data": [{"id": "333", "user_id": CHANNEL}]},
            {"data": [vod(), vod("222", "333")], "pagination": {"cursor": "page2"}},
            {"data": [vod(), vod("444", "555")], "pagination": {}},
        )
        result = Helix("client", "token", transport).discover(CHANNEL, START, END, eligible=True)
        self.assertEqual([x["id"] for x in result["candidates"]], ["111", "444"])
        self.assertFalse(result["truncated"])
        first_video, headers, timeout = transport.requests[1]
        self.assertEqual(first_video.netloc, "api.twitch.tv")
        self.assertEqual(first_video.path, "/helix/videos")
        self.assertEqual(parse_qs(first_video.query)["type"], ["archive"])
        self.assertEqual(headers["Authorization"], "Bearer token")
        self.assertEqual(timeout, 15)
        self.assertEqual(parse_qs(transport.requests[2][0].query)["after"], ["page2"])

    def test_truncation_not_reported_as_complete(self):
        transport = FakeHelix({"data": []}, {"data": [vod()], "pagination": {"cursor": "next"}})
        result = Helix("client", "token", transport).discover(CHANNEL, START, END, eligible=True, max_pages=1)
        self.assertTrue(result["truncated"])

    def test_resolve_stable_id_and_wrong_login(self):
        transport = FakeHelix({"data": [{"id": CHANNEL, "login": "captain"}]})
        client = Helix("client", "token", transport)
        self.assertEqual(client.resolve("Captain")["user_id"], CHANNEL)
        self.assertEqual(parse_qs(transport.requests[0][0].query)["login"], ["captain"])
        with self.assertRaises(ValueError):
            client.resolve("https://twitch.tv/captain")
        wrong = FakeHelix({"data": [{"id": CHANNEL, "login": "different"}]})
        with self.assertRaises(ValueError):
            Helix("client", "token", wrong).resolve("captain")

    def test_duration_rejects_empty_zero_and_invalid(self):
        for value in ("", "0s", "1.5h", None, "99999h"):
            with self.assertRaises(ValueError):
                duration(value)
        self.assertEqual(duration("15m").total_seconds(), 900)


if __name__ == "__main__":
    unittest.main()
