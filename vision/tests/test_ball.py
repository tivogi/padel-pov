import numpy as np
import pytest
from test_camera import make_camera

from ppv import arcs, broadcast, flights, physics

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


def test_a_bounce_never_creates_energy_whatever_the_spin():
    rng = np.random.default_rng(3)
    for _ in range(200):
        world = physics.World.draw(rng)
        speed = rng.uniform((-20, -20, -15), (20, 20, -1))
        spin = rng.normal(0, 150, 3)
        after, turned = physics.rebound(speed, spin, 2, 1.0, world.floor, world)
        energy = [
            v @ v + physics.HOLLOW * physics.BALL_RADIUS**2 * (w @ w)
            for v, w in ((speed, spin), (after, turned))
        ]
        assert energy[1] <= energy[0] * (1 + 1e-9)
        assert after[2] > 0


def test_topspin_comes_out_of_the_floor_faster_than_backspin():
    # A ball that travels along y and turns forward has its spin along -x.
    top, back = (
        physics.rebound([0, 12, -6], [turn, 0, 0], 2, 1.0, 0.6, physics.PLAIN)[0][1]
        for turn in (-250.0, 250.0)
    )
    assert top > back + 1


def test_a_simulated_point_begins_with_a_serve_in_the_box_across():
    for seed in range(8):
        point = physics.random_point(np.random.default_rng(seed), 3)
        assert point.kinds[0] == "serve"
        floor = np.flatnonzero(point.path[:, 2] < physics.BALL_RADIUS + 0.004)[0]
        start, lands = point.path[0], point.path[floor]
        assert (start[0] > 5) != (lands[0] > 5)
        assert (start[1] > 10) != (lands[1] > 10)
        assert abs(lands[1] - 10) < 6.95


def test_the_floor_of_a_bounce_is_read_from_the_turn_of_its_marks():
    times, path, bounces = physics.fly([3, 17, 1.0], [1, -14, 2], 1.1)
    frames, _, pixels = film(path, times, 1.1)
    middle = int(np.argmin(abs(frames - bounces[0][0])))
    window = slice(middle - flights.AROUND, middle + flights.AROUND + 1)
    when, place = flights.landing(VIEW, frames[window], pixels[window])
    assert when == pytest.approx(bounces[0][0], abs=0.02)
    truly = np.array([np.interp(bounces[0][0], times, path[:, k]) for k in range(2)])
    assert np.linalg.norm(place[:2] - truly) < 0.05
    # A ball that flies without touching anything has no turn to read.
    assert flights.landing(VIEW, frames[2:9], pixels[2:9]) is None
