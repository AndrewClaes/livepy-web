# Taneyev's Canon Formulas: a reference for LivePy

> **Purpose.** This file collects the formulas from Sergei Taneyev's *Doctrine of the Canon* (Moscow, 1929) and from the Soviet theorists who extended it, rewritten so they can be turned into Python functions for LivePy. It is meant for two readers: a human who wants to understand the ideas, and a coding agent (Claude CLI) that has to implement them.
>
> **Source.** Paul Richard Grove II, *Sergei Ivanovich Taneev's "Doctrine of the Canon": A Translation and Commentary* (PhD diss., University of Arizona, 1999), http://hdl.handle.net/10150/283986. Section numbers (§) refer to Taneyev's text in Grove's translation.
>
> **Status.** Every test vector in §9 comes from a worked example in the source. All of them pass against a reference implementation. Items marked **[derived]** are generalisations by the author of this file, checked against Taneyev's examples but not stated by him.

---

## 1. Background in one minute

Taneyev (1856–1915) taught counterpoint at the Moscow Conservatory; Scriabin and Rachmaninov were among his students. In *Convertible Counterpoint in the Strict Style* (1909) he showed that the rules of double counterpoint can be written as integer arithmetic. *Doctrine of the Canon* applies that arithmetic to canon.

The key insight: **a canon is a contrapuntal combination that has to stay correct after it is shifted.**

- When a Risposta (the imitating voice) repeats material that was first heard against the Proposta (the leading voice), the same two melodic fragments meet again, but transposed relative to each other.
- The first meeting is the **original combination**; it always involves the Proposta. Every later meeting is a **derivative**.
- The amount by which the vertical intervals change between original and derivative is one integer, the **index Jv** (*index verticalis*).
- So writing a canon comes down to this: work out Jv from the entry plan, then compose the Proposta so that every vertical interval `x` is valid both as `x` and as `x + Jv`.

That makes it a very good fit for algorithmic composition: the entry plan sets the constraints, and the constraints can be checked automatically.

---

## 2. Conventions (read before implementing anything)

### 2.1 Interval numbers (diatonic, zero-based)

| Interval | unison | 2nd | 3rd | 4th | 5th | 6th | 7th | octave | 9th | 10th | 11th | 12th |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Taneyev number | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |

- An interval is the **number of diatonic steps**, so the conventional name minus 1.
- **Negative interval:** the upper voice has crossed below the lower voice.
- The system is **diatonic and quality-blind**: it does not tell major from minor. In LivePy, store pitches as **scale-degree integers** and map them to MIDI through the current scale only at output (see §8).

### 2.2 Entries and signs

- `m` = first interval of entry (Proposta → first Risposta). Taneyev always counts it as positive.
- `n` = second interval of entry (the derivative one). It is **positive when it goes in the same direction as `m`** and **negative when it goes the opposite way**.
- `//P` = the Proposta's return in an infinite canon; `//R1` = R1's return, and so on.

### 2.3 Orders of canon

- **First order:** all time distances between entries are equal. Handled with vertical-shifting counterpoint (Jv).
- **Second order:** at least one time distance differs. Handled with horizontal-shifting counterpoint, which Taneyev implements with an **imaginary voice** (§6).

### 2.4 Shift types

- **Direct shift:** the voices do not cross in the derivative.
- **Inverse shift:** the voices swap places (classic "double counterpoint").
- **Mixed shift:** partial crossing.

---

## 3. Core functions

### 3.1 `derive_interval(x, jv) -> int`

```
x' = x + Jv
```

The vertical interval in the derivative combination. A negative result means the voices are crossed. This is the basic operation of the whole system (*Convertible Counterpoint* §27; used throughout *Doctrine*, e.g. §§ 86–89: at Jv=1 the third becomes a fourth, 2+1=3; at Jv=−2 the sixth becomes a fourth, 5−2=3).

