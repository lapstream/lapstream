"""The browser-source page's output, with a stand-in for the page: the line's audio goes to it as
it is made, and the voice waits for it to say the line has ended; with no page, as long as the
line lasts."""

import array
import base64
import json
import threading
import time
import unittest
import urllib.request

import page


class StandInPage:
    """Reads the page's stream as the page does, noting each event, and says a line has ended as
    soon as its `end` arrives."""

    def __init__(self, url):
        self.events = []
        self.connected = threading.Event()
        threading.Thread(target=self._read, args=(url,), daemon=True).start()
        self.connected.wait(5)

    def _read(self, url):
        with urllib.request.urlopen(f"{url}/stream", timeout=10) as response:
            self.connected.set()
            event = None
            for raw in response:
                field = raw.decode().rstrip("\r\n")
                if field.startswith("event:"):
                    event = field[6:].strip()
                elif field.startswith("data:"):
                    data = json.loads(field[5:])
                    self.events.append((event, data))
                    if event == "end":
                        urllib.request.urlopen(urllib.request.Request(f"{url}/ended/{data['line']}", data=b"", method="POST"), timeout=5)


class PageTest(unittest.TestCase):
    def setUp(self):
        # Here only: on every address, Windows would ask to let it through its firewall.
        self.output = page.Page(sample_rate=10, port=0, log=lambda _: None, host="127.0.0.1")
        self.url = f"http://127.0.0.1:{self.output.port}"

    def tearDown(self):
        self.output.close()

    def test_serves_the_page(self):
        with urllib.request.urlopen(self.url, timeout=5) as response:
            self.assertIn(b"EventSource", response.read())

    def test_sends_the_line_as_it_is_made_and_waits_for_the_page_to_play_it(self):
        listener = StandInPage(self.url)
        # Wait for the page to be counted before playing.
        for _ in range(50):
            if self.output.pages:
                break
            time.sleep(0.01)
        started = time.monotonic()
        seconds = self.output.play([[0.5] * 5, [-1.0] * 5, [2.0] * 10])
        self.assertEqual(seconds, 2.0)
        self.assertLess(time.monotonic() - started, 1.5, "back as soon as the page said it had ended, not after 2 seconds")
        kinds = [kind for kind, _ in listener.events]
        self.assertEqual(kinds, ["chunk", "chunk", "chunk", "end"])
        samples = array.array("h", base64.b64decode(listener.events[0][1]["pcm"]))
        self.assertEqual(list(samples), [16384] * 5)
        self.assertEqual(max(array.array("h", base64.b64decode(listener.events[2][1]["pcm"]))), 32767, "clipped")
        self.assertEqual(listener.events[0][1]["rate"], 10)

    def test_with_no_page_open_waits_as_long_as_the_line(self):
        started = time.monotonic()
        self.assertEqual(self.output.play([[0.0] * 10]), 1.0)
        self.assertGreaterEqual(time.monotonic() - started, 0.9)


if __name__ == "__main__":
    unittest.main()
