# Taneyev's *Convertible Counterpoint*: the rule engine for LivePy

> **Purpose.** This is the companion to `TANEYEV_CANON_FORMULAS.md`. That file explains *which* index (Jv) a canon needs. This one explains *what that index allows*: which intervals may stand on strong beats, which can be suspensions, which motions are forbidden. It also adds the horizontal (time) shift, Jh. Together the two files describe a complete constraint system for generating strict-style canons and invertible counterpoint.
>
> **Source.** Serge Ivanovitch Taneiev, *Convertible Counterpoint in the Strict Style* (Moscow, 1909). English translation by G. Ackley Brower (Boston: Bruce Humphries, 1962); scan at archive.org/details/convertiblecount00tane. Section numbers (§) refer to that book.
>
> **Status.** Every test vector in §10 comes from a worked example or explicit statement in the book. All of them pass against `taneyev.py`, which ships with this file. Items marked **[formalised]** are compact algorithmic restatements by the author of this file. Taneyev states the rules in prose and tables; the functions reproduce his stated results (see the tests), but the wording is not his.

---

## 1. Why this book matters for code

Taneyev's central claim (Preface) is that counterpoint rules can be reduced to "a comparatively small number of general principles" using elementary algebra. His translator counts that ordinary textbooks cover 9 kinds of invertible counterpoint; Taneyev covers 23, plus triple counterpoint at any interval. He covers them **with equations instead of rule lists**.

The whole book rests on one idea:

> A combination must obey the rules of simple counterpoint **in the original and in every derivative at the same time.** Whatever limits the derivative imposes are copied back onto the original (§70).

So the engine is:

1. Take the original vertical interval `m`.
2. Compute each derivative interval `n = m + Jv`.
3. Apply the ordinary strict-style checks to every one of them.
4. Allow `m` only if all checks pass.

That is a simple loop, which is why it lends itself to code.

---

## 2. Conventions

Same as the canon file, plus the following.

- **Intervals:** diatonic steps, unison = 0, …, octave = 7. Negative means the voices are crossed (§§1–4).
- **Voice I and voice II:** Taneyev names the voices by their position in the **original**. Voice I is upper and voice II is lower, and they keep those names in the derivative.
  - Positive vertical shift: voice I moves **up**, voice II moves **down** (both widen the interval).
  - `Jv` = the algebraic sum of both shifts (§27).
- **Horizontal shift (Part Two):** voice I is the earlier-entering voice. Positive `h` moves voice I to the **left** and voice II to the **right** (both widen the time distance). `Jh` = the sum of both shifts (§352), measured in measures (fractions allowed).
- **Interval groups (§11):**
  - Group 1 = `{0, 3, 4}` mod 7. These come in perfect, augmented and diminished forms.
  - Group 2 = `{1, 2, 5, 6}` mod 7. These come in major, minor, augmented and diminished forms.
  - The perfect consonances fall in group 1, the imperfect consonances in group 2.

---

## 3. Interval arithmetic (Ch. I)

| Function | Formula | § |
|---|---|---|
| add/subtract intervals | ordinary integer arithmetic: `3+4=7`, `7−2=5`, `4−5=−1` (crossing) | 2–6 |
| `compound(x, k)` | `x ± 7k` (sign kept) | 7 |
| `reduce_interval(x)` | `divmod(abs(x), 7)` gives (simple interval, octaves) | 9 |
| successive series | the number line of intervals; consonances alternate perfect/imperfect; 4 and 5 are the only adjacent consonances | 11, 14 |
| distance rule | same-type consonances lie a group-1 distance apart, mixed types a group-2 distance apart. The only exception is +4 against −4 (distance 8) | 15–16 |

---

## 4. The vertical shift (Ch. II–III)

### 4.1 The master equation

```
m + Jv = n        (§31)
m = n − Jv        (§61a: which original gives this derivative?)
Jv = n − m        (§61b: which index is this pair at?)
```

**Corollaries (§32):**

- From the unison you get `n = Jv`.
- From `m = −Jv` you get a unison.
- In double counterpoint the mapping is symmetric. For example, at Jv=−7 the fourth becomes a fifth and the fifth becomes a fourth.

**Entrance intervals (§67):** `m` and `n` need not sound together. The interval between the two voices' first notes works too, which is handy for stretto. Example: `−4 + 6 = 2`.

### 4.2 Shift type of a single interval: `shift_type(m, jv)` (§34)

