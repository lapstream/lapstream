"""The text-to-speech engines, behind one call. Each is a module here with `load(settings)`,
returning an engine with `sample_rate` and `speak(text)`, which yields the line's audio as float32
mono chunks: as it is made, for a model that streams, else in one. The config's [engine] `name`
picks the module, and its [engine.<name>] section is the settings. A new model is a new module."""

import importlib


def load(name, settings):
    """The engine `name`, loaded with its settings."""
    return importlib.import_module(f"engines.{name}").load(settings)
