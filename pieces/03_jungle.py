# Jungle: brk slices a loop, smp plays a folder of samples by number.
#   brk(n) plays slice n of the loop. With Slices on "auto" there is one per 16th, so brk(step) plays it straight.
#   smp(n) plays sample n of the folder: 0 is the first file, in order of file name.
#   Every sample is a folder and a number, also for the drums: kit(folder="my kit").
# brk plays the folder "Loops" (loops/ when the page is built). Keys 6 and 7 open their editors:
# load your own breaks or a folder of samples there, or drop them on it.
# The mixer on the right has mute, solo and volume. Shift+7 mutes the break, from the code: brk.mute()
# sounds: Electric piano, Warm pad, Sub bass, Lead
from functions import *

tempo(170)
key("F", "minor")
brk.sound("Jungle", folder="Loops", loop=0)
smp.sound("Tight", delay=32)
fx.delay("Dub echo")
fx.reverb("Room")


def livecode():
    # the break: straight, rearranged every 4th bar, and a rising snare roll at the end of 8 bars
    if bar % 8 == 7 and beat >= 2:
        brk(20, 70 + step % 8 * 6, length=1/32, pitch=step % 8)
    elif bar % 4 == 3:
        brk(walk(step, [0, 1, 2, 3, 4, 5, 6, 7, 20, 21, 10, 11, 4, 5, 28, 29]))
    else:
        brk(step)

    # percussion from the folder, by number: shaker, hat and rim, and a zap before each phrase
    if euclid(step, 5, 8):
        smp(walk(step, [8, 2, 8, 5]), 35 + rand(30))
    if every(64, 60):
        smp(12, 80, reverse=True)

    c = chord(walk(bar2, [I, VI, III, VII]), 4, -1)
    if every(64):
        midi2(voicelead(c, 53, 77), 40, length=4)
    if every(32) or every(32, 20):
        midi3(c[0] - 12, 100, 1/2)
