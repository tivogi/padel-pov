"""The ball over a whole point.

Solved one by one, two shots that meet at a hit end and begin in different places, about a metre
apart, because one camera sees direction much better than depth. But a racket hits one ball in one
place. So here all the shots of a point are one chain of arcs, and everything is fitted together:
where the ball was at each hit and bounce, when each of them happened, and how fast it left.

What ties the chain, besides the pixels:
  - each arc begins where the one before ends;
  - a bounce happens on its surface and gives back part of the speed, never more than it got;
  - a shot goes over the net and lands on the side of whoever hits next;
  - a hit happens near the player who made it, close to the moment the detector found.

It is a least squares problem, solved as in bundle adjustment: arcs fly with real air resistance,
and the unknowns are improved a little at a time (Levenberg-Marquardt).
"""

from dataclasses import dataclass, replace
from itertools import pairwise

import numpy as np
from scipy import linalg, sparse

from . import arcs, court
from .arcs import DRAG, FLOOR, GRAVITY, PIXEL_NOISE, RADIUS, WALLS, Bounce, Flight
from .camera import Camera

SURFACES = {s[0]: s for s in (FLOOR, *WALLS)}
STEPS = 12  # pieces of each arc when it is integrated
OWN = 10  # unknowns of each arc: place, speed, push of the spin, moment it begins
MEETS = 0.01  # metres
HIT_MOMENT = 0.06  # seconds: how well the detector knows the moment of a hit
SPIN = 1.5  # m/s2: how much a spinning ball strays from a plain one
CLEARS = 0.05  # metres of tolerance at the net, the floor and the glass
BOUNCIEST = 0.88  # share of the speed across a surface that no padel ball gives back
GAINS = 0.2  # m/s of tolerance for a ball that leaves a bounce faster than that
OVER = 0.3  # metres that a racket can reach over the net
LIFTS = 0.12  # metres: a racket does not fit under a lower ball
OUTLIER = 9.0  # pixels: from here on a mark counts less and less
SETTLED = 1e-3
SHORTEST = 0.03  # seconds that any arc lasts
LATE = (0.12, 0.24, 0.36)  # seconds
UNUSED = 2.0  # what it costs to leave out a mark before the first hit or after the last


@dataclass(frozen=True)
class Hit:
    time: float  # seconds
    side: int  # 0 far, 1 near
    feet: np.ndarray | None = None  # where the player was, (x, y)
    height: float = arcs.HIT_HEIGHT  # usual height of a hit like this one, and how much it varies
    spread: float = arcs.REACH[2]
    reach: float = arcs.REACH[0]  # how far from the feet the ball is hit
    late: bool = False  # the ball may leave the racket well after `time`, as in a serve

    @property
    def guess(self) -> np.ndarray | None:
        return None if self.feet is None else np.r_[self.feet, self.height]


@dataclass(frozen=True)
class Chain:
    """A guess of the whole point: one row for each arc."""

    place: np.ndarray
    speed: np.ndarray
    push: np.ndarray
    times: np.ndarray  # when each arc begins, and at the end when the last one ends
    shot: np.ndarray  # the shot each arc belongs to
    ends: tuple[str, ...]  # what ends each arc: "hit" or the name of a surface

    def pattern(self, shot: int) -> tuple[str, ...]:
        return tuple(e for e, s in zip(self.ends, self.shot, strict=True) if s == shot)[:-1]


@dataclass(frozen=True)
class Solution:
    chain: Chain
    cost: float
    hits: np.ndarray  # when each hit happened, in seconds
    contacts: np.ndarray  # and where
    error: np.ndarray  # typical distance to the marked ball in each shot, in pixels

    def at(self, times) -> np.ndarray:
        return _at(self.chain, np.asarray(times, float))

    def bounces(self) -> list[Bounce]:
        chain = self.chain
        inner = zip(chain.times[1:], chain.ends, strict=True)
        return [Bounce(float(t), e) for t, e in inner if e != "hit"]


