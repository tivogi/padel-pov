"""The ball before the serve and after the point, and the endings that are refused."""

from types import SimpleNamespace

import numpy as np
import pytest
from test_ball import VIEW

from ppv import court, margins, rally
from ppv.arcs import GRAVITY, RADIUS
from ppv.hits import Contact
from ppv.labels import Hit

FPS = 25.0


def energy(path):
    speed = np.linalg.norm(np.diff(path.places, axis=0), axis=1) / margins.STEP
    return speed**2 / 2 + GRAVITY * (path.places[1:, 2] - RADIUS)


@pytest.mark.parametrize("speed", [(3, 14, 2), (-9, -12, -4), (0.5, 0.2, 0), (12, 3, 6)])
def test_a_ball_that_nobody_plays_stays_in_the_court_loses_energy_and_stops(speed):
    path = margins.roll((4, 14, 1.5), speed, 25)
    assert path.left is None
    assert path.places.min() > RADIUS - 1e-9
    assert path.places[:, 0].max() < court.WIDTH and path.places[:, 1].max() < court.LENGTH
    # In the step of a bounce the ball stops short at the floor, so look some steps back.
    now = energy(path)
    before = np.lib.stride_tricks.sliding_window_view(now, 4).max(1)
    assert (now[4:] - before[:-1]).max() < 0.1
    assert np.ptp(path.places[-50:], axis=0).max() < 0.01
    assert path.places[-1, 2] == pytest.approx(RADIUS)


def test_a_ball_over_the_glass_leaves_the_court_and_does_not_come_back():
    path = margins.roll((5, 17, 3.9), (0, 12, 6), 3)
    assert path.left == pytest.approx(3 / 12, abs=0.03)
    assert path.places[-1, 1] > court.LENGTH and "near" not in dict(map(reversed, path.bounces))


def test_the_net_stops_a_low_ball_and_it_drops_on_its_side():
    path = margins.roll((5, 13, 0.8), (0, -15, 0), 3)
    assert path.places[:, 1].min() > court.NET
    assert path.places[-1, 1] - court.NET < 3


def flying(place, speed):
    """A solved flight that ends at `place` with `speed`, at second 2."""
    place, speed = np.array(place, float), np.array(speed, float)
    return SimpleNamespace(
        hits=np.array([1.0, 2.0]), at=lambda t: place + speed * (np.atleast_1d(t)[:, None] - 2.0)
    )


def film(path, times, noise=1.5):
    dice = np.random.default_rng(3)
    return VIEW.project(path.at(times - 2)) + dice.normal(0, noise, (len(times), 2))


def test_the_marks_correct_a_little_the_ball_after_the_point():
    times = 2 + np.arange(1, 50) / FPS
    real = margins.roll((4, 14, 1.5), (1.4, 6.4, 1.3), 3, (0.72, 0.82))
    ball = flying((4, 14, 1.5), (1, 6, 1))
    path = margins.after(VIEW, ball, times, film(real, times), 3, netted=False)
    assert path.touched is None and path.error < 5
    off = np.linalg.norm(path.at(times) - real.at(times - 2), axis=1)
    alone = margins.roll((4, 14, 1.5), (1, 6, 1), 3).at(times - 2)
    assert np.median(off) < 0.5 * np.median(np.linalg.norm(alone - real.at(times - 2), axis=1))


def test_marks_that_turn_in_the_air_are_a_ball_that_somebody_hit():
    times = 2 + np.arange(1, 40) / FPS
    real = margins.roll((4, 9, 3), (1, -6, 1), 3)
    marks = film(real, times)
    marks[8:] = marks[7] + np.arange(1, len(marks) - 7)[:, None] * [55, 38]
    path = margins.after(VIEW, flying((4, 9, 3), (1, -6, 1)), times, marks, 3, netted=False)
    assert path.touched == pytest.approx(times[8], abs=2.1 / FPS)
    assert np.linalg.norm(path.at(times) - real.at(times - 2), axis=1).max() < 1


def test_the_marks_cannot_turn_the_ball_around_when_the_last_flight_was_wrong():
    """In one point the solver put the glass where the ball had gone over it."""
    times = 2 + np.arange(1, 40) / FPS
    real = margins.roll((4, 4, 3), (1, -3, 6), 3)
    wrong = flying((4, 4, 3), (1, 9, 6))
    path = margins.after(VIEW, wrong, times, film(real, times), 3, netted=False)
    first = np.diff(path.places[:2], axis=0)[0] / margins.STEP
    assert np.abs(first - [1, 9, 6]).max() <= margins.MOST * margins.STRAYS[0] + 0.1
    assert path.touched is not None


def test_the_marks_say_how_the_net_gives_the_ball_back():
    """A smash across keeps much more speed along the net than the one that is assumed."""
    times = 2 + np.arange(1, 40) / FPS
    real = margins.roll((5, 10.05, 0.6), (5.5, 0.8, -1), 3)
    path = margins.after(
        VIEW, flying((5, 10.05, 0.6), (9, -17, -7)), times, film(real, times), 3, netted=True
    )
    assert path.touched is None and path.error < 6
    assert np.median(np.linalg.norm(path.at(times) - real.at(times - 2), axis=1)) < 0.35


def test_without_marks_the_ball_goes_on_alone():
    times = 2 + np.arange(1, 40) / FPS
    lost = np.full((len(times), 2), np.nan)
    path = margins.after(VIEW, flying((4, 14, 1.5), (1, 6, 1)), times, lost, 3, netted=False)
    assert path.error is None and path.touched is None
    assert path.places == pytest.approx(margins.roll((4, 14, 1.5), (1, 6, 1), 3).places, abs=1e-6)


