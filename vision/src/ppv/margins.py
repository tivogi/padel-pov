"""What is around a point: the server's bounce before it, and the ball that goes on after it.

None of this is measured or evaluated. Before the serve the ball is placed from its marks, at the
depth where the serve was hit. After the last flight that was solved it goes on by physics, helped
by the marks while a ball that nobody touches can explain them: it bounces, rolls and stops.
"""

from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import least_squares

from . import arcs, chain, clock, court
from .arcs import DRAG, GRAVITY, RADIUS
from .camera import Camera
from .flights import landing

LEAD = 3.0  # seconds before the serve, at most: the clips of the data set begin later than that
TAIL = 2.5  # seconds after the point is decided
AROUND = 4  # frames on each side of the bounce of the server, to find it
IN_THE_AIR = 0.12  # metres that a free ball strays from its fall; one in a hand strays more
LONGEST_HOLE = 5  # frames without marks that are crossed before the serve
STEP = 1 / 500
KEEPS = arcs.KEEPS_ACROSS, arcs.KEEPS_ALONG
NET_KEEPS = 0.2, 0.12, 0.3  # share of the speed that the net gives back. Assumed: the ball drops
SOFT = 0.45  # m/s: a slower bounce is already rolling
ROLLS = 1.3  # m/s2 that a rolling ball loses on turf with sand. Assumed too
STILL = 0.05  # m/s
STRAYS = 0.8, 0.06  # how much the marks correct the speed (m/s) and the bounce (share), usually
NET_STRAYS = 2.5  # m/s: how a net gives the ball back is hardly known, so there the marks say more
MOST = 2.0  # times that, and never more: a larger change is not a correction, it is another flight
FAR_OFF = 15.0  # pixels: a free ball that is further than this from its marks is not free
BLOCK = 4  # marks that are added each time


@dataclass
class Path:
    """Places of the ball at some moments, and what it touched."""

    times: np.ndarray = field(default_factory=lambda: np.empty(0))
    places: np.ndarray = field(default_factory=lambda: np.empty((0, 3)))
    bounces: list[tuple[float, str]] = field(default_factory=list)
    left: float | None = None  # when it went over the glass and out of the court
    touched: float | None = None  # the first mark that no free ball explains
    error: float | None = None  # pixels to the marks that it explains

    def at(self, times) -> np.ndarray:
        times = np.asarray(times, float)
        if not len(self.times):
            return np.full((len(times), 3), np.nan)
        ends = {"left": np.nan, "right": np.nan}
        return np.stack([np.interp(times, self.times, c, **ends) for c in self.places.T], 1)


# --- before the serve --------------------------------------------------------------------------


def before(
    camera: Camera, times: np.ndarray, pixels: np.ndarray, serve: float, contact: np.ndarray
) -> Path:
    """The ball from its first mark to the serve, that is hit at `contact`, in court coordinates.

    The rules make the server bounce the ball. When the marks show that bounce, its height is known
    and so is its place, and from there to the racket the ball flies as gravity says. When they do
    not, no bounce is told and the ball is kept at the depth of the serve.
    """
    known = np.flatnonzero(~np.isnan(pixels).any(1) & (times < serve - 0.5 / clock.FPS))
    if len(known) < 4:
        return Path()
    when, seen = times[known], pixels[known]
    bounce = _server_bounce(camera, when, seen, serve, contact)
    begins, corner = bounce or (serve, contact)
    early = when < begins - 1e-6
    when, places = when[early], camera.on_plane(seen[early], axis=1, value=corner[1])
    free = _falls(when, places, begins, corner)
    speed = _speed(when[free], places[free], begins, corner)
    if free.any():
        when = np.r_[when[~free], np.arange(when[free][0], begins, STEP * 5)]
        fall = _thrown(corner, speed, when[(~free).sum() :] - begins)
        places = np.concatenate([places[~free], fall])
    when, places = np.r_[when, begins], np.concatenate([places, corner[None]])
    if bounce:
        rise = np.arange(STEP * 5, serve - begins, STEP * 5)
        push = (contact - corner) / (serve - begins) + [0, 0, GRAVITY * (serve - begins) / 2]
        when = np.r_[when, begins + rise, serve]
        places = np.concatenate([places, _thrown(corner, push, rise), contact[None]])
    # Nothing is said of a hole that is too long to cross.
    holes = np.flatnonzero(np.diff(when) > (LONGEST_HOLE + 0.5) / clock.FPS)
    when = np.insert(when, holes + 1, (when[holes] + when[holes + 1]) / 2)
    places = np.insert(places, holes + 1, np.nan, axis=0)
    return Path(when, places, [(float(begins), "floor")] if bounce else [])