def solve(
    camera: Camera, times: np.ndarray, pixels: np.ndarray, hits: list[Hit], spin: float = SPIN
) -> Solution | None:
    """The ball between the first hit and the last, or nothing when it was seen too little."""
    seen = ~np.isnan(pixels).any(1) & (times >= hits[0].time) & (times <= hits[-1].time)
    times, pixels = times[seen], pixels[seen]
    options = []
    for a, b in pairwise(hits):
        inside = (times >= a.time) & (times <= b.time)
        seconds = b.time - a.time
        marks = (times[inside] - a.time, pixels[inside])
        found = arcs.options(camera, *marks, seconds, a.guess, b.guess, fine=False)
        if not found:
            return None
        options.append(found)
    problem = _Problem(camera, times, pixels, hits, spin)
    best = problem.settle(_join([o[0] for o in options], hits))
    if hits[0].late:
        # Before a serve the ball bounces on the floor, and that is not part of the shot.
        for wait in LATE:
            start, end = hits[0].time + wait, hits[1].time
            inside = (times >= start) & (times <= end)
            marks = (times[inside] - start, pixels[inside])
            spots = (hits[0].guess, hits[1].guess)
            found = arcs.options(camera, *marks, end - start, *spots, fine=False)[:2]
            best = problem.try_out(best, 0, [(flight, wait) for flight in found])
    # A shot read alone may choose the wrong bounces. Its neighbours know better.
    for _ in range(2):
        before = best
        for shot, found in enumerate(options):
            others = [(f, 0.0) for f in found if f.surfaces != best.pattern(shot)]
            best = problem.try_out(best, shot, others)
        if best is before:
            break
    best = problem.settle(best)
    return problem.describe(best)


def _pieces(flight: Flight, start: float, shot: int):
    """A shot solved alone, cut in arcs."""
    moments = np.array([0.0, *(b.time for b in flight.bounces), flight.times[-1]])
    speed = np.gradient(flight.path, flight.times, axis=0)
    rows = []
    for k, t in enumerate(moments[:-1]):
        # Just after the bounce, so that the speed is the one the ball leaves with.
        later = min(t + 0.02, (t + moments[k + 1]) / 2)
        leaving = [np.interp(later, flight.times, speed[:, j]) for j in range(3)]
        rows.append((flight.at(t), leaving, start + t))
    ends = (*flight.surfaces, "hit")
    return rows, ends, [shot] * len(rows)


def _join(flights: list[Flight], hits: list[Hit]) -> Chain:
    rows, ends, shots = [], [], []
    for k, flight in enumerate(flights):
        more = _pieces(flight, hits[k].time, k)
        rows, ends, shots = rows + more[0], ends + list(more[1]), shots + more[2]
    place, speed, begins = (np.array(v, float) for v in zip(*rows, strict=True))
    times = np.r_[begins, hits[-1].time]
    return Chain(place, speed, np.zeros_like(speed), times, np.array(shots), tuple(ends))


def _swap(chain: Chain, shot: int, flight: Flight, wait: float = 0.0) -> Chain:
    """The same point with other bounces in one shot, that may also begin later."""
    old = np.flatnonzero(chain.shot == shot)
    first, last = old[0], old[-1] + 1
    start, end = chain.times[first] + wait, chain.times[last]
    rows, ends, shots = _pieces(flight, 0.0, shot)
    place, speed, begins = (np.array(v, float) for v in zip(*rows, strict=True))
    begins = start + begins * (end - start) / flight.times[-1]

    def put(values, new):
        return np.concatenate([values[:first], new, values[last:]])

    return Chain(
        put(chain.place, place),
        put(chain.speed, speed),
        put(chain.push, np.zeros_like(speed)),
        np.concatenate([chain.times[:first], begins, chain.times[last:]]),
        put(chain.shot, np.array(shots)),
        (*chain.ends[:first], *ends, *chain.ends[last:]),
    )


def _cut(chain: Chain, rows: np.ndarray) -> Chain:
    return Chain(
        chain.place[rows],
        chain.speed[rows],
        chain.push[rows],
        chain.times[rows[0] : rows[-1] + 2],
        chain.shot[rows],
        chain.ends[rows[0] : rows[-1] + 1],
    )


def _put_back(chain: Chain, rows: np.ndarray, part: Chain) -> Chain:
    first, last = rows[0], rows[-1] + 1

    def put(values, new):
        return np.concatenate([values[:first], new, values[last:]])

    return Chain(
        put(chain.place, part.place),
        put(chain.speed, part.speed),
        put(chain.push, part.push),
        np.concatenate([chain.times[:first], part.times, chain.times[last + 1 :]]),
        put(chain.shot, part.shot),
        (*chain.ends[:first], *part.ends, *chain.ends[last:]),
    )