### 3.2 `is_consonant(x) -> bool` and `is_perfect(x) -> bool`

```
consonant  = abs(x) % 7 in {0, 2, 4, 5}      # unison/8ve, 3rd, 5th, 6th
perfect    = abs(x) % 7 in {0, 4}
imperfect  = abs(x) % 7 in {2, 5}
```

- In two voices the fourth (3) counts as a dissonance.
- **Structural rule:** two consonances of the same type (both perfect or both imperfect) are a "group 1" distance apart (`{0,3,4,7}` mod 7). Consonances of different types are a "group 2" distance apart (`{1,2,5,6}` mod 7). The only exception is −4 against +4. This is why double counterpoint at the 10th (Jv = −9) turns perfect into imperfect and vice versa.

### 3.3 `jv_general(orig_late, orig_early, der_late, der_early) -> int` **[derived, recommended]**

Taneyev's sign conventions are fiddly. This function computes Jv straight from the **transpositions** of the voices involved and reproduces every result Taneyev gives (see tests).

**Inputs.** Each argument is the transposition, in scale degrees relative to the Proposta, of the voice that plays a given section:

- In the **original** combination, `orig_late` holds the later section (normally the Proposta, transposition 0) and `orig_early` holds the earlier section (the Risposta).
- In the **derivative**, `der_late` and `der_early` are the voices that play those **same two sections** when they meet again.

```python
def jv_general(orig_late, orig_early, der_late, der_early):
    s = sign(orig_late - orig_early)          # +1 if the late-section voice is the upper voice
    return s * ((der_late - der_early) - (orig_late - orig_early))
```

**Why use it.** It works for any number of voices, for canonic sequences (give `//P` a non-zero transposition) and for multi-voice derivatives, with no sign juggling. Taneyev's shortcut formulas below are special cases of it.

### 3.4 Validating a vertical: `check_vertical(x, jvs) -> bool`

```
valid if is_consonant(x) and all(is_consonant(x + jv) for jv in jvs)
```

- This is a simplified strict-style check: every simultaneity must survive every index the original combination is subject to.
- Taneyev's full rules also cover tied dissonances (suspensions), passing tones, and a ban on parallel perfect intervals in both original and derivative. Each index has its own table in *Convertible Counterpoint* (e.g. at Jv=−11 a tie on a 6th is allowed only in the upper voice). Add those rules later if needed.

### 3.5 Limit intervals

- **Direct shift with a negative Jv:** the voices in the original must never come closer than `abs(Jv)` (notation `abs(Jv)<`). Otherwise they cross in the derivative.
- **Inverse shift:** there is a matching maximum distance (notation `>`).
- In an infinite canon this limit moves up an octave (e.g. 14 instead of 7), which is why canons at the octave, ninth and tenth are good beginner exercises (§26).

### 3.6 Octave equivalence and combining indices

- For **positive** indices, Jv and Jv + 7 follow the same rules (*Convertible Counterpoint* §47).
- `combine_indices(jv_a, jv_b) = jv_b − jv_a`: if an original allows two shifts, take the derivative at `jv_a` as a new original; its shift to `jv_b` has this index (§47: −3 and −7 give −4).

---

## 4. Two-voice canon (Taneyev §§ 19–68)

| Function | Formula | Notes |
|---|---|---|
| `jv_infinite(m)` | `Jv = −2m` | §25. Infinite canon, Proposta returns on the same degree. At the 8ve gives −14, at the 9th −16, at the 10th −18. |
| `entry_from_jv(jv)` | `m = abs(Jv)/2`; if `abs(Jv)` is odd, add 7 first, then halve | §29. Example: Jv=−13 gives m=10 (canon at the 11th). |
| `jv_sequence(m, n)` | `Jv = −m + n` (n signed by direction) | §§35–37. General formula for canonic sequences. `−2m` is the case n=m. |
| `n_from_jv(m, jv)` | `n = m + Jv` | §40. Choose any first entry plus a target index to get the second entry. The sign gives its direction. |
| `swap_voices(jv, inverse)` | inverse shift: Jv unchanged; direct shift: −Jv | §§30, 33. Start the same canon with the other voice. |

