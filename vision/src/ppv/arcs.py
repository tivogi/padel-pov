"""The ball in 3D, from one camera.

A camera gives a line of sight, not a height. What fixes the height is physics: between two
contacts the ball can only fall as gravity and air allow, and only one curve in space matches all
the lines of sight at once. For a known sequence of bounces that curve comes from a linear system,
so every allowed sequence is solved and the one that explains the pixels best wins.

Allowed by the rules between two hits: nothing, the floor, the floor and one wall, the floor and
two walls.
"""

from dataclasses import dataclass
from itertools import product

import numpy as np

from . import court
from .camera import Camera

GRAVITY = 9.81
RADIUS = 0.0325
# Drag of a padel ball: half * air * coefficient * area / mass, in 1/m.
DRAG = 0.5 * 1.2 * 0.55 * np.pi * RADIUS**2 / 0.0577
PIXEL_NOISE = 3.0
FLOOR = ("floor", 2, RADIUS)
WALLS = (
    ("left", 0, RADIUS),
    ("right", 0, court.WIDTH - RADIUS),
    ("far", 1, RADIUS),
    ("near", 1, court.LENGTH - RADIUS),
)
# What a bounce does to the speed: across the surface and along it. Rackets add spin and courts
# differ, so these are centres with a wide margin, in m/s.
KEEPS_ACROSS, KEEPS_ALONG = 0.75, 0.85
MARGIN_ACROSS, MARGIN_ALONG = 1.5, 2.0
# How far from the feet of a player the ball is hit: (x, y, z), centre height and margins.
REACH = (0.6, 0.6, 0.5)
HIT_HEIGHT = 1.2
# Each bounce must earn its place: how much squared error, in noise units, it has to remove.
BOUNCE_PRICE = 12.0


@dataclass(frozen=True)
class Bounce:
    time: float  # seconds from the first contact
    surface: str


@dataclass(frozen=True)
class Flight:
    """The path between two hits."""

    times: np.ndarray
    path: np.ndarray  # metres, one row per time
    bounces: tuple[Bounce, ...]
    error: float  # typical distance to the marked ball, in pixels
    cost: float

    def at(self, time) -> np.ndarray:
        return np.stack([np.interp(time, self.times, self.path[:, k]) for k in range(3)], -1)


def solve(
    camera: Camera,
    times: np.ndarray,
    pixels: np.ndarray,
    end: float,
    start_near: np.ndarray | None = None,
    end_near: np.ndarray | None = None,
    step: float = 1 / 25,
) -> Flight | None:
    """The best path for the ball seen at `times` (seconds from the hit) until `end`.

    `start_near` and `end_near` are the places of the players who hit. They are a gentle hint,
    used for drawing and never when measuring how good this is.
    """
    seen = ~np.isnan(pixels).any(1)
    times, pixels = times[seen], pixels[seen]
    if len(times) < 5:
        return None
    hints = [(0.0, start_near), (end, end_near)]
    hints = [(t, np.asarray(p, float)) for t, p in hints if p is not None]
    problem = _Problem(camera, times, pixels, end, hints)
    moments = np.arange(3 * step, end - 1.5 * step, 2 * step)

    # A bounce nobody saw the ball leave cannot be told from noise.
    third_last = times[-3] if len(times) > 3 else end
    moments = moments[moments < third_last]
    options = [problem.fit([], [])]
    singles = [problem.fit([t], [FLOOR]) for t in moments]
    options += singles
    # Two and three bounces start from the best floor bounces instead of trying every pair.
    for first in sorted(singles, key=lambda f: f.cost)[:6]:
        t1 = first.bounces[0].time
        later = [t for t in moments if t > t1 + 1.5 * step]
        doubles = [problem.fit([t1, t], [FLOOR, w]) for t, w in product(later, WALLS)]
        options += doubles
        for second in sorted(doubles, key=lambda f: f.cost)[:2]:
            t2, name = second.bounces[1].time, second.bounces[1].surface
            wall = next(w for w in WALLS if w[0] == name)
            rest = [t for t in moments if t > t2 + 1.5 * step]
            others = [w for w in WALLS if w[1] != wall[1]]
            options += [
                problem.fit([t1, t2, t], [FLOOR, wall, w]) for t, w in product(rest, others)
            ]
    leaders = sorted(options, key=lambda f: f.cost)[:4]
    return min((problem.polish(f, step) for f in leaders), key=lambda f: f.cost)


