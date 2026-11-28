"""Kyutai's Pocket TTS (https://github.com/kyutai-labs/pocket-tts, MIT), on the CPU.

Settings:
  voice    one of its stock voices: "alba", "anna", ... (alba or anna preferred)
  model    "" for the normal model (100M); "english_18m_2026-10" or "english_7m_2026-10" for the
           smaller ones, which cost less and sound a little less natural
  threads  CPU threads it may use; 0 for PyTorch's own choice

The first load downloads the model from Hugging Face into the user's cache; the stock voices need
no account.
"""


def load(settings):
    """The model and voice, loaded."""
    import torch
    from pocket_tts import TTSModel

    if settings.get("threads"):
        torch.set_num_threads(int(settings["threads"]))
    model = TTSModel.load_model(language=settings.get("model") or None)
    return Pocket(model, model.get_state_for_audio_prompt(settings.get("voice", "alba")))


class Pocket:
    def __init__(self, model, voice):
        self.model = model
        self.voice = voice
        self.sample_rate = model.sample_rate

    def speak(self, text):
        """The line's audio, a chunk at a time as the model makes it."""
        for chunk in self.model.generate_audio_stream(self.voice, text):
            yield chunk.numpy()