def fly(place, speed, push, length) -> tuple[np.ndarray, np.ndarray]:
    """Each arc under gravity, air and the push of the spin. One row per arc, STEPS + 1 moments."""
    pull = push - np.array([0, 0, GRAVITY])

    def change(v):
        return pull - DRAG * np.linalg.norm(v, axis=-1, keepdims=True) * v

    step = (length / STEPS)[..., None]
    places, speeds = [place], [speed]
    for _ in range(STEPS):
        a = change(speed)
        b = change(speed + a * step / 2)
        c = change(speed + b * step / 2)
        d = change(speed + c * step)
        place = place + step * (speed + step / 6 * (a + b + c))
        speed = speed + step / 6 * (a + 2 * b + 2 * c + d)
        places.append(place)
        speeds.append(speed)
    return np.stack(places, -2), np.stack(speeds, -2)


def _inside(places, speeds, length, spent) -> np.ndarray:
    """The place at some seconds of an arc, between the moments that were integrated."""
    step = length / STEPS
    k = np.clip((spent / step).astype(int), 0, STEPS - 1)
    u = (spent / step - k)[..., None]
    index = np.indices(k.shape)
    p0, p1 = places[(*index, k)], places[(*index, k + 1)]
    v0, v1 = speeds[(*index, k)] * step[..., None], speeds[(*index, k + 1)] * step[..., None]
    return (
        (1 + 2 * u) * (1 - u) ** 2 * p0
        + u * (1 - u) ** 2 * v0
        + u**2 * (3 - 2 * u) * p1
        + u**2 * (u - 1) * v1
    )


def _at(chain: Chain, times: np.ndarray) -> np.ndarray:
    length = np.diff(chain.times)
    places, speeds = fly(chain.place, chain.speed, chain.push, length)
    arc = np.clip(np.searchsorted(chain.times, times, side="right") - 1, 0, len(length) - 1)
    return _inside(places[arc], speeds[arc], length[arc], times - chain.times[arc])


