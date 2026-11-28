# The commentary voice

Speaks the race commentary out loud. The app writes the commentary and hands it out one line at
a time (its speech feed, [`../docs/design/speech-feed.md`](../docs/design/speech-feed.md));
this program reads that feed, says each line with a text-to-speech model, and tells the app when
it has finished, so the app sends the next.

It is a separate program on purpose: the app never installs or runs a voice model, so any model
can be used and swapped as better ones come out. It runs on the CPU, on the machine with the
app or another on the same network.

## Set up (once)

Needs Python 3.11 or later. In PowerShell, from this folder:

```
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-pocket.txt
```

That installs Kyutai's Pocket TTS, with PyTorch (about 900 MB). The first start downloads the
model itself into your user's Hugging Face cache (the three sizes and the voices together come
to about 1 GB); the stock voices need no account. For Kokoro instead, install `requirements-kokoro.txt`, download `kokoro-v1.0.onnx` and
`voices-v1.0.bin` from the [kokoro-onnx releases](https://github.com/thewh1teagle/kokoro-onnx/releases)
into `models/`, and set `name = "kokoro"` in `config.toml`.

## Run

Start the app first (or after: the voice waits for it), then:

```
.venv\Scripts\python voice.py
```

It loads the model (about 25 seconds on a 2015 desktop), says "The commentary voice is ready."
to show the sound works, connects to the app, and speaks each line as the races run, printing
it as it goes. Ctrl+C stops it. If the app restarts, it connects again by itself.

`python voice.py --devices` lists the sound devices it can play to; `--server URL` points it at
another app than the config's.

## Settings: `config.toml`

- `server`: the app's address. Its API port is 3001 (not the 3000 of the pages). Another
  machine's address works too, if the voice runs on a different PC from the app.
- `[engine] name`: which model speaks, `pocket` or `kokoro`, with its settings below it:
  - `[engine.pocket]`: `voice` (`alba` or `anna` were the picks; the samples hold all 21),
    `model` (`""` for the normal one; `english_18m_2026-10` or `english_7m_2026-10` are
    smaller and cheaper, and sound a little less natural), `threads`.
  - `[engine.kokoro]`: the model files, `voice` (`bf_emma`), `speed`, `threads`.
- `[output] device`: `page` (the browser-source page, below), `default` (the machine's own
  sound), part of a device's name from `--devices`, or `none` (make the audio and drop it: a
  dry run).
- `[page] port`: the browser-source page's port, 3020.
- `[check] phrase`: said once at the start; `""` for none.

## Getting it into the stream

**Through a browser source (the usual way).** Set `device = "page"` under `[output]`. At the
start the voice prints the page's address; in OBS, add a *Browser* source with that URL
(`http://localhost:3020` on the same PC, or `http://<the voice PC's name>:3020` from another)
and tick *Control audio via OBS*. The voice then has its own fader in OBS's mixer. The page
shows nothing; each line is played as it is made, and the voice waits for the page to finish a
line before taking the next. The first time, Windows asks whether to let Python through its
firewall: allow it on private networks, or OBS on another PC can't reach the page. Opened in an
ordinary browser, the page shows a button to click before it can play sound; OBS needs none.

**To the speakers or a sound desk.** Set `device` to `default` or a device's name, and the
voice plays there, which can feed a venue's sound desk. Use one or the other on one machine,
or the line is heard twice.

With no page open and the output set to `page`, the voice waits as long as each line would
take to say, so the app's pace stays as it would be heard.

## What it costs

Measured on a 2015 i5 desktop (two threads): Pocket TTS's normal model speaks 2.1 times faster
than real time and averages about a quarter of one core over a race, in bursts of two or three
seconds a line; its 18M model on one thread, under a tenth of a core. About 850 MB of memory.

## Another model

An engine is a module in `engines/` with `load(settings)`, returning an object with a
`sample_rate` and `speak(text)`, which yields the line's audio as float32 mono chunks (as it is
made, if the model can stream). Name it in `config.toml` and give it a section of its own.
A model that needs different library versions from these gets its own `.venv`.

## Tests

```
python -m unittest
```

From this folder, with any Python: they use a stand-in for the app and the model, so they need
neither installed.