| Condition | Shift |
|---|---|
| `m` and `Jv` have the same sign | direct |
| opposite signs, `abs(m) > abs(Jv)` | direct |
| opposite signs, `abs(m) < abs(Jv)` | inverse |
| opposite signs, `abs(m) = abs(Jv)` | unison |

Some intervals direct and some inverse within one passage = a **mixed** shift.

### 4.3 Limiting intervals (§§37–42)

- **Positive Jv:** always a direct shift, so no limit is needed.
- **Negative Jv, direct shift (`Jv<`):** the original intervals start at `abs(Jv)`. The voices must not come closer than that.
- **Negative Jv, inverse shift (`Jv>`):** the original intervals run from 0 to `abs(Jv)`. The voices must not move further apart than that.

### 4.4 The working set of indices (§§46–56)

The 21 indices `6, 5, …, 1, 0, −1, …, −14` cover everything; anything beyond them is an octave copy. Taneyev arranges them in **seven columns**, one per interval class: each column holds a lowest positive index, a middle negative one and an upper negative one, 7 apart.

- **Octave equivalence:**
  - Positive indices: Jv and Jv+7 obey the same rules (§47).
  - Negative indices: Jv = −7 also covers −14 and −21; only the limiting interval grows (§50).
- **Middle to outer:** a combination written at a middle index gives a valid derivative at both outer indices of its column (shift one voice by an octave). The reverse does not hold (§56).
- **Pairs of columns:** the columns pair up so that the lowest indices sum to 7. Swapping original and derivative moves a combination to the partner column (§§58, 68).
- **Swapping original and derivative (§68):**
  - direct-shift Jv becomes −Jv
  - inverse-shift Jv stays the same

### 4.5 The two index groups (§§57, 99–103), the most important rule in the book

`index_group(jv)` = the group of the interval the index equals:

- **Group-1 index** (abs(Jv) mod 7 in `{0, 3, 4}`, e.g. −7, −11, ±3, ±4): every fixed consonance keeps its quality (perfect → perfect). Similar motion is allowed.
- **Group-2 index** (abs(Jv) mod 7 in `{1, 2, 5, 6}`, e.g. −9, ±2, ±5, −12): every fixed consonance **swaps quality** (perfect ↔ imperfect). So **imperfect consonances in the original must be treated like perfect ones** (§101):
  - no similar motion
  - no contrary motion from a consonance to its compound
  - no repeated equal intervals on adjacent strong beats
  - alternate types where possible

  The one oddity, Jv = −8, follows the same rule because its only fixed consonance is the fifth (§103).

---

## 5. Building the rule table for any index (Ch. IV–VI)

This is the "General Table of Indices", computed instead of memorised.

### 5.1 Classify every original interval: `classify(m, jv)` (§96)

| Original | Derivative | Class | Use in the original |
|---|---|---|---|
| consonant | consonant | **fixed consonance** | free on strong beats (subject to §4.5 and §5.4) |
| consonant | dissonant | **variable consonance** | treat it as the dissonance it will become: only as a suspension (if the derivative allows one) or as a passing/auxiliary note |
| dissonant | dissonant | **fixed dissonance** | suspension only if allowed in **both** (most restrictive sign wins) |
| dissonant | consonant | **variable dissonance** | keeps its own dissonance rules. If the derivative consonance is **perfect** (Taneyev marks it `p`), add the perfect-consonance limits: no similar motion into it, no parallels (§§140–145) |

Use `original_range(jv)` (§4.3) to list the intervals that matter. `fixed_consonances(jv)` then reproduces Taneyev's table in §108. Known checks:

- −9 and −4> have no variable consonances.
- −11 has exactly one variable consonance: the sixth (5).
- −8 and −10 have exactly one fixed consonance each.

**Practical tip (§107):** for exercises, pick indices with at least three fixed consonances.

### 5.2 Suspension rules of simple counterpoint: `suspension_ok(x, voice)` [formalised from §§79–90]

- A tied note always resolves **one step down**.
  - Voice I falling: `x → x − 1`.
  - Voice II falling: `x → x + 1`.
  - With signed intervals this stays correct when the voices are crossed (§89: the tie-signs of negative intervals swap position).
- A suspension is legal when:
  1. it resolves to a consonance, **and**
  2. the resolution is not a unison or octave. So 2nd → unison and 7th → octave are forbidden. **Exception:** the ninth (8) may resolve to the octave (§§81–82).
