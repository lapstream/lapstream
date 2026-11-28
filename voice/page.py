"""The browser-source page: the voice played by a page OBS adds as a browser source, so it is
mixed into the stream like any other source. Standard library only.

The page (page.html) listens to /stream, a Server-Sent Events stream of each line's audio as it is
made, plays it, and posts /ended/<n> once it has finished. Served on every network address by
default, as OBS often runs on another PC than the voice (Windows asks once whether to allow it).
"""

import array
import base64
import json
import queue
import re
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from audio import with_lead

PAGE = Path(__file__).resolve().parent / "page.html"
# How much longer than its audio a line may take to be heard before the voice stops waiting for
# the page: a page that is closed mid-line, or a browser holding its sound for a click.
ENDED_GRACE_S = 3
KEEP_ALIVE_S = 15


def pcm16(chunk):
    """A float32 chunk as 16-bit samples, in the machine's byte order (as the page reads them)."""
    return array.array("h", (round(max(-1.0, min(1.0, float(x))) * 32767) for x in chunk)).tobytes()


class Page:
    """An output that plays through the page. `play(chunks)` sends the line's audio to every page
    open, and returns once one has played it all, with how many seconds that was; with no page
    open, once that long has passed, so the app's pace stays as it would be heard."""

    def __init__(self, sample_rate, port, log=print, host="0.0.0.0"):
        self.sample_rate = sample_rate
        self.pages = set()
        self.lock = threading.Lock()
        self.line = 0
        self.ended = {}
        self.server = ThreadingHTTPServer((host, port), self._handler())
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        log(f"Browser-source page: http://localhost:{self.port} (from another PC: http://{socket.gethostname()}:{self.port})")

    def play(self, chunks):
        self.line += 1
        line = self.line
        ended = self.ended[line] = threading.Event()
        started = time.monotonic()
        samples = 0
        for chunk in with_lead(chunks, self.sample_rate):
            self._send("chunk", {"line": line, "rate": self.sample_rate, "pcm": base64.b64encode(pcm16(chunk)).decode()})
            samples += len(chunk)
        self._send("end", {"line": line})
        seconds = samples / self.sample_rate
        left = max(0.0, seconds - (time.monotonic() - started))
        with self.lock:
            heard = bool(self.pages)
        if heard:
            ended.wait(left + ENDED_GRACE_S)
        else:
            time.sleep(left)
        del self.ended[line]
        return seconds

    def close(self):
        with self.lock:
            for page in self.pages:
                page.put(None)
        self.server.shutdown()
        self.server.server_close()

    def _send(self, event, data):
        message = f"event: {event}\ndata: {json.dumps(data)}\n\n".encode()
        with self.lock:
            for page in self.pages:
                page.put(message)

    def _handler(self):
        output = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                if self.path == "/":
                    body = PAGE.read_bytes()
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                elif self.path == "/stream":
                    self._stream()
                else:
                    self.send_error(404)

            def _stream(self):
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                page = queue.Queue()
                with output.lock:
                    output.pages.add(page)
                try:
                    self.wfile.write(b": the commentary voice\n\n")
                    self.wfile.flush()
                    while True:
                        try:
                            message = page.get(timeout=KEEP_ALIVE_S)
                        except queue.Empty:
                            message = b": keep-alive\n\n"
                        if message is None:
                            return
                        self.wfile.write(message)
                        self.wfile.flush()
                except OSError:
                    pass
                finally:
                    with output.lock:
                        output.pages.discard(page)

            def do_POST(self):
                ended = re.fullmatch(r"/ended/(\d+)", self.path)
                if not ended:
                    self.send_error(404)
                    return
                event = output.ended.get(int(ended.group(1)))
                if event:
                    event.set()
                self.send_response(204)
                self.end_headers()

        return Handler
