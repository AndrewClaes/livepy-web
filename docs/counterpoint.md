# Counterpoint and canons: Taneyev's ideas, and how LivePy uses them

LivePy's `canon()` and `counterpoint()` (how to use them: [functions.md](functions.md), one
line each: [cheatsheet.md](cheatsheet.md)) are built on two books by the Russian composer
and teacher **Sergei Taneyev** (1856–1915). This page summarises both books in plain
language and says what LivePy takes from each.

The full reference notes, with every formula and its section number in the books, are in
`extensions/counterpoint/`:

- `TANEYEV_CONVERTIBLE_COUNTERPOINT.md`: *Convertible Counterpoint in the Strict Style* (1909)
- `TANEYEV_CANON_FORMULAS.md`: *Doctrine of the Canon* (1929), plus the Soviet theorists after him
- `taneyev.py`: every formula as a small Python function, with test vectors taken from
  worked examples in the books. They all pass, and the LivePy tests run them.

The scanned books are in `docs/papers/`.

---

## 1. The big idea in one paragraph

Taneyev taught counterpoint at the Moscow Conservatory (Rachmaninov and Scriabin were his
students). He noticed that the rules of *invertible* counterpoint (two voices that still
sound right when you swap them) can be written as **simple sums with whole numbers**
instead of long lists of rules. Then he saw that a **canon** is the same problem: when a
follower repeats the leader, the same two bits of melody meet again later, moved against
each other. So writing a canon comes down to this: *write music that is still correct after
it has been moved.* That is a check a computer can do.

> A combination must obey the rules of simple counterpoint **in the original and in every
> derived version at the same time.** (*Convertible Counterpoint* §70)

---

## 2. Counting intervals the Taneyev way

- An interval is the **number of scale steps** between two notes: unison = 0, 2nd = 1,
  3rd = 2, 4th = 3, 5th = 4, 6th = 5, 7th = 6, octave = 7, 9th = 8, 10th = 9, 12th = 11.
  So it's the usual name minus one, the same way LivePy counts degrees (`deg(0)` = root).
- **Negative** = the voices have crossed (the "upper" voice is now below).
- **Consonant**: unison/octave, 3rd, 5th, 6th (`abs(x) % 7` in 0, 2, 4, 5). **Perfect**:
  unison/octave and 5th. In two voices the 4th counts as a dissonance.
- Two **families** of intervals (§11):
  - group 1 = unison/octave, 4th, 5th (the "perfect" family)
  - group 2 = 2nd, 3rd, 6th, 7th
- This counting doesn't tell major from minor (a 3rd is a 3rd). LivePy adds that back by
  judging the real notes in semitones (§8 below).

---

## 3. Moving voices against each other: the index Jv

The whole system rests on one sum (*Convertible Counterpoint* §31):

```
m + Jv = n        m = interval in the original,  n = interval after the move
```

**Jv** (*index verticalis*) is how far the two voices are moved against each other, added
up. Moving the upper voice up, or the lower voice down, makes Jv bigger. The three
classic kinds of invertible counterpoint are three numbers:

| Jv | the voices swap at… | what happens |
|---|---|---|
| **−7** | the octave | 3rd ↔ 6th, 5th ↔ 4th (so a 5th becomes a dissonance!) |
| **−9** | the 10th | perfect ↔ imperfect: octave ↔ 3rd, 5th ↔ 6th |
| **−11** | the 12th | 3rd ↔ 10th, 5th ↔ octave, but the 6th becomes a 7th |

Everything Taneyev builds on top comes from that one sum:

- **Fixed and variable intervals** (§96). An interval that is consonant before *and* after
  the move is *fixed*: it can be used freely. One that turns dissonant is *variable*: treat
  it as the dissonance it will become (only as a passing note or a suspension).
  - At −9 every consonance stays consonant.
  - At −11 only the 6th turns.
  - At −7 the 5th turns into a 4th.
