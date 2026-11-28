"""Where the voice is heard: a sound device on this machine, or nowhere."""

import itertools

# How much audio is made before playing starts, so a model that is only a little faster than
# real time doesn't run dry between its chunks and break the line up.
LEAD_S = 0.5


def with_lead(chunks, sample_rate):
    """The chunks, the first of them held back until LEAD_S of audio has been made."""
    chunks = iter(chunks)
    lead = []
    while sum(len(c) for c in lead) < LEAD_S * sample_rate:
        chunk = next(chunks, None)
        if chunk is None:
            break
        lead.append(chunk)
    return itertools.chain(lead, chunks)


def output_devices():
    """Every sound device that plays, as (index, name, sound system). Windows lists each device
    once per sound system (MME, DirectSound, WASAPI...), the system's default first."""
    import sounddevice

    systems = sounddevice.query_hostapis()
    default = sounddevice.default.hostapi
    devices = [
        (i, " ".join(d["name"].split()), systems[d["hostapi"]]["name"])
        for i, d in enumerate(sounddevice.query_devices())
        if d["max_output_channels"] > 0
    ]
    return sorted(devices, key=lambda d: d[2] != systems[default]["name"])


def open_output(device, sample_rate, page_port, log=print):
    """The output named in the config: "none", "page" (the browser-source page, on
    `page_port`), "default", or part of a device's name (the first device whose name contains
    it, as `voice.py --devices` lists them)."""
    if device == "none":
        return Silent(sample_rate)
    if device == "page":
        import page

        return page.Page(sample_rate, page_port, log)
    if device == "default":
        return Speaker(None, sample_rate)
    matches = [(i, name, system) for i, name, system in output_devices() if device.lower() in name.lower()]
    if not matches:
        raise SystemExit(f'No sound device has "{device}" in its name; `python voice.py --devices` lists them')
    index, name, system = matches[0]
    log(f"Playing to {name} ({system})")
    return Speaker(index, sample_rate)


class Speaker:
    """A sound device. `play(chunks)` plays float32 mono chunks as they come, and returns once
    the last has been heard, with how many seconds were played."""

    def __init__(self, device, sample_rate):
        self.device = device
        self.sample_rate = sample_rate

    def play(self, chunks):
        import numpy
        import sounddevice

        played = 0
        # Opened per line: closing a stream is what waits for the last of it to be heard.
        with sounddevice.OutputStream(samplerate=self.sample_rate, channels=1, dtype="float32", device=self.device) as stream:
            for chunk in with_lead(chunks, self.sample_rate):
                stream.write(numpy.asarray(chunk, dtype="float32").reshape(-1, 1))
                played += len(chunk)
        return played / self.sample_rate


class Silent:
    """No sound: the audio is made and dropped, for a dry run or to measure what a model costs."""

    def __init__(self, sample_rate):
        self.sample_rate = sample_rate

    def play(self, chunks):
        return sum(len(chunk) for chunk in chunks) / self.sample_rate
