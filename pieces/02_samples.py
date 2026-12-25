# Samples: the Sampler engine plays a recording at the pitch of each note.
# Every sample is a folder and a number. Built in: the folder "Tones": 0 String, 1 Bell, 2 Choir.
# Load your own folder in the sound editor (or drop it on it), then use it here:
# midi4.sound(folder="my folder", sample=3), or on the drums: kit(folder="my kit") or kit("bd", sample=2).
# sounds: Sampled bell, Choir, Sub bass, Sampled string
from functions import *

tempo(84)
key("E", "minor")
fx.reverb("Cathedral")
fx.delay("Long canon")


def livecode():
    c = chord(walk(bar2, [I, VI, IV, VII]), 4, -1)
    if every(32):
        midi2(voicelead(c, 52, 76), 50, length=2)
    if every(16):
        midi3(c[0] - 12, 90, 1)

    # the string starts a little further into the recording each time: softer, then harder attacks
    if euclid(step, 7, 16):
        midi4.sound(start=rand(38))
        midi4(deg(walk(step, [0, 4, 7, 9, 11, 7])), 60 + rand(30), 1/8, octave=1)

    if every(64, 32):
        midi([deg(7), deg(11)], 55, 1, octave=1)
    if every(16):
        bd(70)
    if euclid(step, 3, 16, 2):
        hh(25)
