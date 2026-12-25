"""Reference implementation used to verify every test vector in TANEYEV_CANON_FORMULAS.md."""


def sign(x):
    return (x > 0) - (x < 0)


def jv_general(orig_late, orig_early, der_late, der_early):
    s = sign(orig_late - orig_early)
    return s * ((der_late - der_early) - (orig_late - orig_early))


def derive_interval(x, jv):
    return x + jv


def is_consonant(x):
    return abs(x) % 7 in (0, 2, 4, 5)


def is_perfect(x):
    return abs(x) % 7 in (0, 4)


def jv_infinite(m):
    return -2 * m


def entry_from_jv(jv):
    a = abs(jv)
    if a % 2:
        a += 7
    return a // 2


def jv_sequence(m, n):
    return -m + n


def n_from_jv(m, jv):
    return m + jv


def combine_indices(jv_a, jv_b):
    return jv_b - jv_a


def jv_equal_entries(k, m):
    return -k * m


def sequence_shift(k, m, jv):
    return jv + k * m


def kopytman_chain(M):
    jv1 = -M[0] + M[1]
    kjv = [-M[i] + M[i + 1] for i in range(1, len(M) - 1)]
    row = [jv1]
    for k in kjv:
        row.append(row[-1] + k)
    return jv1, kjv, row


def kopytman_generate(m1, jv1, kjvs):
    M = [m1, jv1 + m1]
    for k in kjvs:
        M.append(k + M[-1])
    return M


def korch_q(N, M):
    return N + M


def korch_inv_simul(Q0, J):
    return Q0 + 2 * J


def korch_inv(N, J, M):
    return N + 2 * J - M


def korch_aug_dm(d, k, d1):
    return d + (k - 1) / k * d1


def korch_dim_dm(d, k, d1):
    return d - (k - 1) * d1


def bogatyryov_layered(m1, m2):
    return {"P1+R1": -2 * m1, "P1+P2": -m1 + m2, "P1+R2": -m1 - m2,
            "R1+P2": m1 + m2, "R1+R2": m1 - m2, "P2+R2": -2 * m2}


def bogatyryov_encircled_seq(m1, n1, m2, n2):
    return {"P1+P2": -m1 + m2, "P1+R2": -m1 - n2, "P1+R1": -m1 - n1,
            "P2+R2": -m2 - n2, "P2+R1": -m2 - n1, "R2+R1": n2 - n1}



# ---------------------------------------------------------------------------
# Convertible Counterpoint in the Strict Style (1909)
# ---------------------------------------------------------------------------

def compound(x, octaves=1):
    """§7: widen an interval by whole octaves (keeps the sign)."""
    return x + sign(x or 1) * 7 * octaves


def reduce_interval(x):
    """§9: (simple interval, octaves) for a compound interval."""
    o, r = divmod(abs(x), 7)
    return sign(x or 1) * r, o


def original_from_derivative(n, jv):
    """§61a: m = n - Jv."""
    return n - jv


def jv_from_intervals(m, n):
    """§61b: Jv = n - m."""
    return n - m


def interval_group(x):
    """§11: group 1 (perfect family 0,3,4) or group 2 (1,2,5,6)."""
    return 1 if abs(x) % 7 in (0, 3, 4) else 2


def index_group(jv):
    """§57: an index belongs to the group of the interval it equals.
    Group-2 indices swap perfect/imperfect and forbid similar motion (§§99-103)."""
    return interval_group(jv)


def shift_type(m, jv):
    """§34: 'direct', 'inverse' or 'unison' for one original interval."""
    n = m + jv
    if n == 0:
        return "unison"
    return "direct" if sign(n) == sign(m) else "inverse"


def classify(m, jv):
    """§96: fixed/variable consonance/dissonance."""
    a, b = is_consonant(m), is_consonant(m + jv)
    return {(True, True): "fixed_consonance", (True, False): "variable_consonance",
            (False, False): "fixed_dissonance", (False, True): "variable_dissonance"}[(a, b)]


def original_range(jv, top=14):
    """§§37-39, 98: the series of original intervals an index uses.
    positive Jv: 0..top; negative direct (Jv<): |Jv|..top; negative inverse (Jv>): 0..|Jv|."""
    if jv >= 0:
        return range(0, top + 1)
    return range(0, abs(jv) + 1)  # inverse shift (the usual reading of Jv <= -7)


def original_range_direct(jv, top=14):
    return range(abs(jv), top + 1)


def fixed_consonances(jv, rng=None):
    rng = original_range(jv) if rng is None else rng
    return [m for m in rng if classify(m, jv) == "fixed_consonance"]


def variable_consonances(jv, rng=None):
    rng = original_range(jv) if rng is None else rng
    return [m for m in rng if classify(m, jv) == "variable_consonance"]


def resolution(x, voice):
    """A tied note always resolves one step down (§79).
    voice 1 = Taneyev's voice I (upper in the original), voice 2 = voice II.
    Signed result: voice I falling makes I-II smaller, voice II falling makes it larger."""
    return x - 1 if voice == 1 else x + 1