**Facts useful for search and pruning:**

- `m = 0` gives `Jv = 0`: plain simple counterpoint (§31).
- With a direct shift, canons only work at small intervals (m = 1, 2, 3 give Jv = −2, −4, −6). **Odd negative indices cannot give a direct shift** (§32).
- **A finite two-voice canon needs no Jv at all**: it is plain simple counterpoint (§16). Constraints only appear with infinite canons, sequences, or three or more voices.
- Sequences with both entries in the same direction (`−m + n`) are rare and awkward. The exception is `Jv = 0` (equal entries), which is common (§§38–39).
- **The canonic sequence is the useful case.** Taneyev calls the plain infinite canon monotonous and mainly a teaching tool, while sequences are "material for episodes in fugue" (§§34, 50).

**Graphical method (§41), for a UI or a visual check:**

1. From the entry of `//P`, measure back the first interval of entry, in the opposite direction.
2. The interval between that point and the Risposta's entry is Jv: positive if it lies in the same direction as `m`, negative otherwise.
3. If the Proposta's entry note falls **inside** that interval, the shift is inverse; outside, it is direct.

---

## 5. Multi-voice canon, first order (§§ 69–115)

### 5.1 Structure

- **Originals** are the combinations P + Rᵢ. **Derivatives** are every pair of Rispostas that meet with the same time offset.
- `count_originals_finite(voices) = voices − 2`: the Proposta against the **last** Risposta is always simple counterpoint, because it is never repeated (§75).
- Number of derivatives of an original = the number of Rispostas that have not yet entered (§73).

### 5.2 Index of any original/derivative pair

```
Jv(P+Ri  vs  Rj+Rk) = −I(P, Ri) + (±I(Rj, Rk))
```

- Here `I` is the interval of entry, signed by direction relative to the first entry (§§76, 107).
- In a four-voice canon the original P+R1 has a **double index** `Jv' = (Jv'1, Jv'2)`: one for R1+R2 and one for R2+R3.
- Example (§107): entries m=4, then 4 in the same direction, then 3 in the opposite direction. This gives `Jv'1 = −4+4 = 0`, `Jv'2 = −4−3 = −7`, and `Jv'' (P+R2) = −8+1 = −7`.
- `jv_general` (§3.3) computes all of these from transpositions directly.

### 5.3 Generating entries

- `n = m + Jv` (§79). Pick the first entry freely, choose the index, and derive the next entry.
- Example: R1 a 2nd above (m=+1) at Jv=−9 puts R2 a 9th below R1 (n=−8).

### 5.4 Classification and symmetry (§§82–83)

- `count_three_voice_canons = r × s`, with `r` the possible first entries and `s` the possible indices. Taneyev tabulates them in a table ordered by index: 0, 1, −1, 2, −2, …
- **Reversing the order of entries:** a direct-shift index becomes −Jv; an inverse-shift index stays the same.
- For an **even** inverse index, the table is symmetric around the group where `m = n = abs(Jv)/2`.

### 5.5 How to compose one (§77): the core loop for a generator

1. Compose section A of P and copy it into R1 at the entry transposition.
2. Write P's next section against R1 under the required Jv (it must satisfy `check_vertical`).
3. Copy every completed section into all Rispostas that have entered.
4. Each new P section must (a) form valid n-voice counterpoint with all sounding Rispostas, and (b) satisfy its Jv against R1.
5. Against the last Risposta, P is simple counterpoint.
6. Repeat until the imitation ends.

### 5.6 Index frequency in the repertoire

**Jv = −11** (double counterpoint at the 12th) is the most common index in strict-style canons, more common even than −7 (8ve). Canons at the 5th and the octave require it (§78). Useful as a default weight for a stochastic generator.

