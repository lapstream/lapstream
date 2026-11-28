"""The voice program against a stand-in for the app's speech feed, with a stand-in engine and
output: what it says, and that it says "done" after each line. Standard library only, so it runs
without a model: `python -m unittest` from the voice/ folder."""

import json
import re
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import feed
import voice


class FakeApp:
    """The app's speech routes. Each connection to the stream is sent the lines of its turn in
    `connections`, each once the line before is done, then is held open, or closed if
    `close_after` says so for that connection."""

    def __init__(self, connections, close_after=()):
        self.connections = list(connections)
        self.close_after = set(close_after)
        self.dones = []
        self.done_event = threading.Condition()
        self.closing = threading.Event()
        app = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                if self.path == "/api/status":
                    self.send_response(200)
                    self.end_headers()
                    return
                turn = app.connections.pop(0) if app.connections else []
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                self.wfile.write(b": the speech feed\n\n")
                for line in turn:
                    self.wfile.write(f"event: line\nid: {line['id']}\ndata: {json.dumps(line)}\n\n".encode())
                    self.wfile.flush()
                    with app.done_event:
                        app.done_event.wait_for(lambda: line["id"] in app.dones or app.closing.is_set(), timeout=5)
                if len(app.connections) in app.close_after:
                    return
                app.closing.wait(5)

            def do_POST(self):
                line_id = int(re.match(r"/api/speech/(\d+)/done", self.path).group(1))
                with app.done_event:
                    app.dones.append(line_id)
                    app.done_event.notify_all()
                self.send_response(200)
                self.end_headers()

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def wait_for_dones(self, count):
        with self.done_event:
            return self.done_event.wait_for(lambda: len(self.dones) >= count, timeout=5)

    def stop(self):
        self.closing.set()
        with self.done_event:
            self.done_event.notify_all()
        self.server.shutdown()
        self.server.server_close()


class StubEngine:
    """Says nothing, and notes what it was asked to say; refuses `refuse`."""

    sample_rate = 10

    def __init__(self, refuse=None):
        self.said = []
        self.refuse = refuse

    def speak(self, text):
        if text == self.refuse:
            raise ValueError("can't say that")
        self.said.append(text)
        yield [0.0] * 5
        yield [0.0] * 5


class Recorder:
    """An output that plays nothing, noting each line's length."""

    def __init__(self, events):
        self.events = events

    def play(self, chunks):
        seconds = sum(len(c) for c in chunks) / StubEngine.sample_rate
        self.events.append(("played", seconds))
        return seconds


def line(n, spoken=None):
    return {"id": n, "kind": "result", "spoken": spoken or f"line {n}", "text": f"Line {n}", "atMs": 0}


class VoiceTest(unittest.TestCase):
    def setUp(self):
        feed.RETRY_S = 0.05
        self.log = []
        self.stop = threading.Event()

    def speak(self, app, engine, count):
        """Runs the voice against `app` until it has said done `count` times."""
        events = []
        runner = threading.Thread(target=voice.run, args=(app.url, engine, Recorder(events), self.log.append, self.stop), daemon=True)
        runner.start()
        self.assertTrue(app.wait_for_dones(count), f"only {app.dones} done; log: {self.log}")
        self.stop.set()
        app.stop()
        runner.join(5)
        self.assertFalse(runner.is_alive(), "the voice stopped")
        return events

    def test_says_each_line_and_then_done(self):
        app = FakeApp([[line(1), line(2)]])
        engine = StubEngine()
        events = self.speak(app, engine, 2)
        self.assertEqual(engine.said, ["line 1", "line 2"])
        self.assertEqual(app.dones, [1, 2])
        self.assertEqual(events, [("played", 1.0), ("played", 1.0)])

    def test_connects_again_when_the_app_goes_away(self):
        app = FakeApp([[line(1)], [line(2)]], close_after={1})
        engine = StubEngine()
        self.speak(app, engine, 2)
        self.assertEqual(engine.said, ["line 1", "line 2"])
        self.assertEqual(sum(entry.startswith("Connected") for entry in self.log), 2)

    def test_a_line_it_cannot_say_is_skipped_and_still_done(self):
        app = FakeApp([[line(1, "unsayable"), line(2)]])
        engine = StubEngine(refuse="unsayable")
        self.speak(app, engine, 2)
        self.assertEqual(engine.said, ["line 2"])
        self.assertEqual(app.dones, [1, 2])
        self.assertTrue(any("Could not say line 1" in entry for entry in self.log))


if __name__ == "__main__":
    unittest.main()
