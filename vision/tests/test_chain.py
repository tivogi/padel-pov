from dataclasses import replace

import numpy as np
import pytest
from test_ball import VIEW

from ppv import chain, court, physics

FPS = 25.0


def film(seed: int, shots: int = 4):
    """A simulated point as the camera sees it, and what the detector would say of its hits."""
    rng = np.random.default_rng(seed)
    point = physics.random_point(rng, shots)
    when, bounces = point.hits, point.bounces
    times = np.arange(0, when[-1], 1 / FPS)
    truth, spots = (
        np.stack([np.interp(t, point.times, point.path[:, k]) for k in range(3)], 1)
        for t in (times, when)
    )
    pixels = VIEW.project(truth) + rng.normal(0, 2, (len(times), 2))
    hits = [
        chain.Hit(round(t * FPS) / FPS, int(p[1] > court.NET), p[:2] + rng.normal(0, 0.5, 2))
        for t, p in zip(np.minimum(when, times[-1]), spots, strict=True)
    ]
    return times, pixels, hits, truth, spots, bounces


@pytest.fixture(scope="module")
def solved():
    out = []
    for seed in (1, 2, 3):
        times, pixels, hits, truth, spots, bounces = film(seed)
        out.append((chain.solve(VIEW, times, pixels, hits), times, hits, truth, spots, bounces))
    return out


def test_a_whole_point_comes_back_within_a_hand(solved):
    off = [np.linalg.norm(s.at(t) - truth, axis=1) for s, t, _, truth, *_ in solved]
    assert np.median(np.concatenate(off)) < 0.2


def test_the_ball_leaves_each_hit_from_where_it_arrived(solved):
    for s, *_ in solved:
        for t in s.hits[1:-1]:
            before, after = s.at([t - 1e-4]), s.at([t + 1e-4])
            assert np.linalg.norm(before - after) < 0.03


def test_it_goes_over_the_net_and_bounces_on_the_floor(solved):
    for s, _, hits, *_ in solved:
        for k in range(len(hits) - 1):
            path = s.at(np.linspace(s.hits[k], s.hits[k + 1], 200))
            crossing = np.flatnonzero(np.diff(np.sign(path[:, 1] - court.NET)))
            assert len(crossing) and path[crossing[0], 2] > court.NET_CENTRE - 0.03
        for bounce in s.bounces():
            if bounce.surface == "floor":
                assert s.at([bounce.time])[0, 2] == pytest.approx(0.03, abs=0.05)


def test_no_bounce_gives_the_ball_speed(solved):
    for s, *_ in solved:
        for bounce in s.bounces():
            before, after = (
                np.linalg.norm(s.at([t + 1e-3]) - s.at([t]))
                for t in (bounce.time - 2e-3, bounce.time + 1e-3)
            )
            assert after < 1.03 * before


def test_it_does_not_need_to_know_where_the_players_are():
    off = []
    for seed in (4, 7, 8):
        times, pixels, hits, truth, *_ = film(seed)
        blind = chain.solve(VIEW, times, pixels, [replace(h, feet=None) for h in hits])
        off.append(np.linalg.norm(blind.at(times) - truth, axis=1))
    assert np.median(np.concatenate(off)) < 0.5


def test_a_wrong_moment_is_corrected():
    times, pixels, hits, _, _, _ = film(5)
    true = hits[2].time
    hits[2] = replace(hits[2], time=true + 0.12)
    whole = chain.solve(VIEW, times, pixels, hits)
    assert abs(whole.hits[2] - true) < 0.06


def test_too_little_ball_gives_no_path():
    times, pixels, hits, *_ = film(6)
    pixels[(times > hits[1].time) & (times < hits[2].time)] = np.nan
    assert chain.solve(VIEW, times, pixels, hits) is None