def server(first=-1.2):
    """A ball in the hand, dropped 0.95 s before the serve, that bounces and comes up to it."""
    floor, contact = np.array([6.0, 19.0, RADIUS]), np.array([6.1, 18.8, 0.85])
    times = np.arange(first, 0.0, 1 / FPS)
    fall, rise = np.sqrt(2 * (1.15 - RADIUS) / GRAVITY), 0.45
    past = np.clip(times + rise, -fall, None)
    places = floor + np.zeros((len(times), 1))
    places[:, 2] = np.where(past < 0, 1.15 - GRAVITY * (past + fall) ** 2 / 2, 0)
    up = past >= 0
    push = (contact - floor) / rise + [0, 0, GRAVITY * rise / 2]
    places[up] = margins._thrown(floor, push, past[up])
    return times, places, contact, -rise


def test_the_bounce_of_the_server_is_found_and_the_ball_arrives_at_the_racket():
    times, places, contact, bounce = server()
    pixels = VIEW.project(places) + np.random.default_rng(1).normal(0, 1, (len(times), 2))
    path = margins.before(VIEW, times, pixels, 0.0, contact)
    assert [name for _, name in path.bounces] == ["floor"]
    assert path.bounces[0][0] == pytest.approx(bounce, abs=0.03)
    assert np.linalg.norm(path.at(times) - places, axis=1).max() < 0.2
    assert path.at([0.0])[0] == pytest.approx(contact)


def test_a_bounce_that_the_marks_do_not_show_is_not_told():
    times, places, contact, _ = server(first=-0.4)
    path = margins.before(VIEW, times, VIEW.project(places), 0.0, contact)
    assert path.bounces == []
    assert np.isnan(path.at([-1.0])).all()
    assert np.linalg.norm(path.at(times) - places, axis=1).max() < 0.35


def test_a_long_hole_before_the_serve_is_not_filled():
    times, places, contact, _ = server(first=-2)
    pixels = VIEW.project(places)
    pixels[5:20] = np.nan
    path = margins.before(VIEW, times, pixels, 0.0, contact)
    assert np.isnan(path.at([times[12]])).all() and not np.isnan(path.at([times[2]])).any()


def test_when_a_point_is_decided():
    bounces = [(1.0, "floor"), (3.2, "floor"), (3.6, "near"), (4.5, "floor"), (5.0, "floor")]
    assert margins.decided("in", 3.0, 3.9, bounces, None) == 4.5
    assert margins.decided("in", 3.0, 3.9, bounces, 4.1) == 4.1
    assert margins.decided("net", 3.0, 3.9, bounces, None) == 3.9
    assert margins.decided("out", 3.0, 3.9, [(1.0, "floor"), (3.4, "near")], None) == 3.4


GOOD = {
    "impossible": "",
    "ending": "in",
    "played_again": False,
    "wrist_to_ball_m": [0.4, float("nan"), 0.7],
}


@pytest.mark.parametrize(
    ("marked", "change", "why"),
    [
        ([(98, 103)], {}, ""),
        ([(98, 103), (140, 146)], {}, "more strokes"),
        ([(98, 103), (260, 266)], {}, ""),  # in the next scene: another point
        ([(60, 66)], {}, "nobody marked the last hit"),
        ([(98, 103)], {"played_again": True}, "turn in the air"),
        ([(98, 103)], {"ending": ""}, "nobody saw"),
        ([(98, 103)], {"wrist_to_ball_m": [0.4, 1.3]}, "far from the ball"),
        ([(98, 103)], {"impossible": "shot 1 does not go over the net"}, "over the net"),
    ],
)
def test_an_ending_has_to_agree_with_what_people_marked_after_it(marked, change, why):
    """The page once said who won a point in which somebody still hit the ball."""
    match = SimpleNamespace(
        cut=np.isin(np.arange(400), [0, 250]), hits=[Hit(a, b, "Smash") for a, b in marked]
    )
    hits = [(Contact(50, 2), "Serve", 1.0), (Contact(100, 0), "Smash", 1.0)]
    found = rally.unfit(match, hits, {**GOOD, **change})
    assert why in found and bool(why) == bool(found)
    assert "serve" in rally.unfit(match, hits[1:], GOOD)


def test_players_who_meet_at_the_net_after_the_point_keep_their_names():
    walk = np.linspace(0, 1, 40)[:, None]
    real = np.stack([a + walk * (np.array(b) - a) for a, b in (
        ([2.0, 4], (3.0, 9)), ([8.0, 4], (8.5, 9.6)), ([2.0, 16], (2.5, 14)), ([8.0, 14], (8.0, 10.2)),
    )], 1)  # fmt: skip
    pose = np.repeat(real[:, :, None], 17, axis=2)
    mixed, joints = real.copy(), pose.copy()
    mixed[25:30], joints[25:30] = real[25:30][:, [0, 3, 2, 1]], pose[25:30][:, [0, 3, 2, 1]]
    mixed[33, 2], joints[33, 2] = np.nan, np.nan
    ground, body = rally._same_people(mixed, joints, 10)
    assert np.isnan(ground[33, 2]).all()
    real[33, 2] = np.nan
    assert ground == pytest.approx(real, nan_ok=True)
    assert body[26, 1, 0] == pytest.approx(real[26, 1])