- **Result:**
  - Second: only in the lower voice.
  - Seventh: only in the upper voice.
  - Fourth and ninth: either voice.

Taneyev's notation, for reading the book: a bar above a number = tie allowed in voice I; a bar below = voice II; `(—)` = forbidden in that voice; `—x` = allowed, but the note of resolution must be a passing or auxiliary note (§§88–94).

### 5.3 Ties under one or more indices: `check_tie(m, voice, jvs)` [formalised from §§124–141]

```
for y in [m] + [m + jv for jv in jvs]:
    if y is dissonant:       require suspension_ok(y, voice)
    if y is consonant and its resolution (y∓1) is dissonant:
                             flag needs_x  (resolution note must be passing/auxiliary)
```

This one loop reproduces Taneyev's results:

- Jv=−11: the 11th (10) cannot be tied in the lower voice. In the derivative it would resolve 2nd → unison (§125).
- Jv=−9: the 4th loses its upper tie and the 9th loses its lower tie (§128).
- Jv=+5: the 2nd cannot be tied at all, only used as a passing note (§126).
- Jv=−11: the sixth (a variable consonance) may be tied only in the lower voice, with `x` (§134).

### 5.4 Motion and placement rules [formalised]

- `similar_motion_ok(prev, cur, jvs)`: similar motion into an interval that is perfect **in any version** is forbidden (§§74, 102, 143). A vertical shift never changes which way each voice moves, so one check covers all derivatives.
- **Parallel dissonances** that become perfect consonances are always bad (§143).
- `unison_on_accent_ok(m, jv)`: an interval equal to `−Jv` becomes a unison, so keep it off strong beats except at the start and the end (§105).
- **Preparation (§§86, 132, 146):**
  - A dissonance resolving to a perfect consonance may not be prepared by that same perfect consonance.
  - Two extra rules apply to variable intervals:
    1. A variable consonance whose free note is approached by step from above may not be prepared by a dissonance that becomes perfect.
    2. At group-2 indices, a variable dissonance may not be prepared by a fixed consonance of the same size as its resolution.
- **Symmetry shortcut (§§149–151):** for an inverse-shift index, any two original intervals that sum to `abs(Jv)` share the same tie-signs, mirrored. For an even index, the central interval `abs(Jv)/2` is always fixed. This halves the work when building tables.

### 5.5 Simple-counterpoint baseline (Ch. IV)

The derivative checks sit on top of the ordinary strict-style rules, which a LivePy validator also needs:

- no similar motion into a perfect consonance
- no fifths or octaves on adjacent strong beats (2nd species) or adjacent weak beats (4th species)
- no unison on strong beats except at the start and the end
- no long runs of parallel 3rds or 6ths
- passing notes on weak beats (at most a half note), auxiliaries at most a quarter note, no auxiliary note taken from the unison (§§72–80)
- tied notes: the preparation is never shorter than the suspension; the suspension may be equal or half its length, never a quarter (§87)
- in more than two voices the fourth between upper voices counts as a consonance, and the 9th → 8ve only against the bass (§83)

---

## 6. Compound indices (Ch. IX)

One original, several derivatives: `Jv = a, b, c`.

- **Rule:** take the **union of the restrictions**, i.e. for each interval keep the strictest sign (§§190–192). In code: pass the whole list to `check_tie` / `similar_motion_ok`.
- **Stricter is fine (§115):** a combination written under stricter conditions than an index needs still shifts correctly at that index.
- **Free extra derivatives (§§113–117):**
  - Any combination without suspensions written at a group-2 index can also be shifted at −9 (or −16), because −9 keeps every consonance fixed.
  - Any combination at Jv=2 can also be shifted at −7 and −9.
  - Without similar motion, a combination shifts at every index whose fixed consonances include all the consonances it uses.
- **Trade-off (§118):** "the number of derivatives … is in inverse proportion to the musical resources employed." More derivatives means a more monotonous original.
- **Polymorphous counterpoint (§193):** shifting at *every* index at once is impossible; no interval survives on a strong beat. `polymorphous_possible(range(-14, 7))` returns `False`.

---

## 7. Duplication in parallel 3rds, 6ths and 10ths (Ch. X)

