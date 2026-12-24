"""The ball in 3D, from one camera.

A camera gives a line of sight, not a height. What fixes the height is physics: between two
contacts the ball can only fall as gravity and air allow, and only one curve in space matches all
the lines of sight at once. For a known sequence of bounces that curve comes from a linear system,
so every allowed sequence is solved, hundreds at a time, and the one that explains the pixels best
wins.

Allowed by the rules between two hits: nothing, the floor, the floor and one wall, the floor and
two walls.
"""

from dataclasses import dataclass

import numpy as np

from . import court
from .camera import Camera

GRAVITY = 9.81
RADIUS = court.BALL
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
STARTS = 3  # guesses of each sequence of bounces that are improved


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

    @property
    def surfaces(self) -> tuple[str, ...]:
        return tuple(b.surface for b in self.bounces)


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

    `start_near` and `end_near` are where the players who hit were standing. Without them a short
    flat shot fits many different depths.
    """
    found = options(camera, times, pixels, end, start_near, end_near, step)
    return found[0] if found else None


def options(
    camera: Camera,
    times: np.ndarray,
    pixels: np.ndarray,
    end: float,
    start_near: np.ndarray | None = None,
    end_near: np.ndarray | None = None,
    step: float = 1 / 25,
    most: int = 4,
    fine: bool = True,
) -> list[Flight]:
    """The best path for each sequence of bounces that could explain the pixels, best first.

    Without `fine` the bounces stay on whole frames, for whoever will move them later.
    """
    seen = ~np.isnan(pixels).any(1)
    times, pixels = times[seen], pixels[seen]
    if len(times) < 5:
        return []
    hints = [(0.0, start_near), (end, end_near)]
    hints = [(t, np.asarray(p, float)) for t, p in hints if p is not None]
    problem = _Problem(camera, times, pixels, end, hints)
    moments = np.arange(3 * step, end - 1.5 * step, 2 * step)
    # A bounce nobody saw the ball leave cannot be told from noise.
    moments = moments[moments < times[-3]]

    tried = [problem.fit([()], [()])]
    ones = problem.fit([(t,) for t in moments], [(FLOOR,)] * len(moments))
    tried.append(ones)
    twos, threes = [], []
    # Two and three bounces start from the best floor bounces instead of trying every pair.
    for t1 in ones.best(6):
        later = moments[moments > t1[0] + 1.5 * step]
        twos += [((*t1, t), (FLOOR, wall)) for t in later for wall in WALLS]
    if twos:
        doubles = problem.fit(*zip(*twos, strict=True))
        tried.append(doubles)
        for k in np.argsort(doubles.cost)[:8]:
            before, (floor, wall) = twos[k]
            rest = moments[moments > before[1] + 1.5 * step]
            others = [w for w in WALLS if w[1] != wall[1]]
            threes += [((*before, t), (floor, wall, w)) for t in rest for w in others]
    if threes:
        tried.append(problem.fit(*zip(*threes, strict=True)))

    best = {}
    for batch in tried:
        leaders = problem.polish(batch.leaders(STARTS), step) if fine else batch.leaders(1)
        for flight in leaders.flights(problem.grid):
            name = flight.surfaces
            if name not in best or flight.cost < best[name].cost:
                best[name] = flight
    return sorted(best.values(), key=lambda f: f.cost)[:most]


@dataclass(frozen=True)
class _Batch:
    """Many answers to the same question, one for each guess of when and where it bounced."""

    moments: list[tuple]
    surfaces: list[tuple]
    path: np.ndarray
    error: np.ndarray
    cost: np.ndarray

    def best(self, count: int) -> list[tuple]:
        return [self.moments[k] for k in np.argsort(self.cost)[:count]]

    def pick(self, rows) -> "_Batch":
        return _Batch(
            [self.moments[k] for k in rows],
            [self.surfaces[k] for k in rows],
            self.path[rows],
            self.error[rows],
            self.cost[rows],
        )

    def leaders(self, starts: int) -> "_Batch":
        """The best guesses of each sequence of surfaces."""
        rows, seen = [], {}
        for k in np.argsort(self.cost):
            name = tuple(s[0] for s in self.surfaces[k])
            seen[name] = seen.get(name, 0) + 1
            if seen[name] <= starts:
                rows.append(int(k))
        return self.pick(rows)

    def flights(self, grid) -> list[Flight]:
        return [
            Flight(
                times=grid,
                path=self.path[k],
                bounces=tuple(Bounce(float(t), s[0]) for t, s in zip(m, walls, strict=True)),
                error=float(self.error[k]),
                cost=float(self.cost[k]),
            )
            for k, (m, walls) in enumerate(zip(self.moments, self.surfaces, strict=True))
        ]


class _Problem:
    def __init__(self, camera, times, pixels, end, hints):
        self.camera, self.times, self.pixels = camera, times, pixels
        self.end, self.hints = end, hints
        self.grid = np.linspace(0, end, max(8, round(end * 75) + 1))
        self.near = _places(self.grid, times)
        cx, cy = camera.centre
        r = camera.rotation
        # Each pixel gives two planes that contain the ball: normal . (point - camera) = 0.
        self.normals = np.concatenate(
            [
                (pixels[:, :1] - cx) * r[2] - camera.focal * r[0],
                (pixels[:, 1:] - cy) * r[2] - camera.focal * r[1],
            ]
        )

    def fit(self, moments, surfaces, rounds: int = 3) -> _Batch:
        """The best path for each guess. All the guesses have the same number of bounces."""
        moments, surfaces = list(moments), list(surfaces)
        if not moments:
            empty = np.zeros(0)
            return _Batch([], [], np.zeros((0, len(self.grid), 3)), empty, empty)
        count, bounces = len(moments), len(moments[0])
        breaks = np.c_[
            np.zeros(count), np.reshape(moments, (count, bounces)), np.full(count, self.end)
        ]
        walls = _Walls.of(surfaces)
        weights = _weights(self.times, breaks), _weights(self.grid, breaks)
        depth = np.full((count, len(self.times)), np.linalg.norm(self.camera.position - [5, 10, 1]))
        trust = np.ones_like(depth)
        fall, gained = _dropped(self.grid, breaks, None)
        for _ in range(rounds):
            solution = self._linear(breaks, weights[0], walls, fall, gained, depth, trust)
            path = _path(solution, weights[1], fall)
            fall, gained = _dropped(self.grid, breaks, path)
            here = _path(solution, weights[0], _sample(fall, self.near))
            depth = (here - self.camera.position) @ self.camera.rotation[2]
            depth = np.maximum(depth, 5.0)
            miss = self._miss(here)
            trust = 1 / np.sqrt(1 + (miss / (3 * PIXEL_NOISE)) ** 2)
        path = _path(solution, weights[1], fall)
        cost = self._cost(miss, path, solution, gained, walls)
        return _Batch(moments, surfaces, path, np.median(miss, axis=1), cost)

    def _miss(self, points) -> np.ndarray:
        # A path that goes behind the camera has no pixel: that is a very large error, not a gap.
        seen = self.camera.project(points.reshape(-1, 3)).reshape(*points.shape[:2], 2)
        gap = np.linalg.norm(seen - self.pixels, axis=2)
        return np.nan_to_num(gap, nan=1e4).clip(max=1e4)

    def polish(self, batch: _Batch, step: float) -> _Batch:
        """Moves each bounce of each guess a little while that improves its path."""
        if not batch.moments or not batch.moments[0]:
            return batch
        size = step
        while size > step / 8:
            bounces = len(batch.moments[0])
            moves = size * np.concatenate([np.eye(bounces), -np.eye(bounces)])
            trials = [
                (k, tuple(np.add(m, move))) for k, m in enumerate(batch.moments) for move in moves
            ]
            trials = [
                (k, t) for k, t in trials if (np.diff([0.0, *t, self.end]) >= step - 1e-9).all()
            ]
            found = self.fit([t for _, t in trials], [batch.surfaces[k] for k, _ in trials])
            better = {}
            for row, (k, _) in enumerate(trials):
                if found.cost[row] < min(batch.cost[k], better.get(k, (np.inf,))[0]) - 1e-3:
                    better[k] = (found.cost[row], row)
            if not better:
                size /= 2
                continue
            for k, (_, row) in better.items():
                batch.moments[k] = found.moments[row]
                batch.path[k] = found.path[row]
                batch.error[k], batch.cost[k] = found.error[row], found.cost[row]
        return batch

    def _linear(self, breaks, weights, walls, fall, gained, depth, trust):
        """Least squares: a start and a launch speed for each arc, for every guess at once."""
        count, arcs = len(breaks), breaks.shape[1] - 1
        size = 3 + 3 * arcs
        square, right = np.zeros((count, size, size)), np.zeros((count, size))

        def add(rows, values):
            nonlocal square, right
            turned = np.swapaxes(rows, 1, 2)
            square = square + turned @ rows
            right = right + (turned @ values[..., None])[..., 0]

        def position(at_weights):
            """Rows that give the place of the ball at one moment of each guess."""
            rows = np.zeros((count, 3, size))
            for j in range(3):
                rows[:, j, j] = 1
                rows[:, j, 3 + j :: 3] = at_weights
            return rows

        scale = np.tile(trust / (depth * PIXEL_NOISE), 2)[..., None]
        spent = np.concatenate([weights, weights], 1)
        rows = np.empty((count, len(self.normals), size))
        rows[..., :3] = self.normals
        rows[..., 3:] = (spent[..., None] * self.normals[:, None, :]).reshape(count, -1, 3 * arcs)
        dropped = np.tile(_sample(fall, self.near), (1, 2, 1))
        values = ((self.camera.position - dropped) * self.normals).sum(-1)
        add(rows * scale, values * scale[..., 0])

        every = np.arange(count)
        for k in range(arcs - 1):
            here = position(_weights(breaks[:, k + 1 : k + 2], breaks, own=True)[:, 0])
            axis = walls.axis[:, k]
            fell = _sample(fall, _places(self.grid, breaks[:, k + 1]), own=True)
            add(
                here[every, axis][:, None] / 0.01,
                (walls.value[:, k] - fell[every, axis])[:, None] / 0.01,
            )
            leaves = np.zeros((count, 3, size))
            for j in range(3):
                leaves[:, j, 6 + 3 * k + j] = 1
                leaves[:, j, 3 + 3 * k + j] = -walls.keeps[:, k, j]
            margin = walls.margin[:, k]
            add(leaves / margin[..., None], walls.keeps[:, k] * gained[:, k] / margin)
        for t, place in self.hints:
            moment = np.array([t])
            fell = _sample(fall, _places(self.grid, moment))[:, 0]
            here = position(_weights(moment, breaks)[:, 0])
            add(here / np.array(REACH)[:, None], (place - fell) / REACH)
        # Nobody hits a ball at 60 m/s: a very soft pull that only matters when pixels say nothing.
        square[:, range(3, size), range(3, size)] += 1 / 60**2
        return np.linalg.solve(square, right[..., None])[..., 0]

    def _cost(self, miss, path, solution, gained, walls) -> np.ndarray:
        cost = np.minimum((miss / PIXEL_NOISE) ** 2, 25).sum(1) + BOUNCE_PRICE * walls.axis.shape[1]
        x, y, z = path[..., 0], path[..., 1], path[..., 2]
        cost += 400 * np.maximum(-z, 0).max(1) ** 0.5
        # Over the fence is legal, through the glass is not.
        outside = np.maximum.reduce([-x, x - court.WIDTH, -y, y - court.LENGTH]) - 0.15
        cost += 200 * np.where(z < court.GLASS, outside, 0).max(1).clip(min=0)
        speeds = solution[:, 3:].reshape(len(solution), -1, 3)
        arriving, leaving = speeds[:, :-1] + gained[:, :-1], speeds[:, 1:]
        cost += (((leaving - walls.keeps * arriving) / walls.margin) ** 2).sum((1, 2))
        # It has to arrive at the surface and leave it, never go through.
        towards = np.where(walls.value > 1, 1.0, -1.0)
        axis = walls.axis[..., None]
        come = np.take_along_axis(arriving, axis, 2)[..., 0] * towards
        go = np.take_along_axis(leaving, axis, 2)[..., 0] * towards
        cost += 60 * ((come < 0).sum(1) + (go > 0).sum(1))
        for t, place in self.hints:
            gap = path[:, 0 if t == 0 else -1] - place
            cost += ((gap / REACH) ** 2).sum(1)
        return cost


@dataclass(frozen=True)
class _Walls:
    """The surface of each bounce, with one row per guess."""

    axis: np.ndarray
    value: np.ndarray
    keeps: np.ndarray
    margin: np.ndarray

    @classmethod
    def of(cls, surfaces) -> "_Walls":
        shape = (len(surfaces), len(surfaces[0]))
        axis = np.array([[s[1] for s in row] for row in surfaces], int).reshape(shape)
        value = np.array([[s[2] for s in row] for row in surfaces], float).reshape(shape)
        across = axis[..., None] == np.arange(3)
        return cls(
            axis,
            value,
            np.where(across, -KEEPS_ACROSS, KEEPS_ALONG),
            np.where(across, MARGIN_ACROSS, MARGIN_ALONG),
        )


def bounce(axis: int, across: int) -> tuple[float, float]:
    """Share of the speed that survives in this direction, and its margin."""
    return (-KEEPS_ACROSS, MARGIN_ACROSS) if axis == across else (KEEPS_ALONG, MARGIN_ALONG)


def _weights(times: np.ndarray, breaks: np.ndarray, own: bool = False) -> np.ndarray:
    """Seconds each moment has already spent inside each arc: (guesses, moments, arcs).

    With `own` each guess has its own moments. The last arc goes on for ever.
    """
    lengths = np.diff(breaks, axis=1)[:, None]
    moments = times if own else times[None]
    spent = moments[..., None] - breaks[:, None, :-1]
    out = np.clip(spent, 0, lengths)
    out[..., -1] = np.maximum(spent[..., -1], 0)
    return out


def _path(solution, weights, fall) -> np.ndarray:
    speeds = solution[:, 3:].reshape(len(solution), -1, 3)
    return solution[:, None, :3] + weights @ speeds + fall


def _dropped(grid, breaks, path) -> tuple[np.ndarray, np.ndarray]:
    """How far gravity and air have moved the ball by each moment, apart from its launch speeds,
    and how much speed they had added by the end of each arc.

    Air depends on the speed, which is not known yet, so it uses the path of the round before.
    """
    count, arcs = len(breaks), breaks.shape[1] - 1
    step = grid[1] - grid[0]
    pull = np.zeros((count, len(grid), 3))
    pull[..., 2] = -GRAVITY
    if path is not None:
        speed = np.gradient(path, step, axis=1)
        fast = np.linalg.norm(speed, axis=2, keepdims=True).clip(max=60)
        pull -= DRAG * fast * speed.clip(-60, 60)
    change = pull[:, :-1] * step
    arc = (grid[None, :-1, None] + 1e-9 >= breaks[:, None, 1:-1]).sum(-1)
    total = np.concatenate([np.zeros((count, 1, 3)), np.cumsum(change, axis=1)], 1)
    starts = np.stack([(arc < k).sum(1) for k in range(arcs + 1)], 1)
    marks = np.take_along_axis(total, starts[..., None], 1)
    speed = total[:, :-1] - np.take_along_axis(marks, arc[..., None], 1)
    moved = np.cumsum((speed + change / 2) * step, axis=1)
    moved = np.concatenate([np.zeros((count, 1, 3)), moved], 1)
    gained = np.diff(marks, axis=1)
    # A bounce falls between two moments of the grid, and the speed ends there, not a moment later.
    for k in range(1, arcs):
        late = grid[np.minimum(starts[:, k], len(grid) - 1)] - breaks[:, k]
        after = np.arange(len(grid)) >= starts[:, k, None]
        moved -= after[..., None] * (gained[:, k - 1] * late[:, None])[:, None]
    return moved, gained


def _places(grid, times) -> tuple[np.ndarray, np.ndarray]:
    """Between which moments of the grid each time falls, and how far along."""
    spot = np.clip(times / (grid[1] - grid[0]), 0, len(grid) - 1)
    k = np.minimum(spot.astype(int), len(grid) - 2)
    return k, spot - k


def _sample(values, places, own: bool = False) -> np.ndarray:
    """Values at some places of the grid: the same for every guess, or one `own` for each."""
    k, share = places
    if own:
        every = np.arange(len(values))
        return values[every, k] * (1 - share[:, None]) + values[every, k + 1] * share[:, None]
    return values[:, k] * (1 - share[:, None]) + values[:, k + 1] * share[:, None]