class _Problem:
    """Everything that is known about one point."""

    def __init__(self, camera: Camera, times, pixels, hits: list[Hit], spin: float):
        self.camera, self.times, self.pixels, self.hits = camera, times, pixels, hits
        self.spin = spin

    # --- what each guess gets wrong ------------------------------------------------------------

    def _arc_errors(self, chain: Chain, x: np.ndarray, layout: "_Layout") -> list[np.ndarray]:
        """Errors that depend on one arc and on when it ends. `x` is (guesses, arcs, OWN + 1)."""
        place, speed, push = x[..., :3], x[..., 3:6], x[..., 6:9]
        begins, ends = x[..., 9], x[..., 10]
        length = np.maximum(ends - begins, 0.01)
        places, speeds = fly(place, speed, push, length)

        arc = layout.arc
        here = _inside(places[:, arc], speeds[:, arc], length[:, arc], self.times - begins[:, arc])
        seen = self.camera.project(here.reshape(-1, 3)).reshape(*here.shape[:2], 2)
        pixel = np.nan_to_num(seen - self.pixels, nan=1e3).clip(-1e3, 1e3) / PIXEL_NOISE
        pixel = pixel * layout.used[None, :, None]

        last, arriving = places[:, :, -1], speeds[:, :, -1]
        on = layout.bounces
        surface = (np.take_along_axis(last[:, on], layout.axis[None, :, None], 2)[..., 0]) - (
            layout.value
        )
        # Never under the floor, never through the glass.
        x_, y_, z_ = places[..., 0], places[..., 1], places[..., 2]
        low = np.where(z_ < court.GLASS, 1.0, 0.0)
        out = [
            -x_ * low,
            (x_ - court.WIDTH) * low,
            -y_ * low,
            (y_ - court.LENGTH) * low,
            -z_,
        ]
        outside = np.stack([np.maximum(o.max(-1), 0) for o in out], -1)
        # Over the net, and down on the other side.
        first = layout.first
        way = layout.way
        y, z = y_[:, first], z_[:, first]
        beyond = (y - court.NET) * way[:, None]
        crossed = (beyond[..., :-1] < 0) & (beyond[..., 1:] >= 0)
        k = crossed.argmax(-1)
        index = np.indices(k.shape)
        y0, y1 = beyond[(*index, k)], beyond[(*index, k + 1)]
        share = np.clip(-y0 / np.where(np.abs(y1 - y0) < 1e-6, 1e-6, y1 - y0), 0, 1)
        height = z[(*index, k)] * (1 - share) + z[(*index, k + 1)] * share
        under = np.maximum(court.NET_CENTRE + RADIUS - height, 0) * crossed.any(-1)
        short = np.maximum(-beyond[..., -1], 0)
        return [
            pixel.reshape(len(x), -1),
            (surface / MEETS),
            (outside / CLEARS).reshape(len(x), -1),
            under / CLEARS,
            short / (2 * CLEARS),
            (speed / 60).reshape(len(x), -1),
            (push / max(self.spin, 1e-6)).reshape(len(x), -1),
            last.reshape(len(x), -1),
            arriving.reshape(len(x), -1),
        ]

    def _system(self, chain: Chain, with_slopes: bool = True):
        """All the errors, and how each one changes with each unknown."""
        layout = _Layout.of(chain, self)
        count = len(chain.ends)
        size = OWN * count + 1
        x = np.concatenate(
            [chain.place, chain.speed, chain.push, chain.times[:-1, None], chain.times[1:, None]], 1
        )
        steps = np.array([1e-4] * 3 + [1e-4] * 3 + [1e-3] * 3 + [1e-5] * 2)
        guesses = [x] + ([x + steps * row for row in np.eye(OWN + 1)] if with_slopes else [])
        parts = self._arc_errors(chain, np.stack(guesses), layout)
        last, arriving = parts.pop(-2), parts.pop(-1)
        errors, rows, columns, slopes = [], [], [], []
        at = 0

        def add(value, entries):
            """`entries` has (columns, slopes), each with one row per error."""
            nonlocal at
            errors.append(value)
            for column, slope in entries:
                rows.append(np.arange(at, at + len(value)))
                columns.append(np.broadcast_to(column, value.shape))
                slopes.append(np.broadcast_to(slope, value.shape))
            at += len(value)

        def own(part, arc):
            """An error of one arc: its ten unknowns and the moment the next one begins."""
            if not with_slopes:
                return []
            change = (part[1:] - part[0]) / steps[:, None]
            return [(OWN * arc + (j if j < OWN else OWN + 9), change[j]) for j in range(OWN + 1)]

        every = np.arange(count)
        owners = [
            np.repeat(layout.arc, 2),
            layout.bounces,
            np.repeat(every, 5),
            layout.first,
            layout.first,
            np.repeat(every, 3),
            np.repeat(every, 3),
        ]
        for part, arc in zip(parts, owners, strict=True):
            add(part[0], own(part, arc))
        self._pixels = (0, len(parts[0][0]))
        self._unused = len(layout.used) - layout.used.sum()

        # Each arc begins where the one before ends.
        inner = np.arange(count - 1)
        if len(inner):
            pick = (inner[:, None] * 3 + np.arange(3)).ravel()
            ends = last[:, pick]
            starts = chain.place[1:].ravel()
            entries = [(c, s / MEETS) for c, s in own(ends, np.repeat(inner, 3))]
            following = (OWN * (inner + 1)[:, None] + np.arange(3)).ravel()
            add((ends[0] - starts) / MEETS, [*entries, (following, -1 / MEETS)])
        # A bounce gives back part of the speed.
        on = layout.bounces
        if len(on):
            pick = (on[:, None] * 3 + np.arange(3)).ravel()
            keeps, margin = layout.keeps.ravel(), layout.margin.ravel()
            come = arriving[:, pick] * keeps
            entries = [(c, -s / margin) for c, s in own(come, np.repeat(on, 3))]
            following = (OWN * (on + 1)[:, None] + 3 + np.arange(3)).ravel()
            add(
                (chain.speed[on + 1].ravel() - come[0]) / margin,
                [*entries, (following, 1 / margin)],
            )
            # Neither faster than it came, nor higher than a ball can bounce.
            across = (OWN * (on + 1) + 3 + layout.axis, np.arange(len(on)), layout.axis)
            for most, whole in ((1.0, True), (BOUNCIEST, False)):
                come = arriving.reshape(len(arriving), count, 3)[:, on]
                leave = chain.speed[on + 1]
                if whole:
                    came, left = np.linalg.norm(come, axis=2), np.linalg.norm(leave, axis=1)
                    turns = leave / np.maximum(left, 1e-6)[:, None]
                    following = [(OWN * (on + 1) + 3 + j, turns[:, j]) for j in range(3)]
                else:
                    came = np.abs(come[:, across[1], across[2]])
                    left = np.abs(leave[across[1], across[2]])
                    following = [(across[0], np.sign(leave[across[1], across[2]]))]
                too_much = np.maximum(left - most * came[0], 0)
                counts = (too_much > 0) / GAINS
                entries = [(c, -most * s * counts) for c, s in own(came, on)]
                add(too_much / GAINS, [*entries, *((c, s * counts) for c, s in following)])
        # Hits: when, at what height, on which side and near whom.
        moments = layout.moments
        found = np.array([h.time for h in self.hits])
        unsure = np.array([HIT_MOMENT * (4 if h.late else 1) for h in self.hits])
        columns_t = np.where(moments < count, OWN * moments + 9, size - 1)
        add((chain.times[moments] - found) / unsure, [(columns_t, 1 / unsure)])
        for k, hit in enumerate(self.hits):
            if k < len(self.hits) - 1:
                place = chain.place[moments[k]]
                entries = [(OWN * moments[k] + np.arange(3), np.ones(3))]
            else:
                pick = 3 * (count - 1) + np.arange(3)
                place = last[0, pick]
                entries = own(last[:, pick], np.full(3, count - 1))
            way = 1 if hit.side else -1
            over = (court.NET - OVER * way - place[1]) * way
            target = np.array([place[0], place[1], hit.height])
            scale = np.array([0, way / CLEARS if over > 0 else 0, 1 / hit.spread])
            if over > 0:
                target[1] = court.NET - OVER * way
            add((place - target) * scale, [(c, s * scale) for c, s in entries])
            scale = np.array([0, 0, 1 / CLEARS if place[2] < LIFTS else 0])
            add((place - LIFTS) * scale, [(c, s * scale) for c, s in entries])
            if hit.feet is not None:
                scale = np.array([1 / hit.reach, 1 / hit.reach, 0])
                add((place - hit.guess) * scale, [(c, s * scale) for c, s in entries])
        values = np.concatenate(errors)
        if not with_slopes:
            return values, None
        columns = np.concatenate([np.asarray(c).ravel() for c in columns])
        # The moment after the last arc is the last unknown.
        columns = np.where(columns >= OWN * count, size - 1, columns)
        matrix = sparse.csr_matrix(
            (
                np.concatenate([np.asarray(s).ravel() for s in slopes]),
                (np.concatenate(rows), columns),
            ),
            shape=(at, size),
        )
        return values, matrix

    def _weigh(self, values) -> tuple[float, np.ndarray]:
        """Cost of a guess, and how much each error counts. A lost mark must not pull the ball."""
        weights = np.ones(len(values))
        a, b = self._pixels
        squared = (values[a:b].reshape(-1, 2) ** 2).sum(1)
        limit = (OUTLIER / PIXEL_NOISE) ** 2
        weights[a:b] = np.repeat(1 / (1 + squared / limit), 2)
        cost = limit * np.log1p(squared / limit).sum() + (values[b:] ** 2).sum()
        cost += UNUSED * self._unused
        return float(cost), weights

    # --- making the guess better ---------------------------------------------------------------

    def settle(self, chain: Chain, rounds: int = 40) -> Chain:
        damping = 1e-2
        values, slopes = self._system(chain)
        cost, weights = self._weigh(values)
        for _ in range(rounds):
            weighted = slopes.multiply(weights[:, None]).tocsr()
            square = (slopes.T @ weighted).toarray()
            down = weighted.T @ values
            better = None
            for _ in range(8):
                lifted = square + np.diag(damping * np.diag(square) + 1e-9)
                try:
                    move = -linalg.solve(lifted, down, assume_a="pos", check_finite=False)
                except linalg.LinAlgError:
                    damping *= 10
                    continue
                trial = _moved(chain, move)
                if trial is not None:
                    new_cost, _ = self._weigh(self._system(trial, with_slopes=False)[0])
                    if new_cost < cost:
                        better = trial
                        break
                damping *= 10
            if better is None:
                break
            gain = cost - new_cost
            chain, damping = better, max(damping / 10, 1e-7)
            values, slopes = self._system(chain)
            cost, weights = self._weigh(values)
            if gain < SETTLED * (1 + cost):
                break
        return chain

    def cost(self, chain: Chain) -> float:
        bounces = sum(e != "hit" for e in chain.ends)
        cost, _ = self._weigh(self._system(chain, with_slopes=False)[0])
        return cost + arcs.BOUNCE_PRICE * bounces

    def try_out(self, chain: Chain, shot: int, flights: list[tuple[Flight, float]]) -> Chain:
        """Other ways to read one shot, judged together with the shots around it."""
        if not flights:
            return chain
        first, last = max(shot - 1, 0), min(shot + 2, len(self.hits) - 1)
        around = self._window(chain, first, last)
        rows = np.flatnonzero((chain.shot >= first) & (chain.shot < last))
        now = _cut(chain, rows)
        best = around.settle(now, rounds=12)
        cost, found = around.cost(best), None
        for flight, wait in flights:
            trial = _swap(now, shot, flight, wait)
            if (np.diff(trial.times) < SHORTEST).any():
                continue
            trial = around.settle(trial, rounds=12)
            if around.cost(trial) < cost - 1:
                cost, found = around.cost(trial), trial
        return chain if found is None else _put_back(chain, rows, found)

    def _window(self, chain: Chain, first: int, last: int) -> "_Problem":
        """Part of the point, held by its ends where they are now."""
        moments = _Layout.of(chain, self).moments
        hits = self.hits[first : last + 1]
        for end, k, inside in ((0, first, first > 0), (-1, last, last < len(self.hits) - 1)):
            if inside:
                place = _at(chain, chain.times[[moments[k]]])[0]
                held = {"feet": place[:2], "height": float(place[2]), "spread": 0.2, "reach": 0.2}
                hits[end] = replace(hits[end], **held)
        seen = (self.times >= chain.times[moments[first]] - 0.2) & (
            self.times <= chain.times[moments[last]] + 0.2
        )
        return _Problem(self.camera, self.times[seen], self.pixels[seen], hits, self.spin)

    def describe(self, chain: Chain) -> Solution:
        layout = _Layout.of(chain, self)
        off = np.linalg.norm(self.camera.project(_at(chain, self.times)) - self.pixels, axis=1)
        shot = chain.shot[layout.arc]
        when = chain.times[layout.moments]
        return Solution(
            chain,
            self.cost(chain),
            when,
            _at(chain, when),
            np.array([np.median(off[shot == k]) for k in range(len(self.hits) - 1)]),
        )


