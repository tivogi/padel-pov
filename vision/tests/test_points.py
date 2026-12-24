"""Identity of the players, the clock of the video, and the sequence of hits."""

from types import SimpleNamespace

import numpy as np
import pytest

from ppv import clock, flights, hits, signals, strokes, tracks
from ppv.hits import Contact, Rules
from ppv.labels import Hit

BODY = np.zeros((17, 2))
BOX = np.array([0.0, 0, 50, 100])


def follow(spots_per_frame):
    queue = iter([np.array(s, float) for spots in spots_per_frame for s in spots])
    lookup = {}
    people = []
    for spots in spots_per_frame:
        row = []
        for _ in spots:
            joints = BODY.copy()
            lookup[id(joints)] = next(queue)
            row.append((joints, BOX))
        people.append(row)
    return tracks.follow(people, lambda joints, box: lookup[id(joints)])


def test_players_keep_their_slot_when_the_labels_change_order():
    spots = [(2, 4), (8, 4), (2, 16), (8, 16)]
    order = [[0, 1, 2, 3], [3, 1, 0, 2], [2, 0, 3, 1]]
    _, _, feet, cut = follow([[spots[i] for i in row] for row in order])
    assert np.ptp(feet, axis=0).max() == 0
    assert cut.tolist() == [True, False, False]


def test_two_partners_crossing_slowly_are_not_exchanged():
    steps = np.linspace(0, 6, 40)
    _, _, feet, _ = follow([[(2 + s, 4.0), (8 - s, 7.0), (2, 16), (8, 16)] for s in steps])
    assert feet[-1, 0] == pytest.approx([8, 4])
    assert feet[-1, 1] == pytest.approx([2, 7])


def test_everybody_jumping_at_once_is_a_cut():
    before, after = [(2, 4), (8, 4), (2, 16), (8, 16)], [(5, 1), (5, 8), (5, 12), (5, 19)]
    *_, cut = follow([before, before, after])
    assert cut.tolist() == [True, False, True]


def test_a_missing_player_leaves_a_hole_and_comes_back_to_the_same_place():
    all_ = [(2, 4), (8, 4), (2, 16), (8, 16)]
    _, _, feet, _ = follow([all_, [all_[i] for i in (0, 2, 3)], all_])
    assert np.isnan(feet[1, 1]).all()
    assert feet[2, 1] == pytest.approx([8, 4])


def test_repeated_frames_are_found_in_each_scene():
    moving = np.cumsum(np.full((200, 2), 9.0), axis=0)
    source = [np.repeat(np.arange(a, a + 60), 1) for a in (0, 100)]
    stored, truth = [], []
    for phase, frames in zip((2, 5), source, strict=True):
        for i, f in enumerate(frames):
            stored.append(f)
            truth.append(False)
            if i % 5 == phase % 5:
                stored.append(f)
                truth.append(True)
    ball = moving[stored]
    pose = np.repeat(ball[:, None, None], 17, axis=2).repeat(4, axis=1)
    cut = np.r_[True, np.diff(stored) > 5]
    assert clock.repeated(ball, pose, cut).tolist() == truth


def test_a_video_with_its_real_clock_loses_nothing():
    ball = np.cumsum(np.full((120, 2), 9.0), axis=0)
    pose = np.repeat(ball[:, None, None], 17, axis=2).repeat(4, axis=1)
    assert not clock.repeated(ball, pose, np.arange(120) == 0).any()


def scores(frames, peaks):
    out = np.full((frames, 4), 0.01)
    for frame, slot, value in peaks:
        out[frame, slot] = value
    return out


def test_the_rules_drop_a_second_hit_from_the_same_side():
    seen = scores(80, [(10, 0, 0.95), (30, 1, 0.8), (50, 3, 0.95)])
    scene = np.zeros(80, int)
    assert hits.decode(seen, scene) == [Contact(10, 0), Contact(50, 3)]
    assert len(hits.decode(seen, scene, Rules(same_side=0))) == 3


def test_a_new_point_may_start_from_the_side_that_ended_the_last_one():
    seen = scores(80, [(10, 0, 0.95), (50, 1, 0.95)])
    assert len(hits.decode(seen, np.arange(80) // 40)) == 2


def test_hits_cannot_be_closer_than_a_person_can_swing():
    seen = scores(40, [(10, 0, 0.95), (13, 2, 0.94)])
    assert hits.decode(seen, np.zeros(40, int)) == [Contact(10, 0)]


def test_nothing_that_looks_like_a_hit_gives_no_hits():
    assert hits.decode(scores(40, []), np.zeros(40, int)) == []


def test_two_findings_in_one_marked_hit_count_as_one_and_an_error():
    marked = (Hit(10, 20, "Smash"),)
    result = hits.f1([Contact(12, 0), Contact(18, 2)], marked)
    assert (result["precision"], result["recall"]) == (0.5, 1.0)


def test_signals_never_look_into_another_point():
    scene = np.array([0, 0, 0, 1, 1, 1])
    values = np.arange(6.0)
    assert np.isnan(signals.shift(values, 1, scene)[2])
    assert np.isnan(signals.shift(values, -1, scene)[3])
    assert signals.shift(values, 1, scene)[3] == 4


def test_short_holes_in_the_ball_are_filled_and_long_ones_are_not():
    track = np.full((30, 2), np.nan)
    track[[0, 4, 20]] = [[0, 0], [8, 4], [9, 9]]
    filled = signals.bridge(track)
    assert filled[2] == pytest.approx([4, 2])
    assert np.isnan(filled[10]).all()


def test_the_mirror_of_the_mirror_is_the_original():
    names = [f"{n}@{k:+d}" for k in (0, 1) for n in ("wrist_l_x", "wrist_r_x", "ball_to_l",
             "ball_to_r", "ball_turn_x", "nose_y", "wrist_l_speed_y", "wrist_r_speed_y")]  # fmt: skip
    rows = np.random.default_rng(0).normal(size=(5, len(names)))
    once = strokes.mirror(rows, names)
    assert strokes.mirror(once, names) == pytest.approx(rows)
    assert once[:, 0] == pytest.approx(-rows[:, 1])
    assert once[:, 2] == pytest.approx(rows[:, 3])


def grouped(*found, cut=()):
    match = SimpleNamespace(cut=np.isin(np.arange(2000), [0, *cut]))
    groups = flights.split(match, [(Contact(f, s), name, 1.0) for f, s, name in found])
    return [[item[0].frame for item in g] for g in groups]


def test_a_lob_that_takes_long_does_not_cut_the_point():
    lob = [(0, 0, "Serve"), (30, 2, "Forehand"), (30 + 90, 0, "Smash"), (140, 3, "Backhand")]
    assert grouped(*lob) == [[0, 30, 120, 140]]


def test_a_serve_a_cut_or_a_long_silence_begin_a_point():
    a, b = [(0, 0, "Serve"), (30, 2, "Forehand")], [(130, 0, "Serve"), (160, 2, "Backhand")]
    assert grouped(*a, *b) == [[0, 30], [130, 160]]
    c = [(60, 0, "Forehand"), (90, 3, "Forehand")]
    assert grouped(*a, *c, cut=[50]) == [[0, 30], [60, 90]]
    d = [(200, 0, "Forehand"), (230, 3, "Forehand")]
    assert grouped(*a, *d) == [[0, 30], [200, 230]]


def test_the_ball_that_bounces_before_a_serve_is_not_another_serve():
    assert grouped((0, 1, "Serve"), (15, 1, "Serve"), (50, 2, "Forehand")) == [[15, 50]]