def _server_bounce(camera, times, pixels, serve, contact):
    """The last time that the marked ball turned upwards on the floor, close to the server."""
    for middle in range(len(times) - 3, 1, -1):
        window = slice(max(0, middle - AROUND), middle + AROUND + 1)
        t = times[window]
        if len(t) < 6 or np.ptp(t) > (2 * AROUND + 2) / clock.FPS:
            continue
        found = landing(camera, t, pixels[window])
        if found is None or abs(found[0] - times[middle]) > 1 / clock.FPS:
            continue
        when, place = found
        if np.linalg.norm(place[:2] - contact[:2]) < 1.5 and when < serve - 0.15:
            return when, np.r_[place[:2], RADIUS]
    return None


def _thrown(corner, speed, past) -> np.ndarray:
    """Where a ball is that passes by `corner` with `speed`, `past` seconds later or earlier."""
    places = corner + speed * past[:, None]
    places[:, 2] -= GRAVITY * past**2 / 2
    return places


def _speed(times, places, begins, corner) -> np.ndarray:
    """The speed at `corner` of a ball that came to it falling freely through `places`."""
    if not len(times):
        return np.zeros(3)
    past = times - begins
    lifted = places - corner
    lifted[:, 2] += GRAVITY * past**2 / 2
    return (past @ lifted) / (past @ past)


def _falls(times, places, begins, corner) -> np.ndarray:
    """The marks, back from `corner`, that agree with one free fall."""
    good = np.zeros(len(times), bool)
    for first in range(len(times) - 1, -1, -1):
        rows = slice(first, None)
        way = _thrown(
            corner, _speed(times[rows], places[rows], begins, corner), times[rows] - begins
        )
        if np.linalg.norm(way - places[rows], axis=1).max() > IN_THE_AIR:
            break
        good[rows] = True
    return good


# --- after the last flight ---------------------------------------------------------------------


def roll(place, speed, seconds: float, keeps=KEEPS) -> Path:
    """A ball that nobody plays: it flies, bounces, touches glass or net, rolls and stops."""
    (x, y, z), (vx, vy, vz) = map(float, place), map(float, speed)
    across, along = map(float, keeps)
    count = int(np.ceil(seconds / STEP)) + 1
    path, bounces, rolling, left = [], [], False, None
    low, wide, long = RADIUS, court.WIDTH - RADIUS, court.LENGTH - RADIUS
    for k in range(count):
        path.append((x, y, z))
        if rolling:
            size = (vx * vx + vy * vy) ** 0.5
            slower = max(0.0, 1 - ROLLS * STEP / size) if size > STILL else 0.0
            vx, vy = vx * slower, vy * slower
        else:
            brake = 1 - STEP * DRAG * (vx * vx + vy * vy + vz * vz) ** 0.5
            vx, vy, vz = vx * brake, vy * brake, vz * brake - STEP * GRAVITY
        old = y
        x, y, z = x + STEP * vx, y + STEP * vy, z + STEP * vz
        now, name = (k + 1) * STEP, ""
        if z < low and vz < 0:
            z = low
            if -vz * across < SOFT:
                rolling, vx, vy, vz = True, vx * along, vy * along, 0.0
            else:
                name, vx, vy, vz = "floor", vx * along, vy * along, -vz * across
        if left is None and not (low <= x <= wide and low <= y <= long):
            if z > court.FENCE:
                left = now
            elif not low <= x <= wide:
                name, x = ("left", low) if x < low else ("right", wide)
                vx, vy, vz = -vx * across, vy * along, vz * along
            else:
                name, y = ("far", low) if y < low else ("near", long)
                vx, vy, vz = vx * along, -vy * across, vz * along
        if (old - court.NET) * (y - court.NET) < 0 and z < court.NET_CENTRE and left is None:
            y, (vx, vy, vz) = old, _by_the_net((vx, vy, vz))
        if name:
            bounces.append((now, name))
    return Path(np.arange(count) * STEP, np.array(path), bounces, left)


