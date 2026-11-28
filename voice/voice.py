"""The commentary voice: speaks the race commentary the app hands out (docs/design/speech-feed.md).

A program of its own, apart from the app, so any text-to-speech model can be used and swapped as
new ones appear. It reads the app's speech feed, speaks each line with the engine named in
config.toml, and tells the app when it is done, so the app sends the next.

    python voice.py                  start: load the voice, check it, then speak
    python voice.py --devices        list the sound devices it can play to
    python voice.py --server URL     another app than the config's (a scratch server, say)
"""

import argparse
import sys
import time
import tomllib
from pathlib import Path

import audio
import engines
import feed

HOME = Path(__file__).resolve().parent


def run(server, engine, output, log=print, stop=None):
    """Speaks each line the app sends, and says "done" after it, until `stop` is set. A line the
    engine can't say is skipped, and still done, so the app moves on."""
    for line in feed.lines(server, log, stop):
        started = time.monotonic()
        try:
            seconds = output.play(engine.speak(line["spoken"]))
            log(f"{time.strftime('%H:%M:%S')}  {seconds:4.1f}s of speech, done in {time.monotonic() - started:4.1f}s  {line['spoken']}")
        except Exception as error:  # noqa: BLE001 -- one bad line must not stop the voice
            log(f"Could not say line {line['id']} ({error}): {line['spoken']}")
        feed.done(server, line["id"])


def check(settings, server, engine, output, log=print):
    """What a start shows: the app is reachable, and the voice works, by saying the check phrase."""
    if not feed.reachable(server):
        log(f"The app isn't answering at {server} yet; the voice will connect once it does")
    phrase = settings.get("check", {}).get("phrase", "")
    if phrase:
        started = time.monotonic()
        seconds = output.play(engine.speak(phrase))
        log(f"Check phrase: {seconds:.1f}s of speech in {time.monotonic() - started:.1f}s")


def main():
    parser = argparse.ArgumentParser(description="The commentary voice")
    parser.add_argument("--config", default=HOME / "config.toml", type=Path)
    parser.add_argument("--devices", action="store_true", help="list the sound devices and stop")
    parser.add_argument("--server", help="the app's address, instead of the config's")
    args = parser.parse_args()
    # A pilot's name can have characters the Windows console's code page lacks.
    sys.stdout.reconfigure(errors="replace")

    if args.devices:
        for index, name, system in audio.output_devices():
            print(f"{index:3}  {system:22}  {name}")
        return
    settings = tomllib.loads(args.config.read_text(encoding="utf-8"))
    server = (args.server or settings["server"]).rstrip("/")
    name = settings["engine"]["name"]
    started = time.monotonic()
    print(f"Loading {name}...")
    engine = engines.load(name, settings["engine"].get(name, {}))
    print(f"Loaded in {time.monotonic() - started:.1f}s")
    output = audio.open_output(settings["output"]["device"], engine.sample_rate, settings["page"]["port"])
    check(settings, server, engine, output)
    try:
        run(server, engine, output)
    except KeyboardInterrupt:
        print("Stopped")


if __name__ == "__main__":
    main()
