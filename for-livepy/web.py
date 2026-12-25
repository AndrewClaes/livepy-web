"""
extensions/web.py  -  OPTIONAL, for the desktop LivePy
======================================================
The web version of LivePy has built-in sounds: midi4.sound(...), kit(...), fx.delay(...),
fx.reverb(...), fx.master(...), the sample tracks smp(...) and brk(...), a mixer: brk.mute(),
midi2.volume(50), brk.send(delay=40), and four outputs for MIDI gear only: midi5 ... midi8.
This file makes those names exist on the desktop too, where they do nothing.
So one livecode.py plays in both versions.

To use it: copy this file to LivePy's extensions folder and add to functions.py, in INCLUDES:

    include("web")
"""


def _only_in_the_web_version(*names, **params):
    pass


class _Track:
    """Something with a place in the web version's mixer. Here: nothing happens."""
    name = ""

    def __call__(self, *args, **kwargs): pass
    def sound(self, *args, **kwargs): pass
    def mute(self, on=True): pass
    def solo(self, on=True): pass
    def volume(self, value): pass
    def send(self, delay=None, reverb=None): pass
    def cc(self, *args, **kwargs): pass
    def bend(self, *args, **kwargs): pass
    def program(self, *args, **kwargs): pass
    note = __call__


class _Named(_Track):
    def __init__(self, name):
        self.name = name


class fx:
    delay = _Named("delay")
    reverb = _Named("reverb")
    master = _Named("master")


kit, smp, brk = _Named("drums"), _Named("smp"), _Named("brk")
midi5, midi6, midi7, midi8 = (_Named(f"midi{n}") for n in range(5, 9))      # the desktop has four outputs
MidiOut.sound = _only_in_the_web_version
MidiOut.mute = MidiOut.solo = MidiOut.volume = MidiOut.send = _only_in_the_web_version