- At indices that equal an imperfect consonance (`±2, ±5, −9, −12`), you can **play the original and the derivative at the same time**. This gives three voices, two of them in parallel 3rds, 6ths or 10ths (§119). Notation: `I^(d=−9) + I + II`.
- Without suspensions, every combination works with doubling at −9 (§122).
- **Extra rule:** no ninth (8 or −8) between the upper and the middle voice; it is only allowed against the bass (§§195–200). For each doubling, find the original interval that turns into a ninth with `m = n − Jv` and forbid its offending tie.
- Up to six voices are possible by doubling two or three voices at once (Ch. XV).

**For LivePy:** a cheap way to thicken a two-voice line. Write once at −9 and the doubled versions come for free.

---

## 8. Three voices (Ch. XI–XV)

- **Voices:** I = highest, II = middle, III = lowest. The middle voice carries a double sign: one for its pairing with I, one for its pairing with III (§241).
- **Three pair indices:**
  - `Jv'` = I+II
  - `Jv''` = II+III
  - `JvΣ` = I+III
  - `jv_sum3`: **`JvΣ = Jv' + Jv''`** (§244). Only two are free. One may be 0. Two cannot be 0 unless all three are.
  - This holds for **one** derivative only. Once several derivatives are combined, `JvΣ` is no longer the sum (§281).
- **Six possible voice orders** in the derivative (§248).
- **Method:** split the three-voice texture into its three pairs, give each pair its index, and apply §5 to each pair. Exceptions: fourths between upper voices may be consonant, and the 9th may only sound against the bass (§§249–258).
- `triple_counterpoint(a)`, the **general formula** for triple counterpoint at interval `a` (§285):
  ```
  Jv'  = −a, a
  Jv'' = −a, a
  JvΣ  = a, −a, −2a
  ```
  At the octave this collapses to `Jv' = Jv'' = JvΣ = −7`, which is why triple counterpoint at the octave needs no compound index (§286). At other intervals you get **three derivatives instead of five** (§293).

---

## 9. The horizontal shift and the basic version (Part Two)

### 9.1 Formulas (Ch. XVII)

```
a + Jh = b     (§360)   a, b = time distance between entries in original / derivative, in measures
Jh = b − a
```

- **Shift type (§362):** same logic as the vertical shift. Same signs give a direct shift (entry order kept). Opposite signs with `abs(a) < abs(Jh)` give an inverse shift (entry order swapped).
- **Jh = 0 (§364):** simple counterpoint. A vertical shift at Jv=0 is pure horizontal shifting.
- **Double shifting:** both Jh and Jv at once (§§350, 354).

### 9.2 The basic version: how to compose a horizontal shift (Ch. XVI)

- Write a **two-voice canon P → R plus a free counterpoint Cp**. Then `Cp + P` is the original and `Cp + R` the derivative (§315).
- R need not form good counterpoint with P. It may be an **imaginary voice R....**: a copy of P that is never heard, which Cp has to fit (§§322–323). This is where the imaginary voice in the canon book comes from.
- **General formula (§§371–374):** the imaginary voice is P shifted by **`h = Jh`, `v = Jv`**. The imitation interval of the basic version *is* the vertical shift. Cp as outer voice gives a direct shift, Cp as inner voice gives an inverse shift (§329).
- **Three ways to work (§§376–378):**
  1. Write the canon P+R first, then add Cp. Best musical results.
  2. Write P and R.... first, then fit Cp. Needed when P is a given cantus firmus.
  3. **Section by section.** Write `Cp + P` for one section, copy that P section into R...., write the next Cp against R...., write the next P against Cp, and so on.
- **Generator note:** method 3 is a natural fit for code. It is a greedy loop that needs no lookahead beyond one section.
- **Difficulty (§327):** with a given cantus firmus, the problem gets harder the more dissonances P and R.... form together. Parallel 2nds or 7ths between them make it unsolvable.

### 9.3 Rhythmic constraints of shifting by part of a measure (§§334–335)

A shift of a fraction of a measure moves notes to other beats. Write the basic version so that:

- no tie becomes short–long
- no resolution of a suspension lands on a strong beat
- no passing note lands on a strong beat

Example: when shifting by half a measure, avoid passing notes on beat 3 in 4/4.

### 9.4 Three voices (Ch. XXI–XXIII)

- **`jh_sum3`: `Jh' + Jh'' = JhΣ`** (§446), exactly like the vertical case.
- The basic version needs **four voices**: canon plus two counterpoints (§436). Or use the section method with three real and three imaginary voices, one imaginary voice per non-zero Jh (§§440, 449).

