"""A ball that really flies and bounces. It exists to check `arcs` and `chain`, not to feed them.

It integrates the full equations in tiny steps, with air, spin, floor and glass, so the truth is
known to the millimetre. It shares no constant with the code that is measured: every point draws
its own ball, air, bounces and spin from what laboratories publish for tennis and padel balls.
"""

from dataclasses import dataclass

import numpy as np

from . import court

STEP = 1 / 1000
G = 9.797  # Barcelona is not the pole
BALL_RADIUS = 0.0328
AIR = 1.18  # kg/m3
# What every point draws for itself.
DRAG_COEFFICIENT = (0.45, 0.62)
BALL_MASS = (0.056, 0.0594)
BOUNCE, GRIP = (0.65, 0.85), (0.65, 1.0)
SPIN = 120.0  # rad/s, typical size of the spin a racket gives


@dataclass(frozen=True)
class World:
    """The ball, the air and the surfaces of one point."""

    drag: float
    lift: float
    bounce: float
    grip: float

    @classmethod
    def draw(cls, rng: np.random.Generator) -> "World":
        mass, area = rng.uniform(*BALL_MASS), np.pi * BALL_RADIUS**2
        push = 0.5 * AIR * area / mass
        return cls(
            push * rng.uniform(*DRAG_COEFFICIENT), push, rng.uniform(*BOUNCE), rng.uniform(*GRIP)
        )


PLAIN = World(drag=0.0189, lift=0.0, bounce=0.76, grip=0.85)


def fly(
    start, speed, seconds: float, world: World = PLAIN, spin=(0.0, 0.0, 0.0)
) -> tuple[np.ndarray, np.ndarray, list[tuple[float, str]]]:
    """Returns times, positions and the list of bounces."""
    x, y, z = (float(v) for v in start)
    u, v, w = (float(s) for s in speed)
    a, b, c = (float(s) for s in spin)
    times = np.arange(0, seconds + STEP / 2, STEP)
    path = np.empty((len(times), 3))
    bounces = []
    wide, long = court.WIDTH - BALL_RADIUS, court.LENGTH - BALL_RADIUS
    turns = (a * a + b * b + c * c) ** 0.5
    for k in range(len(times)):
        path[k] = x, y, z
        fast = (u * u + v * v + w * w) ** 0.5
        ax, ay, az = -world.drag * fast * u, -world.drag * fast * v, -world.drag * fast * w - G
        if turns > 1e-9:
            # Lift coefficient of a felt ball: grows with the spin and saturates.
            size = world.lift * fast / (2 + fast / (BALL_RADIUS * turns)) / turns
            ax += size * (b * w - c * v)
            ay += size * (c * u - a * w)
            az += size * (a * v - b * u)
        x, y, z = x + u * STEP + ax * STEP**2 / 2, y + v * STEP + ay * STEP**2 / 2, z + w * STEP
        u, v, w = u + ax * STEP, v + ay * STEP, w + az * STEP
        hit = None
        if z < BALL_RADIUS and w < 0:
            u, v, w, hit = u * world.grip, v * world.grip, -w * world.bounce, "floor"
        elif z < court.FENCE:
            if (x < BALL_RADIUS and u < 0) or (x > wide and u > 0):
                hit = "left" if x < BALL_RADIUS else "right"
                u, v, w = -u * world.bounce, v * world.grip, w * world.grip
            elif (y < BALL_RADIUS and v < 0) or (y > long and v > 0):
                hit = "far" if y < BALL_RADIUS else "near"
                u, v, w = u * world.grip, -v * world.bounce, w * world.grip
        if hit:
            bounces.append((float(times[k]), hit))
            a, b, c = a / 2, b / 2, c / 2
    return times, path, bounces


def random_shot(rng: np.random.Generator, start=None, world: World = PLAIN, spin: float = 0.0):
    """A plausible shot over the net, that stops before a second bounce on the floor.

    Returns nothing when no such shot leaves from `start`.
    """
    free = start is None
    for _ in range(2000 if free else 300):
        if free:
            far = rng.random() < 0.5
            y = rng.uniform(0.5, 8.5) if far else rng.uniform(11.5, 19.5)
            start = np.array([rng.uniform(1, 9), y, rng.uniform(0.3, 2.6)])
        far = start[1] < court.NET
        target = np.array(
            [rng.uniform(0.5, 9.5), rng.uniform(11.5, 19.5) if far else rng.uniform(0.5, 8.5)]
        )
        flat = target - start[:2]
        ahead = flat / np.linalg.norm(flat)
        speed = np.r_[ahead * rng.uniform(9, 26), rng.uniform(-3, 8)]
        # Mostly forward or back spin, with some to the side.
        turning = spin * np.r_[-ahead[1], ahead[0], 0] * rng.normal()
        turning = turning + spin / 3 * rng.normal(size=3)
        times, path, bounces = fly(start, speed, 2.6, world, turning)
        at_net = np.flatnonzero(np.diff(np.sign(path[:, 1] - court.NET)))
        if not len(at_net) or path[at_net[0], 2] < court.NET_POST + 0.05:
            continue
        floor = [t for t, s in bounces if s == "floor"]
        if not floor or bounces[0][1] != "floor":
            continue
        limit = min(floor[1] if len(floor) > 1 else 2.6, 2.4)
        if limit <= 0.45:
            continue
        seconds = rng.uniform(0.35, limit - 0.05)
        last = path[int(seconds / STEP)]
        if path[: int(seconds / STEP), 2].max() > 6:
            continue
        # The next player has to be able to hit it, on the other side of the net.
        if (last[1] > court.NET) != far or abs(last[1] - court.NET) < 0.5:
            continue
        if not 0.25 < last[2] < 2.8 or not 0.2 < last[0] < 9.8:
            continue
        kept = [(t, s) for t, s in bounces if t < seconds - 0.05]
        if len(kept) > 3:
            continue
        keep = times <= seconds
        return times[keep], path[keep], kept
    return None


def random_point(rng: np.random.Generator, shots: int, spin: float = SPIN):
    """Several shots in a row, each from where the last one ended.

    Returns the times, the places, when each hit happened and the bounces of each shot.
    """
    while True:
        world = World.draw(rng)
        times, places, hits, bounces, start = [], [], [0.0], [], None
        for _ in range(shots):
            shot = random_shot(rng, start, world, spin)
            if shot is None:
                break
            t, path, kept = shot
            times.append(t[:-1] + hits[-1])
            places.append(path[:-1])
            hits.append(hits[-1] + t[-1])
            bounces.append([s for _, s in kept])
            start = path[-1]
        else:
            return (
                np.r_[np.concatenate(times), hits[-1]],
                np.r_[np.concatenate(places), start[None]],
                np.array(hits),
                bounces,
            )
