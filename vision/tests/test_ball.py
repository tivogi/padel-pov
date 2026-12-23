import numpy as np
import pytest
from test_camera import make_camera

from ppv import arcs, broadcast, physics

VIEW = broadcast.fit(*broadcast.marks(), make_camera(2900, (5, 38, 8.3)))


def film(path, times, seconds, fps=25.0):
    frames = np.arange(0, seconds, 1 / fps)
    truth = np.stack([np.interp(frames, times, path[:, k]) for k in range(3)], 1)
    return frames, truth, VIEW.project(truth)


def test_a_simulated_ball_loses_height_and_speed_as_it_should():
    times, path, bounces = physics.fly([5, 2, 1], [0, 15, 4], 1.2)
    assert [name for _, name in bounces] == ["floor"]
    first = bounces[0][0]
    after = path[times > first]
    assert after[:, 2].max() < path[times < first][:, 2].max()
    # Without air it would be 15 m/s for ever.
    assert (path[1000, 1] - path[0, 1]) / times[1000] < 14.5


def test_a_clean_flight_comes_back_within_a_few_centimetres():
    times, path, _ = physics.fly([3, 17, 1.0], [2, -16, 5], 0.95)
    frames, truth, pixels = film(path, times, 0.95)
    flight = arcs.solve(VIEW, frames, pixels, 0.95)
    assert flight.bounces == ()
    assert np.linalg.norm(flight.at(frames) - truth, axis=1).max() < 0.1


def test_a_bounce_is_found_where_it_happened():
    times, path, bounces = physics.fly([4, 18, 1.1], [1.5, -17, 3.0], 1.25)
    assert [n for _, n in bounces] == ["floor"]
    frames, truth, pixels = film(path, times, 1.25)
    flight = arcs.solve(VIEW, frames, pixels, 1.25)
    assert [b.surface for b in flight.bounces] == ["floor"]
    assert flight.bounces[0].time == pytest.approx(bounces[0][0], abs=0.04)
    assert np.median(np.linalg.norm(flight.at(frames) - truth, axis=1)) < 0.15


def test_too_few_sightings_give_no_path_instead_of_an_invented_one():
    pixels = np.full((20, 2), np.nan)
    pixels[3:7] = [900, 500]
    assert arcs.solve(VIEW, np.arange(20) / 25, pixels, 0.8) is None


def test_random_shots_cross_the_net_and_bounce_on_the_floor_first():
    rng = np.random.default_rng(3)
    for _ in range(10):
        _, path, bounces = physics.random_shot(rng)
        assert path[:, 2].min() > -0.01
        assert not bounces or bounces[0][1] == "floor"
