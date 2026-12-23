"""What a hit looks like: signals per player and per frame.

Everything is measured in body heights and seen from the player: +x is always their right hand
side when facing the net. So a player far away and one next to the camera give the same numbers,
and the model cannot learn where the camera is.
"""

import itertools

import numpy as np

from . import court
from .labels import Match

SHOULDERS, ELBOWS, WRISTS, HIPS, ANKLES = (5, 6), (7, 8), (9, 10), (11, 12), (15, 16)
OFFSETS = (-12, -9, -6, -4, -3, -2, -1, 0, 1, 2, 3, 4, 6, 9, 12)
STILL = ("across", "to_net", "since_cut")
BALL_GAP = 8  # frames without ball that a straight line may fill
SLOTS = 4


def shift(values: np.ndarray, frames: int, scene: np.ndarray) -> np.ndarray:
    """The value `frames` later. NaN when that falls in another scene."""
    out = np.full_like(values, np.nan, dtype=float)
    index = np.arange(len(values)) + frames
    inside = (index >= 0) & (index < len(values))
    same = inside.copy()
    same[inside] = scene[inside] == scene[index[inside]]
    out[same] = values[index[same]]
    return out


def bridge(track: np.ndarray, gap: int = BALL_GAP) -> np.ndarray:
    """Fills short holes with a straight line. Long ones stay empty."""
    track = track.copy()
    known = np.flatnonzero(~np.isnan(track[:, 0]))
    for a, b in itertools.pairwise(known):
        if 1 < b - a <= gap:
            steps = np.arange(1, b - a)[:, None] / (b - a)
            track[a + 1 : b] = track[a] + (track[b] - track[a]) * steps
    return track


def scenes(match: Match, frames: int) -> np.ndarray:
    return np.cumsum(match.cut[:frames])


def ball_track(match: Match, scene: np.ndarray) -> np.ndarray:
    ball = match.ball[: len(scene)].copy()
    for number in np.unique(scene):
        ball[scene == number] = bridge(ball[scene == number])
    return ball


def signals(match: Match, frames: int | None = None) -> list[dict[str, np.ndarray]]:
    """One dictionary of signals per player slot."""
    frames = frames or len(match)
    scene = scenes(match, frames)
    ball = ball_track(match, scene)

    def rate(values):
        return (shift(values, 1, scene) - shift(values, -1, scene)) / 2

    before, after = ball - shift(ball, -3, scene), shift(ball, 3, scene) - ball
    turn = (after - before) / 3
    speed = rate(ball)
    starts = np.maximum.accumulate(np.where(match.cut[:frames], np.arange(frames), 0))
    players = []
    for slot in range(SLOTS):
        pose = match.pose[:frames, slot]
        height = _steady(match.box[:frames, slot, 3], scene)[:, None]
        hips = pose[:, HIPS].mean(1)
        # The near pair is seen from behind and the far pair from the front.
        facing = np.array([1.0 if slot >= 2 else -1.0, 1.0])
        s: dict[str, np.ndarray] = {}

        def put(name, vectors, s=s, height=height, facing=facing):
            scaled = vectors / height * facing
            s[name + "_x"], s[name + "_y"] = scaled.T

        for name, joint in {
            "nose": 0,
            "shoulder_l": 5,
            "shoulder_r": 6,
            "elbow_l": 7,
            "elbow_r": 8,
            "wrist_l": 9,
            "wrist_r": 10,
        }.items():
            put(name, pose[:, joint] - hips)
            if name.startswith("wrist"):
                put(name + "_speed", rate(pose[:, joint]))
        put("ball", ball - hips)
        put("ball_speed", speed)
        put("ball_turn", turn)
        s["ball_to_l"] = np.linalg.norm((ball - pose[:, 9]) / height, axis=1)
        s["ball_to_r"] = np.linalg.norm((ball - pose[:, 10]) / height, axis=1)
        s["ball_to_hand"] = np.fmin(s["ball_to_l"], s["ball_to_r"])
        s["ball_turns"] = np.hypot(s["ball_turn_x"], s["ball_turn_y"])
        s["across"] = np.abs(match.feet[:frames, slot, 0] - court.WIDTH / 2)
        s["to_net"] = np.abs(match.feet[:frames, slot, 1] - court.NET)
        s["since_cut"] = np.minimum(np.arange(frames) - starts, 300).astype(float)
        players.append(s)
    distance = np.stack([s["ball_to_hand"] for s in players], 1)
    for slot, s in enumerate(players):
        others = np.delete(distance, slot, 1)
        s["closer_than_others"] = distance[:, slot] - _least(others)
    return players


def table(players: list[dict[str, np.ndarray]], scene: np.ndarray) -> tuple[np.ndarray, list[str]]:
    """Stacks every signal at several moments around each frame: (frame, slot, column)."""
    names = [(n, k) for n in players[0] for k in ((0,) if n in STILL else OFFSETS)]
    rows = np.stack(
        [np.stack([shift(s[n], k, scene) for n, k in names], 1) for s in players], 1
    ).astype("float32")
    return rows, [f"{n}@{k:+d}" for n, k in names]


def _steady(values: np.ndarray, scene: np.ndarray) -> np.ndarray:
    """A median over half a second: boxes breathe with every step."""
    window = np.stack([shift(values, k, scene) for k in range(-7, 8)])
    hole = np.isnan(window).all(0)
    window[:, hole] = 0
    out = np.nanmedian(window, axis=0)
    out[hole] = np.nan
    return out


def _least(values: np.ndarray) -> np.ndarray:
    return np.where(np.isnan(values), np.inf, values).min(1).clip(max=9.0)