class _Problem:
    def __init__(self, camera, times, pixels, end, hints):
        self.camera, self.times, self.pixels = camera, times, pixels
        self.end, self.hints = end, hints
        self.grid = np.linspace(0, end, max(8, round(end * 120) + 1))
        cx, cy = camera.centre
        r = camera.rotation
        # Each pixel gives two planes that contain the ball: normal . (point - camera) = 0.
        self.normals = np.concatenate(
            [
                (pixels[:, :1] - cx) * r[2] - camera.focal * r[0],
                (pixels[:, 1:] - cy) * r[2] - camera.focal * r[1],
            ]
        )
        self.depth = np.full(len(times), np.linalg.norm(camera.position - [5, 10, 1]))

    def fit(self, moments, surfaces, rounds: int = 3) -> Flight:
        """Solves the path for bounces at fixed moments on fixed surfaces."""
        breaks = np.array([0.0, *moments, self.end])
        count = len(breaks) - 1
        fall, gained = _dropped(self.grid, breaks, None)
        depth, trust = self.depth, np.ones(len(self.times))
        for _ in range(rounds):
            solution = self._linear(breaks, count, surfaces, fall, gained, depth, trust)
            path = self._path(solution, self.grid, breaks, fall)
            fall, gained = _dropped(self.grid, breaks, path)
            here = _sample(self.grid, self._path(solution, self.grid, breaks, fall), self.times)
            depth = np.maximum((here - self.camera.position) @ self.camera.rotation[2], 5.0)
            miss = self._miss(here)
            trust = 1 / np.sqrt(1 + (miss / (3 * PIXEL_NOISE)) ** 2)
        path = self._path(solution, self.grid, breaks, fall)
        miss = self._miss(_sample(self.grid, path, self.times))
        return Flight(
            times=self.grid,
            path=path,
            bounces=tuple(Bounce(float(t), s[0]) for t, s in zip(moments, surfaces, strict=True)),
            error=float(np.median(miss)),
            cost=float(self._cost(miss, path, solution, gained, breaks, surfaces)),
        )

    def _miss(self, points) -> np.ndarray:
        # A path that goes behind the camera has no pixel: that is a very large error, not a gap.
        gap = np.linalg.norm(self.camera.project(points) - self.pixels, axis=1)
        return np.nan_to_num(gap, nan=1e4).clip(max=1e4)

    def polish(self, flight: Flight, step: float) -> Flight:
        """Moves each bounce a little while that improves the path."""
        known = {s[0]: s for s in (FLOOR, *WALLS)}
        best, size = flight, step
        while size > step / 8:
            better = best
            for k in range(len(best.bounces)):
                for move in (-size, size):
                    moments = [b.time for b in best.bounces]
                    moments[k] += move
                    if (np.diff([0.0, *moments, self.end]) < step).any():
                        continue
                    trial = self.fit(moments, [known[b.surface] for b in best.bounces])
                    better = min(better, trial, key=lambda f: f.cost)
            if better is best:
                size /= 2
            best = better
        return best

    def _linear(self, breaks, count, surfaces, fall, gained, depth, trust):
        size = 3 + 3 * count
        rows, values = [], []
        scale = np.tile(trust / (depth * PIXEL_NOISE), 2)
        times = np.tile(self.times, 2)
        dropped = _sample(self.grid, fall, times)
        weights = _weights(times, breaks)  # seconds spent in each arc until that moment
        a = np.empty((len(times), size))
        a[:, :3] = self.normals
        for k in range(count):
            a[:, 3 + 3 * k : 6 + 3 * k] = self.normals * weights[:, k : k + 1]
        b = np.einsum("ij,ij->i", self.normals, self.camera.position - dropped)
        rows.append(a * scale[:, None])
        values.append(b * scale)
        fixed = [(t, axis, value, 0.01) for t, (_, axis, value) in zip(breaks[1:], surfaces)]
        for t, place in self.hints:
            fixed += [(t, k, place[k], s) for k, s in enumerate(REACH)]
        for t, axis, value, sigma in fixed:
            row = np.zeros(size)
            row[axis] = 1
            row[3 + axis :: 3] = _weights(np.array([t]), breaks)[0]
            rows.append(row[None] / sigma)
            values.append([(value - _sample(self.grid, fall, np.array([t]))[0, axis]) / sigma])
        for k, (_, axis, _) in enumerate(surfaces):
            for j in range(3):
                keeps, margin = _bounce(j, axis)
                row = np.zeros(size)
                row[3 + 3 * (k + 1) + j] = 1
                row[3 + 3 * k + j] = -keeps
                rows.append(row[None] / margin)
                values.append([keeps * gained[k, j] / margin])
        # Nobody hits a ball at 60 m/s: a very soft pull that only matters when pixels say nothing.
        rows.append(np.eye(size)[3:] / 60)
        values.append(np.zeros(size - 3))
        return np.linalg.lstsq(np.concatenate(rows), np.concatenate(values), rcond=None)[0]

    def _path(self, solution, times, breaks, fall):
        weights = _weights(times, breaks)
        speeds = solution[3:].reshape(-1, 3)
        return solution[:3] + weights @ speeds + _sample(self.grid, fall, times)

    def _cost(self, miss, path, solution, gained, breaks, surfaces) -> float:
        scaled = (miss / PIXEL_NOISE) ** 2
        cost = np.minimum(scaled, 25).sum() + BOUNCE_PRICE * len(surfaces)
        inside = np.stack(
            [path[:, 0], court.WIDTH - path[:, 0], path[:, 1], court.LENGTH - path[:, 1]], 1
        )
        cost += 40 * np.clip(-path[:, 2], 0, None).max() ** 0.5 * 10
        # Over the fence is legal, through the glass is not.
        low = path[:, 2] < court.GLASS
        cost += 200 * np.clip(-inside[low] - 0.15, 0, None).max(initial=0)
        speeds = solution[3:].reshape(-1, 3)
        for k, (_, axis, value) in enumerate(surfaces):
            arriving, leaving = speeds[k] + gained[k], speeds[k + 1]
            for j in range(3):
                keeps, margin = _bounce(j, axis)
                cost += ((leaving[j] - keeps * arriving[j]) / margin) ** 2
            towards = 1.0 if value > 1 else -1.0
            # It has to arrive at the surface and leave it, never go through.
            cost += 60 * (arriving[axis] * towards < 0) + 60 * (leaving[axis] * towards > 0)
        for t, place in self.hints:
            gap = _sample(self.grid, path, np.array([t]))[0] - place
            cost += float(((gap / REACH) ** 2).sum())
        return cost