def _by_the_net(speed) -> tuple[float, float, float]:
    return speed[0] * NET_KEEPS[0], -speed[1] * NET_KEEPS[1], speed[2] * NET_KEEPS[2]


def after(
    camera: Camera,
    ball: chain.Solution,
    times: np.ndarray,
    pixels: np.ndarray,
    seconds: float,
    netted: bool,
) -> Path:
    """The ball from the end of the last solved flight on.

    The marks may correct a little the speed and the bounce. Marks that no free ball explains are
    of a ball that somebody touched, and from there on they are not used.
    """
    start = ball.hits[-1]
    place = ball.at([start])[0]
    speed = (ball.at([start - 1e-3])[0] - ball.at([start - 5e-3])[0]) / 4e-3
    if netted:
        speed = np.array(_by_the_net(speed))
    marks = ~np.isnan(pixels).any(1) & (times > start) & (times < start + seconds)
    when, seen = times[marks] - start, pixels[marks]
    sigmas = np.r_[np.full(3, NET_STRAYS if netted else STRAYS[0]), np.full(2, STRAYS[1])]

    def fly(u, longest):
        x = u * sigmas
        return roll(place, speed + x[:3], longest, (KEEPS[0] + x[3], KEEPS[1] + x[4]))

    def off(u, count):
        there = fly(u, when[count - 1] + STEP).at(when[:count])
        return camera.project(there) - seen[:count]

    u, error, touched = np.zeros(5), None, None
    for count in [*range(BLOCK, len(when), BLOCK), len(when)] if len(when) >= BLOCK else []:

        def cost(v, count=count):
            return np.r_[(off(v, count) / arcs.PIXEL_NOISE).ravel(), v]

        soft = FAR_OFF / arcs.PIXEL_NOISE
        found = least_squares(
            cost,
            np.clip(u, -0.99 * MOST, 0.99 * MOST),
            bounds=(-MOST, MOST),
            loss="soft_l1",
            f_scale=soft,
            diff_step=0.02,
            max_nfev=12,
        )
        miss = np.linalg.norm(off(found.x, count), axis=1)
        if np.median(miss[-BLOCK:]) > FAR_OFF:
            fresh = miss[-BLOCK:] > FAR_OFF
            touched = float(start + when[count - BLOCK + int(np.argmax(fresh))])
            break
        u, error = found.x, float(np.median(miss))
    path = fly(u, seconds)
    path.times = path.times + start
    path.bounces = [(start + t, name) for t, name in path.bounces]
    path.left = None if path.left is None else start + path.left
    path.touched, path.error = touched, error
    return path


def decided(how: str, last_hit: float, end: float, bounces: list, left: float | None) -> float:
    """When the point is over: the net has the ball, or it touches a wall before the floor, or it
    bounces for the second time or leaves the court after a good bounce."""
    if how == "net":
        return end
    mine = [(t, name) for t, name in bounces if t > last_hit]
    if how == "out":
        return mine[0][0]
    floors = [t for t, name in mine if name == "floor"]
    return min([*floors[1:2], *([left] if left is not None else [])], default=float("nan"))