---

## 6. Second order: the imaginary voice (§§ 51–68, 97–105, 112–113)

When time distances differ, a derivative pair (e.g. R1+R2, or R+//P) may have **no real original**. Taneyev then builds one with an **imaginary voice** that is never heard: the Proposta is composed against it as if it were real.

```
imaginary_voice(P, R1, target):
    entry_time  = t(target) − (t(R1) − t(P))      # same time distance as P→R1, measured back
    entry_pitch = target pitch, measured back by the P→R1 interval (mirrored direction)
    length      = t(R1) − t(P)                     # runs until the target voice enters
```

- **Two voices:** `target = //P`. **Three voices:** `target = R2`. **Four voices:** lay off from P the time and interval distance of each derivative pair. If you land on a real Risposta, the original is real (compute its Jv); otherwise you need an imaginary voice there.
- `hard_zone_length(d1, d2) = min(d1, d2)`: the stretch where P has to work against both the real Risposta and the imaginary voice. The shorter it is, the easier the canon. Real canons of this type start with close imitation for exactly this reason (§54).
- **Practical freedom:** the exact distance R → //P need not be fixed in advance. You can delay the imaginary voice's entry to a point where the counterpoint works; after that, //P's entry is fixed (§55).
- **Four-voice distance patterns** (§112): `aba`, `aab`, `abb`, `abc`, each split further by whether two neighbouring distances add up to the third.

---

## 7. Infinite multi-voice canon (§§ 116–194)

- `count_originals_infinite = number of Rispostas`; each original has at most that many derivatives (§125). Unlike the finite canon, P + the last Risposta **is** an original here.
- **Simplest case:** if all primary intervals of entry except one are equal (`m`, same direction), all originals share one index (§§129–131):
  ```
  jv_equal_entries(k, m) = −k · m      # k = number of voices: −2m, −3m, −4m
  ```
- **Sequences [derived]:** with k voices, equal intervals m and target index Jv, //P shifts by
  ```
  sequence_shift(k, m, jv) = jv + k·m      # positive = in the direction of m; 0 = proper infinite canon
  ```
  Checked against §141: k=3, m=2, Jv=−7 gives −1 (one step opposite); m=3, Jv=−7 gives +2; m=3, Jv=−9 gives 0.
- **Second-order infinite canon with Jv = 0** (§151): lay the primary intervals off backwards, once from R2, twice from //P, three times from //R1. The resulting points are the imaginary voices.

---

## 8. Implementation notes for LivePy

- **Pitch model.** Keep everything in scale degrees (ints). Convert at the end:
  ```python
  def degree_to_midi(deg, scale=(0,2,4,5,7,9,11), root=60):
      octave, step = divmod(deg, len(scale))
      return root + 12*octave + scale[step]
  ```
  Taneyev's arithmetic assumes 7-step scales. For other scales, either use Korchinsky's semitone variant (§10.3), or treat `len(scale)` as the "octave" (replace every 7 with `len(scale)`). The second option is **experimental** and not in the source.
- **Time model.** Store sections as lists of `(duration, degree)`, with entry offsets on the LivePy pulse grid. First order = equal offsets.
- **Suggested module.** One `taneyev.py` in the functions layer:
  - pure functions from §§3–7 and §10, with no dependencies
  - a `CanonPlan` dataclass (entries as `(time, transposition)`) with methods `originals()`, `derivatives()`, `indices()` and `imaginary_voices()`
  - a generator that fills P section by section with `check_vertical`, using random choice or backtracking
- **Live-coding angle.** Changing `m` or `Jv` on the fly derives a new entry plan instantly (`n = m + Jv`). Korchinsky's `Q = N + M` predicts the resulting harmony **before** a voice sounds, which is useful for a TUI preview.

---

## 9. Test vectors (all taken from the source)

```python
# two voices
assert [jv_infinite(m) for m in (0, 1, 7, 8, 9)] == [0, -2, -14, -16, -18]
assert entry_from_jv(-13) == 10 and entry_from_jv(-14) == 7
assert jv_sequence(3, -4) == -7          # §35
assert jv_sequence(1, 3) == 2            # §38
assert jv_sequence(3, 3) == 0            # §39
assert n_from_jv(5, -7) == -2            # §40
assert combine_indices(-3, -7) == -4     # §47
# three / four voices
assert jv_sequence(6, 8) == 2            # §76
assert n_from_jv(1, -9) == -8 and n_from_jv(4, -9) == -5   # §80
# general function reproduces Taneyev
assert jv_general(0, -5, -5, 0) == -10   # 2-voice infinite, m=5
assert jv_general(0, -6, -6, -14) == 2   # §76
assert jv_general(0, 3, 3, -1) == -7     # §35
assert jv_general(0, 1, 1, -7) == -9     # §80
assert jv_general(0, -4, -4, -8) == 0    # §107 Jv'1
assert jv_general(0, -4, -8, -5) == -7   # §107 Jv'2
assert jv_general(0, -8, -4, -5) == -7   # §107 Jv''
# infinite multi-voice
assert jv_equal_entries(3, 3) == -9
assert sequence_shift(3, 2, -7) == -1 and sequence_shift(3, 3, -7) == 2 and sequence_shift(3, 3, -9) == 0
# Kopytman (§10.2): Mozart Requiem Kyrie
assert kopytman_chain([4, 4, 4, -10]) == (0, [0, -14], [0, 0, -14])
assert kopytman_generate(6, 0, [-14]) == [6, 6, -8]
# Korchinsky (§10.3)
assert [korch_q(7, m) for m in (4, -2, -2, 5, -2)] == [11, 5, 5, 12, 5]
assert [korch_q(12, m) for m in (7, -4, -3, 8, -3)] == [19, 8, 9, 20, 9]   # semitones
assert [korch_inv_simul(10, j) for j in (0, -1, 0, 1, 0, 3)] == [10, 8, 10, 12, 10, 16]
assert [korch_inv(4, j, m) for j, m in ((-2,-2), (-4,-2), (-2,2), (2,4), (3,1))] == [2, -2, -2, 4, 9]
assert korch_aug_dm(4, 2, 16) == 12 and korch_dim_dm(32, 4, 10) == 2
# Bogatyryov (§10.1)
assert list(bogatyryov_encircled_seq(11, 10, 4, 3).values()) == [-7, -14, -21, -7, -14, -7]
```

---

## 10. Extensions by Soviet theorists (Grove, Part II)

### 10.1 Bogatyryov: double canon (two simultaneous canons, voices P1, R1, P2, R2)

Pairwise indices, `m1` = interval of entry of canon 1, `m2` = interval of entry of canon 2.

**Layered** (canon 1 above canon 2):

| Pair | Jv |
|---|---|
| P1+R1 | −2·m1 |
| P1+P2 | −m1+m2 |
| P1+R2 | −m1−m2 |
| R1+P2 | m1+m2 |
| R1+R2 | m1−m2 |
| P2+R2 | −2·m2 |

**Intersecting:**

| Pair | Jv |
|---|---|
| P1+R2 | −m1+m2 |
| P1+R1 | −2·m1 |
| P1+P2 | −m1−m2 |
| R2+R1 | −m2−m1 |
| R2+P2 | −2·m2 |
| R1+P2 | m1−m2 |

**Encircled:**

| Pair | Jv |
|---|---|
| P1+R2 | −m1+m2 |
| P1+P2 | −m1−m2 |
| P1+R1 | −2·m1 |
| R2+P2 | −2·m2 |
| R2+R1 | −m2−m1 |
| P2+R1 | m2−m1 |

**Double canonic sequence:** add derivative intervals `n1` and `n2`. Example, encircled sequence:

| Pair | Jv |
|---|---|
| P1+P2 | −m1+m2 |
| P1+R2 | −m1−n2 |
| P1+R1 | −m1−n1 |
| P2+R2 | −m2−n2 |
| P2+R1 | −m2−n1 |
| R2+R1 | n2−n1 |

**Simplification heuristics** (to keep every index at 0, ±7, ±14 or ±21):

- Set `m1 = m2`: layered gives only 0 and ±2m; intersecting gives only 0 and −2m.
- Encircled canon: separate `m1` and `m2` by an octave or more (e.g. 7 and 14 leave one effective index, −7).
- Sequences: make `m1+n1 = m2+n2`, or make them differ by exactly 14, with all sums divisible by 7.
- When P1+R1 and P2+R2 go in opposite directions, use `(m1+n1) − (m2+n2) = ±14`.

### 10.2 Kopytman: the chain method

Only neighbouring entries are needed. `M1..Mk` are the successive intervals of entry, signed relative to M1.

```
Jv1    = −M1 + (±M2)                  # the one "real" index
KJv_k  = −M_k + (±M_{k+1})            # "corrective" indices, k = 2 ..
row(P+R1) = cumulative sums: Jv1, Jv1+KJv2, Jv1+KJv2+KJv3, ...
generate:  M_{k+1} = KJv_k + M_k      (and M2 = Jv1 + M1)
```

- The indices of the other originals (P+R2, …) equal those of P+R1 **in magnitude**. They equal them in sign only if all Rispostas sit on the same side of the Proposta.
- Kopytman's **minimal interval of imitation** is the smallest first entry that keeps all Rispostas on one side, and so avoids mixed-sign indices. His charts give it per index; for example, a five-voice chain `(Jv, 0, −Jv)` at Jv=−11 needs m ≥ 8.

### 10.3 Korchinsky: a melodic theory (predict verticals from the Proposta alone)

This is probably the most directly useful one for a real-time generator. `N` = interval of entry, `d` = time distance of entry, `M` = melodic interval within the Proposta between a note and the note `d` earlier.

| Case | Formula |
|---|---|
| Basic | `Q = N + M(d)` gives the vertical interval at that point |
| Semitone version | same formula with N and M in semitones (12-TET), so intervals include their quality |
| Inverted Risposta, simultaneous entry | `Q = Q0 + 2J` (J = interval from the Proposta's first note to the current note) |
| Inverted Risposta, delayed entry | `Q = N + 2J − M` |
| Augmentation, factor k | measure M across `dm = d + (k−1)/k · d1` |
| Diminution, factor k | measure M across `dm = d − (k−1) · d1` |

- `d1` = time from the Proposta note that coincides with the Risposta's first note up to the note in question.
- Sign of M: ascending motion is positive when the Proposta is the upper voice and negative when it is the lower voice. Q is negative once the voices cross. N is always positive.

### 10.4 Timofeev and Skrebkov (representations rather than formulas)

- **Timofeev:** plot entries on a time × pitch grid. Original and derivative combinations show up as **parallel segments of equal length**, so related canons ("canonic twins") can be found by moving segments in parallel. A natural fit for a grid-based TUI view.
- **Skrebkov:** reduce a canon to its triad skeleton on strong beats, written as chord-tone numbers 1/3/5. Sequences then fall into two types: constant root motion and variable root motion. Useful for building canons on a harmonic progression rather than note by note.

---

## 11. What is *not* here

- Taneyev's per-index tables for tied dissonances and passing notes, from *Convertible Counterpoint in the Strict Style*. The English translation is by G. A. Brower (1962).
- The horizontal-shift index `Jh` from *Convertible Counterpoint*. *Doctrine of the Canon* replaces it with the imaginary-voice construction (§6).
- Grove's closing suggestion as an open research direction: apply these shifting-counterpoint techniques to free-style (non-strict) counterpoint and contemporary tonality.