def _weights(times: np.ndarray, breaks: np.ndarray) -> np.ndarray:
    """Seconds each moment has already spent inside each arc. The last arc goes on for ever."""
    lengths = np.diff(breaks)
    spent = times[:, None] - breaks[None, :-1]
    out = np.clip(spent, 0, lengths)
    out[:, -1] = np.maximum(spent[:, -1], 0)
    out[:, 0] = np.where(times < 0, times, out[:, 0])
    return out


def _bounce(axis: int, across: int) -> tuple[float, float]:
    """Share of the speed that survives in this direction, and its margin."""
    return (-KEEPS_ACROSS, MARGIN_ACROSS) if axis == across else (KEEPS_ALONG, MARGIN_ALONG)


def _dropped(grid, breaks, path) -> tuple[np.ndarray, np.ndarray]:
    """How far gravity and air have moved the ball by each moment, apart from its launch speeds,
    and how much speed they had added by the end of each arc.

    Air depends on the speed, which is not known yet, so it uses the path of the round before.
    """
    pull = np.zeros((len(grid), 3))
    pull[:, 2] = -GRAVITY
    if path is not None:
        speed = np.gradient(path, grid, axis=0)
        fast = np.linalg.norm(speed, axis=1, keepdims=True).clip(max=60)
        pull -= DRAG * fast * speed.clip(-60, 60)
    step = np.diff(grid)[:, None]
    change = pull[:-1] * step
    arc = np.clip(np.searchsorted(breaks, grid[:-1] + 1e-9, side="right") - 1, 0, len(breaks) - 2)
    total = np.r_[np.zeros((1, 3)), np.cumsum(change, axis=0)]
    starts = np.searchsorted(arc, np.arange(len(breaks) - 1))
    ends = np.r_[starts[1:], len(change)]
    speed = total[:-1] - total[starts][arc]
    moved = np.cumsum((speed + change / 2) * step, axis=0)
    return np.r_[np.zeros((1, 3)), moved], total[ends] - total[starts]


def _sample(grid, values, times) -> np.ndarray:
    return np.stack([np.interp(times, grid, values[:, k]) for k in range(3)], 1)
