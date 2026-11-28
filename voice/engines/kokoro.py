"""Kokoro-82M (https://github.com/thewh1teagle/kokoro-onnx, Apache 2.0), through ONNX Runtime on the
CPU. The second engine, proving the swap.

Settings:
  model    path to kokoro-v1.0.onnx, and
  voices   path to voices-v1.0.bin, both from the kokoro-onnx releases page; a relative path is
           from the voice/ folder
  voice    "bf_emma" (British; the pick of its four), "bf_isabella", "bm_george", ...
  speed    1.0 is its own pace
  threads  CPU threads it may use; 0 for ONNX Runtime's own choice
"""

from pathlib import Path

HOME = Path(__file__).resolve().parent.parent


def load(settings):
    """The model and voice, loaded."""
    import onnxruntime
    from kokoro_onnx import Kokoro

    options = onnxruntime.SessionOptions()
    if settings.get("threads"):
        options.intra_op_num_threads = int(settings["threads"])
    session = onnxruntime.InferenceSession(str(HOME / settings["model"]), options, providers=["CPUExecutionProvider"])
    return KokoroEngine(Kokoro.from_session(session, str(HOME / settings["voices"])), settings)


class KokoroEngine:
    sample_rate = 24000

    def __init__(self, kokoro, settings):
        self.kokoro = kokoro
        self.voice = settings.get("voice", "bf_emma")
        self.speed = float(settings.get("speed", 1.0))

    def speak(self, text):
        """The line's audio, in one chunk: this model makes a line whole."""
        samples, rate = self.kokoro.create(text, voice=self.voice, speed=self.speed, lang="en-gb")
        if rate != self.sample_rate:
            raise RuntimeError(f"Kokoro made audio at {rate} Hz, not {self.sample_rate}")
        yield samples
