"""A ball that really flies and bounces. It exists to check `arcs` and `chain`, not to feed them.

It integrates the full equations in tiny steps, with air, spin, floor and glass, so the truth is
known to the millimetre. It shares no constant with the code that is measured: every point draws
its own ball, air, bounces and spin from what laboratories publish for tennis and padel balls.

A bounce follows the usual model of a hollow ball (Cross, 2002): it slides or grips according to
its spin, so a ball with topspin comes out faster than one with backspin. The solver knows nothing
of this: it has a fixed share of the speed and a margin.
"""

from dataclasses import dataclass

import numpy as np

from . import court

STEP = 1 / 1000
G = 9.797  # Barcelona is not the pole
BALL_RADIUS = 0.0328
AIR = 1.18  # kg/m3
HOLLOW = 0.55  # moment of inertia over mass and radius squared
# What every point draws for itself.
DRAG_COEFFICIENT = (0.45, 0.62)
BALL_MASS = (0.056, 0.0594)
BOUNCE, FADES = (0.76, 0.84), (0.005, 0.012)  # share of the speed given back, less when faster
RUBS_FLOOR, RUBS_GLASS = (0.45, 0.75), (0.15, 0.4)  # sand and turf grip, glass hardly does
SPIN = 120.0  # rad/s, typical size of the spin a racket gives

# How each shot of a point is played: share, flat speed, how long it may last and how high it goes.
KINDS = {
    "drive": (0.6, (9, 26), 2.4, 6.0),
    "lob": (0.4, (6, 12), 3.6, 11.0),
    "smash": (0.2, (16, 36), 2.4, 6.0),
}
OVERHEAD = (1.8, 2.8)  # metres: nobody smashes a lower ball, nor reaches a higher one
SMASHED = {"lob": 0.75, "drive": 0.35}  # how often a ball that can be hit up there is hit there


@dataclass(frozen=True)
class World:
    """The ball, the air and the surfaces of one point."""

    drag: float
    lift: float
    bounce: float
    fades: float
    floor: float
    glass: float

    @classmethod
    def draw(cls, rng: np.random.Generator) -> "World":
        mass, area = rng.uniform(*BALL_MASS), np.pi * BALL_RADIUS**2
        push = 0.5 * AIR * area / mass
        return cls(
            push * rng.uniform(*DRAG_COEFFICIENT),
            push,
            rng.uniform(*BOUNCE),
            rng.uniform(*FADES),
            rng.uniform(*RUBS_FLOOR),
            rng.uniform(*RUBS_GLASS),
        )


PLAIN = World(drag=0.0189, lift=0.0, bounce=0.76, fades=0.0, floor=0.6, glass=0.25)


def rebound(speed, spin, axis: int, inwards: float, rubs: float, world: World):
    """Speed and spin after touching a surface whose normal is `inwards` along `axis`."""
    speed, spin = np.array(speed, float), np.array(spin, float)
    normal = np.zeros(3)
    normal[axis] = inwards
    hits = abs(speed[axis])
    gives = max(world.bounce - world.fades * hits, 0.4)
    along = speed - speed[axis] * np.abs(normal)
    touch = -BALL_RADIUS * normal  # from the centre of the ball to where it touches
    slides = along + np.cross(spin, touch)
    size = np.linalg.norm(slides)
    push = np.zeros(3)
    if size > 1e-9:
        # Either it keeps sliding, or the floor stops the point that touches.
        push = -slides / size * min(rubs * (1 + gives) * hits, size * HOLLOW / (1 + HOLLOW))
    after = along + push + normal * gives * hits
    return after, spin + np.cross(touch, push) / (HOLLOW * BALL_RADIUS**2)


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
            hit = ("floor", 2, 1.0, world.floor)
        elif z < court.FENCE:
            if (x < BALL_RADIUS and u < 0) or (x > wide and u > 0):
                hit = ("left", 0, 1.0) if x < BALL_RADIUS else ("right", 0, -1.0)
                hit = (*hit, world.glass)
            elif (y < BALL_RADIUS and v < 0) or (y > long and v > 0):
                hit = ("far", 1, 1.0) if y < BALL_RADIUS else ("near", 1, -1.0)
                hit = (*hit, world.glass)
        if hit:
            bounces.append((float(times[k]), hit[0]))
            after, turned = rebound((u, v, w), (a, b, c), *hit[1:], world)
            (u, v, w), (a, b, c) = map(float, after), map(float, turned)
            turns = (a * a + b * b + c * c) ** 0.5
    return times, path, bounces