@dataclass(frozen=True)
class _Layout:
    """Which error belongs to which arc, for one guess."""

    arc: np.ndarray  # the arc each mark falls in
    used: np.ndarray  # marks between the first hit and the last
    bounces: np.ndarray  # arcs that end on a surface
    axis: np.ndarray
    value: np.ndarray
    keeps: np.ndarray
    margin: np.ndarray
    first: np.ndarray  # first arc of each shot that has to go over the net
    way: np.ndarray  # and which way: 1 towards the camera
    moments: np.ndarray  # position of each hit among the times

    @classmethod
    def of(cls, chain: Chain, problem: _Problem) -> "_Layout":
        count = len(chain.ends)
        arc = np.searchsorted(chain.times, problem.times, side="right") - 1
        bounces = np.array([k for k, e in enumerate(chain.ends) if e != "hit"], int)
        surfaces = [SURFACES[chain.ends[k]] for k in bounces]
        pairs = [[arcs.bounce(j, s[1]) for j in range(3)] for s in surfaces]
        table = np.array(pairs, float).reshape(-1, 3, 2)
        starts = np.flatnonzero(np.r_[True, np.diff(chain.shot) > 0])
        sides = np.array([h.side for h in problem.hits])
        cross = sides[1:] != sides[:-1]
        return cls(
            arc=np.clip(arc, 0, count - 1),
            used=((problem.times >= chain.times[0]) & (problem.times <= chain.times[-1])) * 1.0,
            bounces=bounces,
            axis=np.array([s[1] for s in surfaces], int),
            value=np.array([s[2] for s in surfaces], float),
            keeps=table[..., 0],
            margin=table[..., 1],
            first=starts[cross],
            way=np.where(sides[1:] > sides[:-1], 1.0, -1.0)[cross],
            moments=np.r_[starts, count],
        )


def _moved(chain: Chain, move: np.ndarray) -> Chain | None:
    rows = move[:-1].reshape(-1, OWN)
    times = chain.times + np.r_[rows[:, 9], move[-1]]
    if (np.diff(times) < SHORTEST).any():
        return None
    return replace(
        chain,
        place=chain.place + rows[:, :3],
        speed=chain.speed + rows[:, 3:6],
        push=chain.push + rows[:, 6:9],
        times=times,
    )
