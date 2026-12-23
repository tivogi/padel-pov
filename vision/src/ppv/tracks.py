"""Keeps the identity of each player from frame to frame.

Players never change sides during a point, so slots 0 and 1 always hold the far pair and slots
2 and 3 the near pair. Inside a pair, each person goes to the slot whose last position is closest.
When nobody could have moved that far, the video jumped, and identities start again.
"""

from collections.abc import Callable

import numpy as np

from . import court

# Nobody runs this fast between two frames at 30 per second (45 km/h), even with label noise.
JUMP_M = 1.6
SLOTS = 4


def follow(people: list[list[tuple]], locate: Callable) -> tuple[np.ndarray, ...]:
    """Per frame lists of (joints, box) become arrays with one fixed slot per player."""
    frames = len(people)
    pose = np.full((frames, SLOTS, 17, 2), np.nan)
    box = np.full((frames, SLOTS, 4), np.nan)
    feet = np.full((frames, SLOTS, 2), np.nan)
    cut = np.zeros(frames, bool)
    last = np.full((SLOTS, 2), np.nan)
    for frame, seen in enumerate(people):
        spots = [locate(joints, b) for joints, b in seen]
        places, far = _assign(spots, last)
        if far:
            cut[frame] = True
            last[:] = np.nan
            places, _ = _assign(spots, last)
        for slot, index in places.items():
            pose[frame, slot], box[frame, slot] = seen[index]
            feet[frame, slot] = last[slot] = spots[index]
    cut[0] = True
    return pose, box, feet, cut


def _assign(spots: list[np.ndarray], last: np.ndarray) -> tuple[dict[int, int], bool]:
    """Which person goes to which slot, and whether somebody would have to teleport."""
    places: dict[int, int] = {}
    jumped = []
    for half in (0, 1):
        slots = (0, 1) if half == 0 else (2, 3)
        here = [i for i, s in enumerate(spots) if int(court.side(s[1])) == half]
        # More than two on one side means a referee or a ball boy: keep those inside the court.
        here = sorted(here, key=lambda i: _outside(spots[i]))[:2]
        before = last[list(slots)]
        if np.isnan(before).all() or not here:
            here.sort(key=lambda i: spots[i][0])
            places |= dict(zip(slots, here, strict=False))
            continue
        options = [(a, b) for a in (0, 1) for b in (0, 1) if a != b]
        cost = [sum(_step(before[o[k]], spots[i]) for k, i in enumerate(here)) for o in options]
        chosen = options[int(np.argmin(cost))]
        for k, i in enumerate(here):
            places[slots[chosen[k]]] = i
            jumped.append(_step(before[chosen[k]], spots[i]) > JUMP_M)
    # One bad label is noise; two people jumping at once is a cut in the video.
    return places, sum(jumped) >= 2


def _step(before: np.ndarray, now: np.ndarray) -> float:
    return 0.8 if np.isnan(before).any() else float(np.linalg.norm(before - now))


def _outside(spot: np.ndarray) -> float:
    x, y = spot
    return max(0.0, -x, x - court.WIDTH) + max(0.0, -y, y - court.LENGTH)