def random_shot(
    rng: np.random.Generator, start=None, world: World = PLAIN, spin: float = 0.0, kind: str = ""
):
    """A plausible shot over the net, that stops before a second bounce on the floor.

    Returns nothing when no such shot leaves from `start`.
    """
    free = start is None
    for _ in range(2000 if free else 200):
        if free:
            far = rng.random() < 0.5
            y = rng.uniform(0.5, 8.5) if far else rng.uniform(11.5, 19.5)
            start = np.array([rng.uniform(1, 9), y, rng.uniform(0.3, 2.6)])
        far = start[1] < court.NET
        low, high = (court.NET + 1, court.LENGTH - 0.5) if far else (0.5, court.NET - 1)
        if kind == "serve":
            # In the service box across.
            half = court.WIDTH / 2
            box = (0, half) if start[0] > half else (half, court.WIDTH)
            depth = rng.uniform(2, court.SERVICE - 0.3)
            aside = rng.uniform(box[0] + 0.3, box[1] - 0.3)
            target = np.array([aside, court.NET + (depth if far else -depth)])
            fastest, lasts, tall = (14, 27), 2.4, 6.0
        else:
            _, fastest, lasts, tall = KINDS[kind or "drive"]
            target = np.array([rng.uniform(0.5, 9.5), rng.uniform(low, high)])
        flat = target - start[:2]
        ahead = flat / np.linalg.norm(flat)
        along = rng.uniform(*fastest)
        # The height that a ball without air needs to land there, and a bit of bad aim.
        takes = np.linalg.norm(flat) / along
        up = G * takes / 2 - start[2] / takes + rng.normal(0.4, 0.8)
        speed = np.r_[ahead * along, up]
        # Mostly forward or back spin, with some to the side.
        turning = spin * np.r_[-ahead[1], ahead[0], 0] * rng.normal()
        turning = turning + spin / 3 * rng.normal(size=3)
        times, path, bounces = fly(start, speed, lasts + 0.2, world, turning)
        at_net = np.flatnonzero(np.diff(np.sign(path[:, 1] - court.NET)))
        if not len(at_net) or path[at_net[0], 2] < court.NET_POST + 0.05:
            continue
        floor = [t for t, s in bounces if s == "floor"]
        if not floor or bounces[0][1] != "floor":
            continue
        lands = path[int(floor[0] / STEP)]
        if kind == "serve" and not (
            box[0] < lands[0] < box[1] and abs(lands[1] - court.NET) < court.SERVICE
        ):
            continue
        limit = min(floor[1] if len(floor) > 1 else lasts + 0.2, lasts)
        if limit <= 0.45:
            continue
        # A serve cannot be answered in the air.
        first = max(0.35, floor[0] + 0.1) if kind == "serve" else 0.35
        if limit - 0.05 <= first:
            continue
        seconds = rng.uniform(first, limit - 0.05)
        up_there = (path[:, 2] > OVERHEAD[0]) & (path[:, 2] < OVERHEAD[1])
        up_there &= (times > first) & (times < limit - 0.05)
        up_there &= (path[:, 1] > court.NET) == far
        if up_there.any() and rng.random() < SMASHED.get(kind, 0):
            seconds = float(rng.choice(times[up_there]))
        last = path[int(seconds / STEP)]
        if path[: int(seconds / STEP), 2].max() > tall:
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


@dataclass(frozen=True)
class Point:
    """A point whose truth is known."""

    times: np.ndarray
    path: np.ndarray
    hits: np.ndarray  # when each hit happened, and when the last shot ended
    bounces: list[list[str]]  # of each shot
    kinds: list[str]  # serve, drive, lob or smash


def random_point(rng: np.random.Generator, shots: int, spin: float = SPIN) -> Point:
    """A serve and the shots that follow, each from where the last one ended."""
    names, shares = list(KINDS), np.array([k[0] for k in KINDS.values()])
    while True:
        world = World.draw(rng)
        far = rng.random() < 0.5
        back = rng.uniform(0.6, 3.0)
        start = np.array(
            [rng.uniform(1, 9), back if far else court.LENGTH - back, rng.uniform(0.6, 1.0)]
        )
        times, places, hits, bounces, kinds = [], [], [0.0], [], []
        for number in range(shots):
            kind = "serve"
            if number:
                # Almost every high ball is smashed.
                can = shares * [1, 1, 20 * (start[2] > OVERHEAD[0])]
                kind = names[rng.choice(len(names), p=can / can.sum())]
            shot = random_shot(rng, start, world, spin, kind)
            if shot is None:
                break
            t, path, kept = shot
            times.append(t[:-1] + hits[-1])
            places.append(path[:-1])
            hits.append(hits[-1] + t[-1])
            bounces.append([s for _, s in kept])
            kinds.append(kind)
            start = path[-1]
        else:
            return Point(
                np.r_[np.concatenate(times), hits[-1]],
                np.r_[np.concatenate(places), start[None]],
                np.array(hits),
                bounces,
                kinds,
            )