def suspension_ok(x, voice):
    """§§81-90 (formalised): may dissonance x be a suspension in this voice in simple counterpoint?
    Works for negative (crossed) intervals too."""
    d, r = abs(x), abs(resolution(x, voice))
    if is_consonant(d):
        return True                   # not a dissonance: nothing to check here
    if not is_consonant(r):
        return False                  # must resolve to a consonance
    if r % 7 == 0 and d != 8:
        return False                  # 2nd->unison, 7th->octave forbidden; only the 9th may resolve to the octave
    return True


def check_tie(m, voice, jvs):
    """[derived] Conditions for tying original interval m in `voice` under every index in jvs.
    Returns (allowed, needs_x). needs_x = the note of resolution must be treated as passing/auxiliary
    (Taneyev's supplementary sign x, §§92-94, 134)."""
    allowed, needs_x = True, False
    for y in [m] + [m + j for j in jvs]:
        if not is_consonant(y):
            allowed &= suspension_ok(y, voice)
        if is_consonant(y) and not is_consonant(resolution(y, voice)):
            needs_x = True
    # a tie is only meaningful if at least one of the intervals is a dissonance
    return allowed, needs_x


def similar_motion_ok(prev, cur, jvs):
    """§§74, 102-103, 143 (formalised): similar motion into an interval that is perfect
    in the original or in any derivative is forbidden. Voice directions never change under a
    vertical shift, so the motion type is the same in every derivative.
    `prev`/`cur` are original intervals; call only when the motion is similar."""
    return not any(is_perfect(y) and is_consonant(y) for y in [cur] + [cur + j for j in jvs])


def unison_on_accent_ok(m, jv, first_or_last=False):
    """§105: an interval equal to -Jv becomes a unison; keep it off accented beats."""
    return first_or_last or (m + jv) != 0


def duplication_indices():
    """§119: indices whose value is an imperfect consonance allow doubling a voice in parallel 3rds/6ths/10ths."""
    return [j for j in range(-14, 7) if j != 0 and abs(j) % 7 in (2, 5)]


def jv_sum3(jv1, jv2):
    """§244: three voices; Jv(I+III) = Jv'(I+II) + Jv''(II+III)."""
    return jv1 + jv2


def triple_counterpoint(a):
    """§285: general formula for triple counterpoint at interval a (compound indices)."""
    return {"Jv'": sorted({-a, a}), "Jv''": sorted({-a, a}), "JvSum": sorted({a, -a, -2 * a})}


def polymorphous_possible(indices):
    """§193: can anything be placed on an accented beat if all indices apply at once?"""
    return any(all(is_consonant(m + j) for j in indices) and is_consonant(m) for m in range(0, 15))


def jh_from_distances(a, b):
    """§360: a + Jh = b  ->  Jh = b - a (distances between entries, in measures)."""
    return b - a


def jh_sum3(jh1, jh2):
    """§446: Jh' + Jh'' = JhSum."""
    return jh1 + jh2


def imaginary_voice_params(jh, jv=0):
    """§§371-374: general formula. In the basic version the imaginary risposta R.... is the
    proposta shifted h = Jh measures and v = Jv steps; Cp is written against P and R.... ."""
    return {"h": jh, "v": jv}


def rest_removal_shifts(rests_per_phrase, half=0.5):
    """§§482-486 [formalised]: counterpoint 'with and without rests'. Removing every rest longer
    than a half-measure shifts each phrase left by the running total of removed rests."""
    h, out = 0.0, []
    for r in rests_per_phrase:
        if r > half:
            h += r
        out.append(h)
    return out