- **The two index groups** (§§57, 99–103), the most important rule in the book.
  - At a group-1 index (−7, −11 …) perfect stays perfect.
  - At a group-2 index (−9 …) perfect and imperfect swap places, so the 3rds and 6ths of
    the original must be handled like 5ths and octaves: no similar motion into them, no
    two in a row.
- **The limiting interval** (§§37–42). For the voices to really swap, they must not move
  further apart than the index (an octave for −7). Otherwise the "swapped" voice is still
  on the same side.
- **Ties** (suspensions) (§§79–141). A tied note always resolves one step down.
  - In simple counterpoint the 2nd may only be tied in the lower voice and the 7th only in
    the upper voice.
  - Under an index, a tie must be correct in every version, and that rules out more:
    at −11 the 11th can't be tied in the lower voice.
- **Several indices at once** (§§190–192): take the strictest rule of each. "The more
  versions you want, the plainer the original has to be" (§118). Working in all of them at
  once is impossible: nothing would be allowed on a strong beat (§193).
- **Doubling** (§§119–122). At an index that is itself a 3rd, 6th or 10th (−9 above all),
  you can play the original and the moved voice *together*: a third voice in parallel 10ths
  or 3rds, for free.
- **Three voices** (§244): the indices of the three pairs add up: Jv(I+III) = Jv(I+II) +
  Jv(II+III). Triple counterpoint at any interval has one formula (§285).
- **The horizontal shift Jh** (Part Two): the same sum, but for *time*: moving a voice
  earlier or later by part of a bar. A shifted voice can be practised against an
  **imaginary voice**: a copy of the melody you never hear, which the new voice has to fit.

---

## 4. Canons (*Doctrine of the Canon*)

- A canon is a combination that has to stay correct after it is moved. The first time the
  leader (*Proposta*) and follower (*Risposta*) meet is the **original**; every later meeting
  of the same material is a **derived** version (a derivative), and Jv tells how much the
  intervals change in between.
- **A finite two-voice canon needs no index at all**: it is plain counterpoint, written bit
  by bit (§16). Constraints only appear with endless canons, sequences, or three or more
  voices.
- **Endless (infinite) canon**, the leader coming back on the same note: `Jv = −2m`
  (`m` = the interval of entry). So a canon at the octave works at −14, at the 9th at −16,
  at the 10th at −18 (§25).
- **Canonic sequence** (the leader comes back moved): `Jv = −m + n` (§§35–37). Taneyev calls
  the plain endless canon monotonous; sequences are "material for episodes in fugues".
- **More voices** (§§69–115): every pair of followers that meet again is another derived
  version, with its own index. With equal entries (`k` voices, each `m` steps apart) all
  pairs share one index: `−k·m` (§§129–131).
- **How to write one** (§77, the loop a generator uses):
  1. Write a bit of the leader and copy it into the follower.
  2. Write the leader's next bit against the follower.
  3. Copy again, and repeat.
  4. Every new bit must fit all followers that have come in.
- **Jv = −11** (double counterpoint at the 12th) is the most common index in strict canons;
  canons at the 5th and the octave need it (§78).
- **Unequal distances** between the entries need an **imaginary voice** (§§51–68): a voice
  that is never heard but that the leader is written against, so that a later meeting has
  an original to come from.
