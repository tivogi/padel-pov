"""A ball that really flies and bounces. It exists to check `arcs`, not to feed it.

It integrates the full equations in tiny steps, with air, floor and glass, so the truth is known
to the millimetre and comes from different code than the one being measured.
"""

import numpy as np

from . import court
from .arcs import DRAG, GRAVITY, RADIUS

STEP = 1 / 2000
# Share of the speed each surface gives back. Every shot draws its own, so the solver never
# measures itself against the numbers it assumes.
BOUNCE, GRIP = (0.65, 0.85), (0.65, 1.0)


def fly(
    start, speed, seconds: float, bounce=0.76, grip=0.85
) -> tuple[np.ndarray, np.ndarray, list[tuple[float, str]]]:
    """Returns times, positions and the list of bounces."""
    point, speed = np.array(start, float), np.array(speed, float)
    times = np.arange(0, seconds + STEP / 2, STEP)
    path = np.empty((len(times), 3))
    bounces = []
    limits = [("left", 0, -1, RADIUS), ("right", 0, 1, court.WIDTH - RADIUS)]
    limits += [("far", 1, -1, RADIUS), ("near", 1, 1, court.LENGTH - RADIUS)]
    for k, t in enumerate(times):
        path[k] = point
        pull = -DRAG * np.linalg.norm(speed) * speed - [0, 0, GRAVITY]
        point = point + speed * STEP + pull * STEP**2 / 2
        speed = speed + pull * STEP
        if point[2] < RADIUS and speed[2] < 0:
            speed = speed * [grip, grip, -bounce]
            bounces.append((t, "floor"))
        for name, axis, way, value in limits:
            if (point[axis] - value) * way > 0 and speed[axis] * way > 0 and point[2] < court.FENCE:
                keeps = np.full(3, grip)
                keeps[axis] = -bounce
                speed = speed * keeps
                bounces.append((t, name))
    return times, path, bounces


def random_shot(rng: np.random.Generator):
    """A plausible shot over the net, that stops before a second bounce on the floor."""
    while True:
        far = rng.random() < 0.5
        y = rng.uniform(0.5, 8.5) if far else rng.uniform(11.5, 19.5)
        start = np.array([rng.uniform(1, 9), y, rng.uniform(0.3, 2.6)])
        target = np.array(
            [rng.uniform(0.5, 9.5), rng.uniform(11.5, 19.5) if far else rng.uniform(0.5, 8.5)]
        )
        flat = target - start[:2]
        pace = rng.uniform(9, 26)
        speed = np.r_[flat / np.linalg.norm(flat) * pace, rng.uniform(-3, 8)]
        times, path, bounces = fly(start, speed, 2.6, rng.uniform(*BOUNCE), rng.uniform(*GRIP))
        at_net = np.flatnonzero(np.diff(np.sign(path[:, 1] - court.NET)))
        if not len(at_net) or path[at_net[0], 2] < court.NET_POST + 0.05:
            continue
        floor = [t for t, s in bounces if s == "floor"]
        if not floor or bounces[0][1] != "floor":
            continue
        limit = min(floor[1] if len(floor) > 1 else 2.6, 2.4)
        seconds = rng.uniform(0.35, limit - 0.05) if limit > 0.45 else None
        if seconds is None or path[: int(seconds / STEP), 2].max() > 6:
            continue
        kept = [(t, s) for t, s in bounces if t < seconds - 0.05]
        if len(kept) > 3:
            continue
        keep = times <= seconds
        return times[keep], path[keep], kept