### 9.5 Counterpoint "with and without rests" (Ch. XXIV)

A Flemish trick, heard in Pierre Moulu's *Missa sans pause*: one piece that also works when all rests longer than a half-measure are removed. Each phrase shifts left by the running total of removed rests, so the piece is a chain of horizontal shifts (§§482–486). `rest_removal_shifts([1, 0.5, 1.5])` gives `[1, 1, 2.5]`.

**For LivePy:** a live "drop the rests" toggle on a looping pattern.

---

## 10. Test vectors (all from the book; all pass in `taneyev.py`)

```python
assert compound(2) == 9 and reduce_interval(30) == (2, 4)                      # §§7-9
assert [derive_interval(m, -7) for m in (3, 4)] == [-4, -3]                     # §32
assert [derive_interval(m, -9) for m in (2, 7)] == [-7, -2]                     # §32
assert original_from_derivative(9, 4) == 5                                      # §62
assert original_from_derivative(-8, -11) == 3                                   # §62
assert jv_from_intervals(9, 7) == -2                                            # §63
assert jv_from_intervals(2, -9) == -11 and jv_from_intervals(2, -5) == -7       # §64
assert jv_from_intervals(7, 0) == -7 and jv_from_intervals(0, -4) == -4         # §64
assert index_group(-9) == 2 and index_group(-11) == 1                           # §57
assert variable_consonances(-9) == [] and variable_consonances(-4) == []        # §133
assert variable_consonances(-11) == [5]                                         # §134
assert variable_consonances(2, range(0, 12)) == [4, 11]                         # §134
assert fixed_consonances(-8) == [4]                                             # §103
assert len(fixed_consonances(-10)) == 1                                         # §97
assert check_tie(10, 2, [-11])[0] is False                                      # §125
assert check_tie(3, 1, [-9])[0] is False and check_tie(8, 2, [-9])[0] is False  # §128
assert check_tie(1, 1, [5])[0] is False and check_tie(1, 2, [5])[0] is False    # §126
assert check_tie(1, 2, [-2])[0] is False                                        # §127
assert check_tie(3, 2, [-4])[0] is False                                        # §129
assert check_tie(5, 2, [-11]) == (True, True)                                   # §134
assert similar_motion_ok(4, 2, [-9]) is False                                   # §102
assert sorted(duplication_indices()) == [-12, -9, -5, -2, 2, 5]                 # §119
assert jv_sum3(7, -11) == -4                                                    # §245
assert triple_counterpoint(7) == {"Jv'": [-7, 7], "Jv''": [-7, 7], "JvSum": [-14, -7, 7]}  # §286
assert not polymorphous_possible(list(range(-14, 7)))                           # §193
assert jh_from_distances(2, 0) == -2 and jh_sum3(3, -2) == 1                    # §§360, 447
```

---

## 11. Suggested validator pipeline for LivePy

```
validate(original_voices, jvs, jhs=None):
  for each strong beat:   m must be a fixed consonance for every jv   (or a legal tie, §5.3)
  for each tie:           check_tie(m, voice, jvs)
  for each weak beat:     dissonances / variable consonances only as passing or auxiliary notes
  for each motion:        if similar: similar_motion_ok(prev, cur, jvs)
                          if index_group(jv) == 2 for any jv: no similar motion at all
  for each strong beat:   unison_on_accent_ok(m, jv)
  limits:                 abs(m) >= abs(jv) for Jv< ;  abs(m) <= abs(jv) for Jv>
  if jhs:                 rhythmic checks of §9.3 for fractional shifts
```

- **Generator:** fill P section by section (canon file §5.5, or §9.2 method 3 here). Choose notes randomly or by weight, and backtrack on failure.
- **Defaults worth having:** Jv = −11 (most common in the strict style), −7 and −9.
- **Pitch model:** scale degrees in, MIDI out (canon file §8).

---

## 12. Not covered (yet)

- **Ornamental resolutions and the cambiata** (Ch. VII): extra freedoms; add once the basic engine works.
- **Exercise order and teaching sequence** (Ch. VIII): useful as presets.
- **Mode-specific accidentals:** the system is quality-blind. Augmented and diminished intervals (tritone, f–b) need a separate check against the actual scale (§333 uses key signatures for the imaginary voice).
- **Appendices A–D:** hundreds of worked examples, a good source of extra test cases if you OCR them into degree sequences.