- **After Taneyev**, Soviet theorists added:
  - **Bogatyryov**: double canons (two canons at once), with an index for every pair of voices
  - **Kopytman**: a "chain" method that only needs neighbouring entries
  - **Korchinsky**: predicts each vertical interval from the leader alone, `Q = N + M`
    (entry interval + the leader's own movement over the time lag). That is exactly what a
    live generator computes.
  - **Timofeev and Skrebkov**: grid pictures, and triad skeletons on the strong beats

---

## 5. The strict-style rules themselves (the "simple counterpoint" underneath)

Taneyev's sums decide *which* rules apply where; the rules themselves are the usual
16th-century ones (*Convertible Counterpoint* Ch. IV):

- strong beats: consonances only
- no similar motion into a perfect consonance (5th, octave); no parallel 5ths or octaves
- second species: no 5ths/octaves on two strong beats in a row; a dissonance only as a
  passing note on a weak beat (in by step, out by step, the same direction)
- no unison on a strong beat except at the start and the end
- not too many parallel 3rds or 6ths in a row
- a tied note (fourth species) resolves one step down, to a consonance that is not the
  unison or octave (the 9th → octave is the exception)
- in three or more voices the 4th between upper voices is consonant, and the 9th → octave
  only works against the bass

---

## 6. What LivePy does with all this

**The key step: let the computer check instead of using tables.** Taneyev's tables (fixed
and variable intervals, tie signs per index) exist so that a *person* can know in advance
which notes will still be correct after the move. A computer can just **try every candidate
note and check every version for real**:

- **`canon()`** writes the leader one note at a time. A follower is the leader moved in
  time and pitch, `follower(t) = leader(t − lag) + interval`, so every candidate note is
  checked in every place it will ever sound:
  - as the leader now
  - as each follower later, against the notes already known there
  These later meetings are exactly Taneyev's derived versions, including the
  follower-against-follower pairs of a multi-voice canon (§5.2 of the canon notes). It is
  Taneyev's section-by-section method (§77 / *Convertible Counterpoint* §9.2, method 3),
  shrunk to single notes: no planning ahead is needed, so it can run live.
- **`counterpoint()`** adds voices to a given line. `flip=` is Taneyev's index:
  - `flip=7` = Jv −7, `flip=9` = −9, `flip=11` = −11
  - every candidate is also checked in the swapped version
  - the voices are kept within the limiting interval, so `swap=True` really swaps them
  - `double=9` is Taneyev's doubling in 10ths, judged as a real third voice
- **The vertical index never has to be worked out.** Moving a whole voice never changes
  which way it moves, so checking the real notes of each version covers the group-1 and
  group-2 rules (§4.5 of the counterpoint notes) automatically.
- **Where the theory still helps: choosing settings.** When the followers have different
  intervals, two followers meet each other at an index of their own. `canon()` works it
  out and counts the fixed consonances within the octave. Fewer than 2 means almost
  nothing fits; measured: 6–50 % broken notes, against almost none otherwise. Then it
  warns in the LOG. It's Taneyev's practical tip (§107), turned into a live warning.
- **Degrees for melody, semitones for harmony.** Melodies move in scale degrees of the
  current key, like Taneyev's numbers. But consonance is judged on the real notes in
  semitones. That fixes the one weak spot his notes admit (§12, "quality-blind"): a
  diminished 5th or a tritone is caught, and it works in any scale, pentatonic included.
- **Scores, not just yes/no.** Each rule has a weight: very high for the strict rules, low
  for taste (big leaps, repeated notes). The cheapest note wins, with a little chance among
  equals. There is always an answer, so the music never stops.
  - It looks one note ahead, two when it smells trouble, to avoid dead ends.
  - Measured over 20,000+ notes in 18 settings: 3 broken strict rules for 2–3 voices
    and `counterpoint()`; 3–8 % for close 4-voice canons (the 4-voice canon at the
    octave is clean). About 0.2 ms per note.
  - Cadences (`phrase=`) are planned ahead: a note that will sound in a follower under
    the leader's cadence should fit the tonic chord. With 2 voices the tonic is reached
    ~95 % of the time, with 3 voices ~40 %.

**Not (yet) in LivePy**, though the books cover them:

- ties and suspensions (fourth species) and the cambiata (Ch. VII)
- the horizontal shift by part of a bar (the rhythm checks of §9.3)
- double canons
- counterpoint "with and without rests"
- Taneyev's teaching order as presets

The formulas for all of these are in `taneyev.py`, ready for when we add them.
