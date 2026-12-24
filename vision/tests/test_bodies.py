import numpy as np
import pytest
from test_ball import VIEW

from ppv import bodies
from ppv.bodies import BONES, L_WRI, R_ANK, R_KNE, R_WRI


def person(place, height=1.8, turn=0.0, hand=None):
    """Twelve joints of someone standing with bent knees, looking towards the net."""
    h = height
    half = np.array(
        [
            [0.105, 0.03, 0.78], [0.15, -0.02, 0.60], [0.13, 0.11, 0.54],
            [0.06, 0.0, 0.50], [0.08, 0.10, 0.27], [0.09, 0.0, 0.05],
        ]
    )  # fmt: skip
    joints = np.empty((12, 3))
    joints[0::2] = half * [-1, 1, 1] * h
    joints[1::2] = half * h
    if hand is not None:
        joints[R_WRI] = hand
    c, s = np.cos(turn), np.sin(turn)
    joints[:, :2] = joints[:, :2] @ np.array([[c, s], [-s, c]])
    # Court coordinates look towards the net from the near side as y falls.
    return joints * [1, -1, 1] + [*place, 0]


def seen(solid):
    pose = np.full((len(solid), 17, 2), 0.0)
    pose[:, bodies.JOINTS] = VIEW.project(solid.reshape(-1, 3)).reshape(len(solid), 12, 2)
    return pose


@pytest.fixture(scope="module")
def walk():
    turn = np.linspace(-0.5, 0.5, 40)
    place = np.c_[np.linspace(3, 5, 40), np.linspace(16, 14, 40)]
    solid = np.stack([person(p, turn=t) for p, t in zip(place, turn, strict=True)])
    return solid, place, bodies.lift(VIEW, seen(solid), place)


def test_bones_keep_their_length(walk):
    _, _, body = walk
    for a, b, share in BONES:
        length = np.linalg.norm(body.joints[:, a] - body.joints[:, b], axis=1)
        assert np.median(abs(length - share * body.height)) < 0.05


def test_every_joint_stays_where_the_camera_saw_it(walk):
    solid, _, body = walk
    asked = VIEW.project(solid.reshape(-1, 3))
    given = VIEW.project(body.joints.reshape(-1, 3))
    assert np.median(np.linalg.norm(asked - given, axis=1)) < 1.5


def test_the_body_is_close_to_the_real_one(walk):
    solid, _, body = walk
    assert np.median(np.linalg.norm(solid - body.joints, axis=2)) < 0.12
    assert body.height == pytest.approx(1.8, abs=0.12)


def test_knees_bend_forward_and_the_eyes_look_from_the_head(walk):
    _, _, body = walk
    knee = body.joints[:, R_KNE] - (body.joints[:, R_ANK] + body.joints[:, 7]) / 2
    ahead = bodies.facing(body.joints)
    assert ((knee[:, :2] * ahead).sum(1) > 0).mean() > 0.95
    assert ((body.eyes[:, 2] > 1.3) & (body.eyes[:, 2] < 1.8)).all()
    # On the near side people look towards the net.
    assert (ahead[:, 1] < 0).all()


def test_the_racket_reaches_the_ball():
    place = np.tile([4.0, 15.0], (30, 1))
    solid = np.stack([person(p) for p in place])
    ball = solid[15, R_WRI] + [0.1, -0.35, 0.2]
    body = bodies.lift(VIEW, seen(solid), place, [(15, ball)])
    assert body.hand == R_WRI != L_WRI
    assert np.linalg.norm(body.joints[15, body.hand] - ball) == pytest.approx(0.42, abs=0.12)


def test_a_missing_player_is_not_invented():
    place = np.tile([4.0, 15.0], (40, 1))
    pose = seen(np.stack([person(p) for p in place]))
    pose[10:30] = np.nan
    body = bodies.lift(VIEW, pose, place)
    assert np.isnan(body.joints[12:28]).all()
    assert not np.isnan(body.joints[:8]).any()


def test_ankles_are_a_hand_above_the_floor_and_the_place_takes_it_into_account():
    for along in (4.0, 16.0):
        place = np.tile([3.0, along], (12, 1))
        pose = seen(np.stack([person(p) for p in place]))
        assert bodies.stand(VIEW, pose) == pytest.approx(place, abs=0.12)


def test_a_foot_in_the_air_does_not_take_the_player_away():
    solid = np.stack([person([3.0, 5.0])] * 12)
    solid[:, R_ANK, 2] += 0.35
    flat = VIEW.on_plane(VIEW.project(solid[:, R_ANK]), axis=2, value=bodies.ANKLE)
    assert flat[0, 1] < 4.0
    assert abs(bodies.stand(VIEW, seen(solid))[0, 1] - 5.0) < 0.45


def test_no_joint_goes_under_the_floor(walk):
    _, place, _ = walk
    solid = np.stack([person(p) for p in place])
    # Told to stand a metre too far, the feet would have to sink to stay where they were seen.
    body = bodies.lift(VIEW, seen(solid), place + [0, -1.0])
    assert body.joints[..., 2].min() > bodies.LOWEST - 1e-6
