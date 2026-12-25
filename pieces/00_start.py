# Change something and save (Cmd+S / Ctrl+S): it plays from the next step.
from functions import *

tempo(96)
key("D", "dorian")

tune = learn([0, 2, 4, 2, 0, 4, 7, 6, 4, 2, 4, 5, 4, 2, 1, 0])


def livecode():
    # drums
    if every(8):
        bd()
    if every(8, 4):
        sn(75)
    if euclid(step, 7, 16):
        hh(35 + rand(30))

    # a new chord every bar, voiced close to the one before
    c = chord(walk(bar, [I, IV, VI, V]), 4, -1)
    if every(16):
        midi2(voicelead(c, 50, 74), 60, length=1)

    # bass: the root of that chord
    if euclid(step, 3, 8):
        midi3(c[0] - 12, 95, 1/8)

    # a melody in the style of `tune`, and a canon that answers it
    hit = euclid(step, 5, 8)
    c2 = canon(deg(markov(tune, hit)), hit, lag=4, interval=-7)
    if hit:
        midi4(c2[0], 70 + rand(20), 1/8, octave=1)
        midi(c2[1], 60, 1/8, octave=1)
