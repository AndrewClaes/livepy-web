# Sounds and effects from the code: midi.sound(), kit(), fx.delay(), fx.reverb(), fx.master(), .send().
# Press 3 (outside the editor) to see the code turn the knobs of midi3.
# sounds: Glass bells, Warm pad, Acid bass, Pluck
from functions import *

tempo(112)
key("A", "minor")

kit("Boom kit")
kit("sn", "rim", reverb=45, delay=25)
fx.delay("Dub echo", feedback=78)   # try "Tape echo", "Cross rhythm" or "Shimmer"
fx.reverb("Hall", decay=4.5)
fx.master("Glue")                   # try "OTT", or fx.master("OTT", depth=127)
midi2.send(reverb=32)               # the mixer's sends: on top of the sound's own To reverb


def livecode():
    # drums; the kick gets a little higher every bar, four bars long
    if every(16) or every(16, 10):
        kit("bd", tune=bar % 4 - 3)
        bd()
    if every(16, 8):
        sn(80)
    if euclid(step, 9, 16):
        hh(30 + rand(35))

    # an acid line: the filter opens and closes over four bars
    midi3.sound(lp=lfo(64, 38, 83), env=lfo(48, 1, 4))
    if euclid(step, 11, 16):
        midi3(deg(walk(step, [0, 0, 7, 0, 3, 0, 4, 6])) - 24, 70 + 40 * (step % 4 == 0), 1/16)

    # chords, one every two bars; the high-pass opens up in the last bar of eight
    midi2.sound(hp=70 if bar % 8 == 7 else 0)
    if every(32):
        midi2(voicelead(chord(walk(bar2, [I, VI, III, VII]), 4, -1), 50, 74), 55, length=2)

    # a few plucks; only the last one of each bar goes to the delay
    midi4.sound(delay=89 if step % 16 > 11 else 6)
    if euclid(step, 5, 16, 2):
        midi4(deg(walk(step, [7, 9, 11, 14, 9])), 75, 1/16)

    if every(64, 32):
        midi([deg(4), deg(9)], 60, 1/2, octave=1)
