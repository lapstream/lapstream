"""The app's speech feed, read as a voice (docs/design/speech-feed.md, "Handing it out"):
the stream of lines to say, one at a time, and "done" for each. Standard library only."""

import json
import time
import urllib.error
import urllib.request

# The app sends a comment every 15 seconds, so this long without a byte means the link is gone.
SILENCE_S = 45
RETRY_S = 2


def lines(server, log=print, stop=None):
    """Yields each line the app hands out, {id, kind, spoken, text, atMs}, for ever: connected
    as a voice that says "done", and connecting again whenever the app is restarted or
    unreachable. Returns once `stop` (a threading.Event) is set."""
    url = f"{server}/api/speech/stream?done=1"
    waiting = False
    while not (stop and stop.is_set()):
        try:
            with urllib.request.urlopen(url, timeout=SILENCE_S) as response:
                log(f"Connected to {server}")
                waiting = False
                yield from _events(response, stop)
        except (urllib.error.URLError, OSError) as error:
            if not waiting:
                log(f"Waiting for the app at {server} ({error})")
            waiting = True
        if not (stop and stop.is_set()):
            time.sleep(RETRY_S)


def _events(response, stop):
    """The `line` events of a Server-Sent Events stream, parsed, until it ends."""
    event, data = None, []
    for raw in response:
        if stop and stop.is_set():
            return
        field = raw.decode("utf-8").rstrip("\r\n")
        if field == "":
            if event == "line" and data:
                yield json.loads("\n".join(data))
            event, data = None, []
        elif field.startswith(":"):
            continue
        elif field.startswith("event:"):
            event = field[6:].strip()
        elif field.startswith("data:"):
            data.append(field[5:].lstrip(" "))


def done(server, line_id):
    """Tells the app the line has been said, so it sends the next. A failure is no matter: the
    app stops waiting by itself."""
    request = urllib.request.Request(f"{server}/api/speech/{line_id}/done", data=b"", method="POST")
    try:
        with urllib.request.urlopen(request, timeout=5):
            return True
    except (urllib.error.URLError, OSError):
        return False


def reachable(server):
    """Whether the app answers at `server`."""
    try:
        with urllib.request.urlopen(f"{server}/api/status", timeout=5):
            return True
    except (urllib.error.URLError, OSError):
        return False