if __name__ == "__main__":
    # basics
    assert [jv_infinite(m) for m in (0, 1, 7, 8, 9)] == [0, -2, -14, -16, -18]
    assert entry_from_jv(-13) == 10 and entry_from_jv(-14) == 7
    assert jv_sequence(3, -4) == -7 and jv_sequence(1, 3) == 2 and jv_sequence(3, 3) == 0
    assert n_from_jv(5, -7) == -2
    assert combine_indices(-3, -7) == -4
    # three voices
    assert jv_sequence(6, 8) == 2
    assert n_from_jv(1, -9) == -8 and n_from_jv(4, -9) == -5
    # general function vs Taneyev
    assert jv_general(0, -5, -5, 0) == jv_infinite(5)          # 2-voice infinite, R below
    assert jv_general(0, -6, -6, -14) == 2                       # §76
    assert jv_general(0, 3, 3, -1) == -7                         # §35
    assert jv_general(0, 1, 1, -7) == -9                         # §80
    assert jv_general(0, -4, -8, -5) == -7                       # §107 Jv'2
    assert jv_general(0, -8, -4, -5) == -7                       # §107 Jv''
    assert jv_general(0, -4, -4, -8) == 0                        # §107 Jv'1
    # infinite multi-voice
    assert jv_equal_entries(3, 3) == -9
    assert sequence_shift(3, 2, -7) == -1 and sequence_shift(3, 3, -7) == 2 and sequence_shift(3, 3, -9) == 0
    # Kopytman
    assert kopytman_chain([4, 4, 4, -10]) == (0, [0, -14], [0, 0, -14])
    assert kopytman_generate(6, 0, [-14]) == [6, 6, -8]
    # Korchinsky
    assert [korch_q(7, m) for m in (4, -2, -2, 5, -2)] == [11, 5, 5, 12, 5]
    assert [korch_q(12, m) for m in (7, -4, -3, 8, -3)] == [19, 8, 9, 20, 9]
    assert [korch_inv_simul(10, j) for j in (0, -1, 0, 1, 0, 3)] == [10, 8, 10, 12, 10, 16]
    assert [korch_inv(4, j, m) for j, m in ((-2, -2), (-4, -2), (-2, 2), (2, 4), (3, 1))] == [2, -2, -2, 4, 9]
    assert korch_aug_dm(4, 2, 16) == 12 and korch_dim_dm(32, 4, 10) == 2
    # Bogatyryov
    assert bogatyryov_layered(3, 3) == {"P1+R1": -6, "P1+P2": 0, "P1+R2": -6, "R1+P2": 6, "R1+R2": 0, "P2+R2": -6}
    assert list(bogatyryov_encircled_seq(11, 10, 4, 3).values()) == [-7, -14, -21, -7, -14, -7]
    # consonance
    assert is_consonant(2) and not is_consonant(3) and is_perfect(11) and not is_perfect(9)

    # ---- Convertible Counterpoint ----
    assert 3 + 4 == 7 and 4 + 3 + 2 == 9 and 7 - 2 == 5 and 4 - 5 == -1     # §§2-3
    assert compound(2) == 9 and compound(2, 2) == 16 and reduce_interval(30) == (2, 4)   # §§7-9
    assert [derive_interval(m, -7) for m in (3, 4)] == [-4, -3]             # §32
    assert [derive_interval(m, -9) for m in (2, 7)] == [-7, -2]             # §32
    assert original_from_derivative(9, 4) == 5                              # §62: 10th at Jv=4 comes from a 6th
    assert original_from_derivative(-8, -11) == 3                           # §62: 9th at Jv=-11 comes from a 4th
    assert jv_from_intervals(9, 7) == -2                                    # §63
    assert jv_from_intervals(2, -9) == -11 and jv_from_intervals(2, -5) == -7   # §64
    assert jv_from_intervals(7, 0) == -7 and jv_from_intervals(0, -4) == -4     # §64
    assert -4 + 6 == 2 and -1 - 6 == -7                                     # §67 entrance intervals
    assert index_group(-9) == 2 and index_group(-11) == 1 and index_group(-7) == 1 and index_group(2) == 2
    assert variable_consonances(-9) == [] and variable_consonances(-4) == []    # §133
    assert variable_consonances(-11) == [5]                                 # §134
    assert variable_consonances(2, range(0, 12)) == [4, 11]                 # §134: the fifth (and its compound)
    assert fixed_consonances(-8) == [4]                                     # §103: only the fifth
    assert len({m % 7 for m in fixed_consonances(1, range(0, 8))}) == 1     # §97
    assert len(fixed_consonances(-10)) == 1                                 # §97
    assert all(classify(m, -9) in ("fixed_consonance", "fixed_dissonance") for m in range(0, 10))  # §§111, 123
    # ties (§§125-134)
    assert check_tie(10, 2, [-11])[0] is False and check_tie(10, 1, [-11])[0] is True
    assert check_tie(3, 1, [-9])[0] is False and check_tie(3, 2, [-9])[0] is True
    assert check_tie(8, 2, [-9])[0] is False and check_tie(8, 1, [-9])[0] is True
    assert check_tie(1, 1, [5])[0] is False and check_tie(1, 2, [5])[0] is False
    assert check_tie(1, 2, [-2])[0] is False                                # §127
    assert check_tie(3, 2, [-4])[0] is False                                # §129
    assert check_tie(5, 2, [-11]) == (True, True) and check_tie(5, 1, [-11])[0] is False   # §134
    assert suspension_ok(8, 1) and not suspension_ok(1, 1) and not suspension_ok(6, 2)
    # motion and unisons
    assert similar_motion_ok(4, 2, [-9]) is False                           # 3rd -> 8ve in derivative
    assert similar_motion_ok(4, 2, [-11]) is True
    assert unison_on_accent_ok(7, -7) is False and unison_on_accent_ok(7, -7, True) is True
    assert sorted(duplication_indices()) == [-12, -9, -5, -2, 2, 5]
    # three voices
    assert jv_sum3(7, -11) == -4                                            # §245
    assert triple_counterpoint(7) == {"Jv'": [-7, 7], "Jv''": [-7, 7], "JvSum": [-14, -7, 7]}   # §286
    assert not polymorphous_possible(list(range(-14, 7)))                   # §193
    # horizontal
    assert jh_from_distances(2, 0) == -2 and jh_sum3(3, -2) == 1            # §§360, 447
    assert imaginary_voice_params(1, -3) == {"h": 1, "v": -3}
    assert rest_removal_shifts([1, 0.5, 1.5]) == [1, 1, 2.5]
    print("all test vectors pass")
