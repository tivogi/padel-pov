import numpy as np
import pytest

from ppv import broadcast, camera, court


def make_camera(focal=2700.0, position=(5.3, 37.0, 8.0), look=(5.0, 9.0, 0.0)):
    position = np.array(position, float)
    forward = np.array(look, float) - position
    forward /= np.linalg.norm(forward)
    right = np.array([1.0, 0, 0]) - forward * forward[0]
    right /= np.linalg.norm(right)
    down = np.array([0, 0, -1.0]) + forward * forward[2]
    down -= right * (down @ right)
    down /= np.linalg.norm(down)
    return camera.Camera(focal, np.stack([right, down, forward]), position)


FLOOR = np.c_[court.FLOOR_POINTS, np.zeros(len(court.FLOOR_POINTS))]


def test_near_things_are_lower_in_the_image_and_high_things_higher():
    view = make_camera()
    far, near, high = view.project([[5, 2, 0], [5, 18, 0], [5, 18, 2]])
    assert near[1] > far[1]
    assert high[1] < near[1]


def test_flat_calibration_is_exact_without_noise():
    view = make_camera()
    matrix = camera.fit_flat(view.project(FLOOR), court.FLOOR_POINTS)
    inside = np.array([[1.0, 4.0, 0], [8.2, 15.5, 0]])
    assert camera.apply_flat(matrix, view.project(inside)) == pytest.approx(inside[:, :2], abs=1e-6)


def test_two_pixels_of_noise_cost_a_few_centimetres():
    view, rng = make_camera(), np.random.default_rng(0)
    inside = np.array([[x, y, 0.0] for x in (1, 5, 9) for y in (2, 7, 13, 18)])
    errors = []
    for _ in range(40):
        noisy = view.project(FLOOR) + rng.normal(0, 2, (len(FLOOR), 2))
        found = camera.apply_flat(camera.fit_flat(noisy, court.FLOOR_POINTS), view.project(inside))
        errors.append(np.linalg.norm(found - inside[:, :2], axis=1).max())
    assert np.median(errors) < 0.12


def test_one_completely_wrong_mark_is_left_out():
    view = make_camera()
    pixels = view.project(FLOOR)
    pixels[3] += [140, -90]
    matrix, trusted = camera.fit_flat_robust(pixels, court.FLOOR_POINTS)
    assert not trusted[3] and trusted.sum() == len(pixels) - 1
    assert camera.apply_flat(matrix, view.project([[5, 5, 0]])) == pytest.approx(
        np.array([[5.0, 5.0]]), abs=1e-6
    )


def test_marks_on_one_line_are_refused():
    with pytest.raises(ValueError, match="line"):
        camera.fit_flat([[0, 0], [1, 1], [2, 2], [3, 3]], [[0, 0], [1, 1], [2, 2], [3, 3]])


def test_the_floor_is_enough_to_find_the_camera():
    view = make_camera()
    found = camera.from_flat(camera.fit_flat(view.project(FLOOR), court.FLOOR_POINTS))
    assert found.focal == pytest.approx(view.focal, rel=1e-3)
    assert found.position == pytest.approx(view.position, abs=0.02)
    assert found.project([[3, 12, 2.5]]) == pytest.approx(view.project([[3, 12, 2.5]]), abs=0.1)


def test_a_line_of_sight_crosses_the_height_it_came_from():
    view = make_camera()
    point = np.array([[2.0, 14.0, 1.7]])
    assert view.on_plane(view.project(point), axis=2, value=1.7) == pytest.approx(point, abs=1e-6)


def test_the_match_camera_agrees_with_where_the_authors_say_it_was():
    # The paper measured 7.6 m high and 15.5 m behind the glass, by other means.
    metres, pixels = broadcast.marks()
    found = broadcast.fit(metres, pixels, make_camera(2900, (5, 38, 8.3)))
    assert found.position[2] == pytest.approx(7.6, abs=0.6)
    assert found.position[1] - court.LENGTH == pytest.approx(15.5, abs=1.6)
