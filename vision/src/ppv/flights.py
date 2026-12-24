"""How well the ball is placed in space: on simulated points, where the truth is known, and on the
real ones, where some things can be hidden from the solver and looked at afterwards.
"""

from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, replace
from itertools import pairwise

import numpy as np

from . import arcs, bodies, broadcast, chain, clock, court, physics
from .camera import Camera
from .hits import Contact
from .labels import Match

WORKERS = 6
HIDDEN = 4  # frames covered in the middle of each shot, 160 ms
AROUND = 3  # frames covered on each side of a bounce, 280 ms in all
KINK = 8.0  # pixels per frame that the marked ball has to turn upwards at a clear bounce
QUIET = 5.0  # seconds without a hit that end a point
SAME_SERVE = 1.0  # seconds
SHOTS = 5  # in each simulated point
FIRST_SEED = 9000
DRAWS = 1000
AHEAD = 0.4  # metres: people hit the ball a little in front of them, on the way to the net
# Usual height of the ball at each stroke, and how much it varies, in metres.
HEIGHTS = {
    "Serve": (0.9, 0.3),
    "Smash": (2.2, 0.4),
    "Forehand": (1.0, 0.4),
    "Backhand": (1.0, 0.4),
}
# How badly each mark of the court is placed, in pixels, to know what another camera would give.
CAMERA_SHAKE = 3.0


def split(match: Match, found: list[tuple]) -> list[list[tuple]]:
    """What was found, as (contact, stroke, ...), grouped by point of the match.

    A point begins with a serve, when the video jumps, or when nobody hit for a long time.
    """
    scene = np.cumsum(match.cut)
    groups: list[list[tuple]] = []
    last = None
    for item in found:
        contact, serves = item[0], item[1] == "Serve"
        waits = np.inf if last is None else (contact.frame - last[0].frame) / clock.FPS
        cut = last is None or scene[last[0].frame] != scene[contact.frame]
        if serves and not cut and last[1] == "Serve" and waits < SAME_SERVE:
            # The ball that bounces before a serve can look like a hit. The serve is the last one.
            groups[-1][-1] = item
        elif cut or serves or waits > QUIET:
            groups.append([item])
        else:
            groups[-1].append(item)
        last = item
    return [g for g in groups if len(g) > 1]


def standing(match: Match, camera: Camera) -> np.ndarray:
    """Where each player stands in each frame: (frame, slot, 2)."""
    return np.stack([bodies.stand(camera, match.pose[:, k]) for k in range(4)], 1)


def feet_near(ground: np.ndarray, contact: Contact, stroke: str | None = None) -> chain.Hit:
    """A hit, with the place where the player was standing around it."""
    around = ground[max(0, contact.frame - 2) : contact.frame + 3, contact.slot]
    known = around[~np.isnan(around).any(1)]
    height, spread = HEIGHTS.get(stroke, (arcs.HIT_HEIGHT, arcs.REACH[2]))
    side = int(contact.slot > 1)
    ahead = np.array([0, -AHEAD if side else AHEAD])
    return chain.Hit(
        time=contact.frame / clock.FPS,
        side=side,
        feet=np.median(known, 0) + ahead if len(known) else None,
        height=height,
        spread=spread,
        late=stroke == "Serve",
    )


def blind(hits: list[chain.Hit]) -> list[chain.Hit]:
    """The same hits without saying where the players were, nor how high each stroke is hit."""
    plain = {"feet": None, "height": arcs.HIT_HEIGHT, "spread": arcs.REACH[2]}
    return [replace(h, **plain) for h in hits]


def one_by_one(camera, times, pixels, hits) -> list[arcs.Flight | None]:
    """The shots without the chain: what this project did at first."""
    flights = []
    for a, b in pairwise(hits):
        inside = (times >= a.time) & (times <= b.time)
        marks = (times[inside] - a.time, pixels[inside])
        flights.append(arcs.solve(camera, *marks, b.time - a.time, a.guess, b.guess))
    return flights


def net_height(at, start: float, end: float) -> float | None:
    """How high the ball goes over the net, if it goes."""
    path = at(np.linspace(start, end, 200))
    beyond = path[:, 1] > court.NET
    turn = np.flatnonzero(beyond[1:] != beyond[:-1])
    return float(path[turn[0], 2]) if len(turn) else None


# --- real points -------------------------------------------------------------------------------


def real(job) -> dict:
    """One real point, solved in several ways."""
    camera, times, pixels, hits = job
    out = {"shots": len(hits) - 1}
    flights = one_by_one(camera, times, pixels, hits)
    ends = [(a.path[-1], b.path[0]) for a, b in pairwise(flights) if a and b]
    out["gaps"] = [float(np.linalg.norm(a - b)) for a, b in ends]
    out["alone_px"] = [f.error for f in flights if f]
    out["alone_net"] = [
        net_height(f.at, 0, f.times[-1])
        for f, a, b in zip(flights, hits, hits[1:], strict=False)
        if f and a.side != b.side
    ]
    whole = chain.solve(camera, times, pixels, hits)
    if whole is None:
        return out
    out["chain_px"] = whole.error.tolist()
    out["chain_net"] = [
        net_height(whole.at, *whole.hits[k : k + 2])
        for k, (a, b) in enumerate(pairwise(hits))
        if a.side != b.side
    ]
    out["moved"] = [abs(float(t) - h.time) for t, h in zip(whole.hits, hits, strict=True)]
    out["landed"] = bounces_in_metres(camera, times, pixels, hits, whole)

    # Nobody tells the solver where the players are. Then we look at who was there.
    unseen = blind(hits)
    lonely = one_by_one(camera, times, pixels, unseen)
    alone = chain.solve(camera, times, pixels, unseen)
    out["players"] = []
    for k, hit in enumerate(hits):
        if hit.feet is None or alone is None:
            continue
        sides = [
            f.path[i]
            for f, i in (
                (lonely[k - 1] if k else None, -1),
                (lonely[k] if k < len(lonely) else None, 0),
            )
            if f
        ]
        frame = int(np.argmin(np.where(np.isnan(pixels).any(1), 9, abs(times - hit.time))))
        plain = camera.on_plane(pixels[frame], axis=2, value=hit.height)[0]
        out["players"].append(
            [
                float(np.linalg.norm(p[:2] - hit.feet))
                for p in (alone.contacts[k], np.mean(sides, 0) if sides else plain, plain)
            ]
        )

    # Some frames of every shot are covered, and guessed.
    covered, partial = [], pixels.copy()
    for a, b in pairwise(hits):
        inside = np.flatnonzero((times >= a.time) & (times <= b.time))
        middle = inside[len(inside) // 2] - HIDDEN // 2
        window = np.arange(middle - 3, middle + HIDDEN + 3)
        if len(inside) >= 14 and not np.isnan(pixels[window]).any():
            covered.append(np.arange(middle, middle + HIDDEN))
            partial[covered[-1]] = np.nan
    guess = chain.solve(camera, times, partial, hits) if covered else None
    out["covered"] = []
    for frames in covered if guess else []:
        truth = pixels[frames]
        around = np.r_[frames[0] - 3 : frames[0], frames[-1] + 1 : frames[-1] + 4]
        cubic = np.stack(
            [
                np.polyval(
                    np.polyfit(times[around] - times[frames[0]], pixels[around, k], 3),
                    times[frames] - times[frames[0]],
                )
                for k in range(2)
            ],
            1,
        )
        ends = around[[2, 3]]
        line = np.stack(
            [np.interp(times[frames], times[ends], pixels[ends, k]) for k in range(2)], 1
        )
        out["covered"].append(
            [
                float(np.median(np.linalg.norm(p - truth, axis=1)))
                for p in (camera.project(guess.at(times[frames])), cubic, line)
            ]
        )
    return out


def landing(
    camera: Camera, times: np.ndarray, pixels: np.ndarray
) -> tuple[float, np.ndarray] | None:
    """When and where on the floor the marked ball touched it, from its marks alone.

    On each side of a bounce the marks follow a line, bent by gravity in a way that is known for
    that place. Without the bend, the bounce is the corner where the two lines meet. Nothing when
    the ball does not turn upwards: gravity only turns it down.
    """
    straight, when, place = pixels, 0.0, np.zeros(3)
    for _ in range(3):
        corner = _corner(times, straight)
        if corner is None:
            return None
        when, pixel = corner
        place = camera.on_plane(pixel, axis=2, value=arcs.RADIUS)[0]
        fall = np.zeros((len(times), 3))
        fall[:, 2] = -arcs.GRAVITY * (times - when) ** 2 / 2
        straight = pixels - (camera.project(place + fall) - camera.project(place))
    return when, place


def _corner(times: np.ndarray, pixels: np.ndarray) -> tuple[float, np.ndarray] | None:
    best = None
    for cut in range(2, len(times) - 1):
        parts = (times[:cut], pixels[:cut]), (times[cut:], pixels[cut:])
        before, after = (np.polyfit(t, p, 1) for t, p in parts)
        miss = sum(
            ((np.outer(t, line[0]) + line[1] - p) ** 2).sum()
            for (t, p), line in zip(parts, (before, after), strict=True)
        )
        if best is None or miss < best[0]:
            best = miss, before, after, times[cut - 1], times[cut]
    _, before, after, first, last = best
    turn = after[0] - before[0]
    if turn[1] / clock.FPS > -KINK:
        return None
    # The moment when both lines are closest to each other.
    when = float(np.clip((before[1] - after[1]) @ turn / (turn @ turn), first, last))
    return when, (before[0] * when + before[1] + after[0] * when + after[1]) / 2


def bounces_in_metres(camera, times, pixels, hits, whole: chain.Solution) -> list[list[float]]:
    """The marks around each bounce on the floor are covered, and the point is solved without them.

    A ball that touches the floor has a known height, so there its mark gives its place in metres.
    It is the only moment of the real match when the truth is known in space. The rival follows the
    marks on each side in a straight line until that moment.
    """
    covered, cases = pixels.copy(), []
    for bounce in whole.bounces():
        middle = int(np.argmin(abs(times - bounce.time)))
        window = np.arange(middle - AROUND, middle + AROUND + 1)
        wide = np.arange(middle - 2 * AROUND, middle + 2 * AROUND + 1)
        if bounce.surface != "floor" or wide[0] < 0 or wide[-1] >= len(times):
            continue
        same_shot = np.searchsorted(whole.hits, times[wide[[0, -1]]])
        if same_shot[0] != same_shot[1] or np.isnan(pixels[wide]).any():
            continue
        touch = landing(camera, times[window], pixels[window])
        if touch is None:
            continue
        cases.append((window, *touch))
        covered[window] = np.nan
    guess = chain.solve(camera, times, covered, hits) if cases else None
    out = []
    for window, when, truth in cases if guess else []:
        around = np.r_[window[0] - AROUND : window[0], window[-1] + 1 : window[-1] + 1 + AROUND]
        sides = [np.polyfit(times[k] - when, pixels[k], 1)[-1] for k in np.split(around, 2)]
        plain = camera.on_plane(np.mean(sides, 0), axis=2, value=arcs.RADIUS)[0]
        out.append([float(np.linalg.norm(p - truth)) for p in (guess.at([when])[0], plain)])
    return out


# --- simulated points --------------------------------------------------------------------------


@dataclass(frozen=True)
class Detector:
    """How wrong the input is. The numbers are those of the women's final, not of the test."""

    lost: float = 0.02  # hits that are not found
    false: float = 0.034  # findings that are not a hit
    misnamed: float = 0.1  # strokes with a wrong name
    late: float = 0.05  # seconds of error of the moment, and one in ten far worse


def shaken(camera: Camera, rng: np.random.Generator) -> Camera:
    """The camera we would have found with other marks, as badly placed as the real ones."""
    metres, pixels = broadcast.marks()
    moved = camera.project(metres) + rng.normal(0, CAMERA_SHAKE, pixels.shape)
    return broadcast.fit(metres, moved, camera)


def holes(match: Match, groups: list[list[tuple]]) -> np.ndarray:
    """The frames of real points where the ball was not marked, one point after another."""
    parts = [
        np.isnan(match.ball[g[0][0].frame : g[-1][0].frame + 1]).any(1)
        for g in groups
        if len(g) > 5
    ]
    return np.concatenate(parts)


def detected(point: physics.Point, spots: np.ndarray, rng, how: Detector | None) -> list[chain.Hit]:
    """What the solver is told of a simulated point: when, who, which stroke and where they stood."""
    names = {"serve": "Serve", "smash": "Smash"}
    strokes = [*(names.get(k, "Forehand") for k in point.kinds)]
    strokes.append("Smash" if spots[-1][2] > physics.OVERHEAD[0] else "Forehand")
    end, out = point.hits[-1], []

    def add(moment: float, side: int, place, stroke: str):
        # People hit from half a metre to a metre away from their feet, mostly in front.
        way = np.array([0, -1.0 if side else 1.0])
        turn = rng.normal(0, 0.9)
        towards = np.array([np.sin(turn), np.cos(turn) * way[1]])
        feet = place[:2] - towards * rng.uniform(0.25, 1.0) + rng.normal(0, 0.15, 2)
        height, spread = HEIGHTS.get(stroke, (arcs.HIT_HEIGHT, arcs.REACH[2]))
        frame = round(float(np.clip(moment, 0, end)) * clock.FPS)
        time = min(frame, int(end * clock.FPS)) / clock.FPS
        out.append(
            chain.Hit(time, side, feet + AHEAD * way, height, spread, late=stroke == "Serve")
        )

    for k, (moment, place, stroke) in enumerate(zip(point.hits, spots, strokes, strict=True)):
        side = int(place[1] > court.NET)
        inner = 0 < k < len(spots) - 1
        if how and inner and rng.random() < how.lost:
            continue
        off = rng.uniform(-0.04, 0.04)
        if how:
            off = rng.normal(0, how.late) if rng.random() < 0.9 else rng.uniform(-0.2, 0.2)
            if stroke != "Serve" and rng.random() < how.misnamed:
                stroke = rng.choice(["Smash", "Forehand", "Other"])
        add(moment + off, side, place, stroke)
        if how and inner and rng.random() < how.false:
            # Someone of the other side who only moved the racket.
            wrong = moment + rng.uniform(0.35, 0.65) * (point.hits[k + 1] - moment)
            there = np.array([rng.uniform(1, 9), rng.uniform(2, 8) + (0 if side else 10)])
            add(wrong, 1 - side, there, "Forehand")
    out.sort(key=lambda h: h.time)
    apart = np.r_[True, np.diff([h.time for h in out]) > 4 / clock.FPS]
    return [h for h, good in zip(out, apart, strict=True) if good]


def simulated(job) -> dict:
    """One simulated point, where the truth is known in three dimensions."""
    camera, seed, gone = job
    rng = np.random.default_rng(seed)
    point = physics.random_point(rng, SHOTS)

    def true_at(times):
        return np.stack([np.interp(times, point.times, point.path[:, k]) for k in range(3)], 1)

    times = np.arange(0, point.hits[-1], 1 / clock.FPS)
    truth, spots = true_at(times), true_at(point.hits)
    seen = camera.project(truth) + rng.normal(0, 2.5, (len(times), 2))
    ours = shaken(camera, rng)
    # The holes of a stretch of the real match, with their real length.
    first = rng.integers(len(gone) - len(times))
    pixels = np.where(gone[first : first + len(times), None], np.nan, seen)
    perfect, found = detected(point, spots, rng, None), detected(point, spots, rng, Detector())

    # How well the marks alone say where a bounce was: the truth used in the real match.
    read = []
    on_floor = np.flatnonzero(
        (point.path[1:-1, 2] < point.path[:-2, 2]) & (point.path[1:-1, 2] <= point.path[2:, 2])
    )
    for k in on_floor[point.path[on_floor + 1, 2] < 2 * physics.BALL_RADIUS] + 1:
        middle = int(np.argmin(abs(times - point.times[k])))
        window = np.arange(middle - AROUND, middle + AROUND + 1)
        apart = abs(point.hits - point.times[k]).min() > (AROUND + 1) / clock.FPS
        touch = landing(ours, times[window], seen[window]) if apart else None
        if touch:
            read.append(float(np.linalg.norm(touch[1] - point.path[k])))

    def alone(known):
        off = np.full(len(times), np.nan)
        flights = one_by_one(ours, times, pixels, known)
        for (a, b), flight in zip(pairwise(known), flights, strict=True):
            inside = (times >= a.time) & (times <= b.time)
            if flight:
                there = flight.at(times[inside] - a.time)
                off[inside] = np.linalg.norm(there - truth[inside], axis=1)
        return {"path": off}

    def together(known, marks):
        whole = chain.solve(ours, times, marks, known)
        off, touch = np.full(len(times), np.nan), []
        if whole is None:
            return {"path": off, "hit": touch, "solved": False}
        inside = (times >= whole.hits[0]) & (times <= whole.hits[-1])
        off[inside] = np.linalg.norm(whole.at(times[inside]) - truth[inside], axis=1)
        for moment, spot in zip(point.hits, spots, strict=True):
            k = int(np.argmin(abs(whole.hits - moment)))
            if abs(whole.hits[k] - moment) < 0.25:
                touch.append(float(np.linalg.norm(whole.contacts[k] - spot)))
        same = None
        if len(known) == len(point.hits):
            same = sum(whole.chain.pattern(k) == tuple(b) for k, b in enumerate(point.bounces))
        return {"path": off, "hit": touch, "same": same, "solved": True}

    return {
        "easy": together(perfect, seen),
        "holes": together(perfect, pixels),
        "chain": together(found, pixels),
        "chain_blind": together(blind(found), pixels),
        "alone": alone(found),
        "alone_blind": alone(blind(found)),
        "read": read,
        "kinds": point.kinds,
        "wrong": len(found) != len(point.hits),
    }


# --- summary -----------------------------------------------------------------------------------


def _typical(values) -> dict:
    values = np.asarray(values, float)
    values = values[~np.isnan(values)]
    return {"median": float(np.median(values)), "p90": float(np.quantile(values, 0.9))}


def _with_interval(points: list) -> dict:
    """The same, with the 95% interval of the median, drawing whole points again and again."""
    points = [np.asarray(p, float) for p in points]
    points = [p[~np.isnan(p)] for p in points]
    points = [p for p in points if len(p)]
    rng = np.random.default_rng(FIRST_SEED)
    medians = [
        np.median(np.concatenate([points[k] for k in rng.integers(len(points), size=len(points))]))
        for _ in range(DRAWS)
    ]
    interval = [float(q) for q in np.quantile(medians, [0.025, 0.975])]
    return _typical(np.concatenate(points)) | {"interval": interval}


def measure_simulated(camera: Camera, gone: np.ndarray, simulations: int, pool) -> dict:
    fake = list(pool.map(simulated, [(camera, FIRST_SEED + k, gone) for k in range(simulations)]))
    same = [f["holes"]["same"] for f in fake if f["holes"].get("same") is not None]
    kinds = [k for f in fake for k in f["kinds"]]
    wrong = [f for f in fake if f["wrong"]]
    return {
        "points": len(fake),
        "shots": len(fake) * SHOTS,
        "kinds": {k: kinds.count(k) for k in ("serve", *physics.KINDS)},
        "same_bounces": float(np.sum(same) / (len(same) * SHOTS)),
        "points_with_a_wrong_hit": len(wrong),
        "solved": sum(f["chain"]["solved"] for f in fake),
        "bounce_read_from_marks_m": _typical([d for f in fake for d in f["read"]]),
        "error_m": {
            name: _with_interval([f[name]["path"] for f in fake])
            for name in ("alone_blind", "alone", "chain_blind", "chain", "holes", "easy")
        }
        | {
            "right_hits": _with_interval([f["chain"]["path"] for f in fake if not f["wrong"]]),
            "wrong_hits": _with_interval([f["chain"]["path"] for f in wrong]),
        },
        "error_at_hits_m": {
            name: _with_interval([f[name]["hit"] for f in fake])
            for name in ("chain_blind", "chain", "holes", "easy")
        },
    }


def measure(match: Match, found: list[tuple], teacher: tuple, simulations: int) -> dict:
    """Everything about the ball in space, for one match and its own camera.

    `teacher` is the match to copy the holes of the ball from, and what was found in it.
    """
    camera = broadcast.match_camera(match.flat)
    times, ground = np.arange(len(match.ball)) / clock.FPS, standing(match, camera)
    jobs = []
    for group in split(match, found):
        hits = [feet_near(ground, item[0], item[1]) for item in group]
        first, last = group[0][0].frame, group[-1][0].frame + 1
        jobs.append((camera, times[first:last], match.ball[first:last], hits))
    jobs.sort(key=lambda job: -len(job[3]))
    gone = holes(teacher[0], split(*teacher))
    with ProcessPoolExecutor(WORKERS) as pool:
        true = list(pool.map(real, jobs))
        fake = measure_simulated(camera, gone, simulations, pool)

    def every(name: str) -> list:
        return [value for point in true for value in point.get(name, [])]

    def low(name: str) -> float:
        heights = [h for h in every(name) if h is not None]
        return float(np.mean(np.array(heights) < court.NET_CENTRE))

    who, covered = np.array(every("players")), np.array(every("covered"))
    landed = [np.array(p["landed"]) for p in true if p.get("landed")]
    off = broadcast.left_out_error(match.flat)
    return {
        "match": match.name,
        "camera": {
            "height_m": float(camera.position[2]),
            "behind_glass_m": float(camera.position[1] - court.LENGTH),
            "from_centre_m": float(
                np.linalg.norm(camera.position - [court.WIDTH / 2, court.NET, 0])
            ),
            "left_out_px": float(np.mean(off)),
            "marks": len(off),
        },
        "real": {
            "points": len(true),
            "begin_with_a_serve": sum(job[3][0].late for job in jobs),
            "solved": sum("chain_px" in point for point in true),
            "shots": sum(point["shots"] for point in true),
            "one_by_one": {
                "gap_m": _typical(every("gaps")),
                "error_px": _typical(every("alone_px")),
                "under_net": low("alone_net"),
            },
            "whole": {
                "error_px": _typical(every("chain_px")),
                "under_net": low("chain_net"),
                "moved_s": _typical(every("moved")),
            },
            "landing_m": {
                "bounces": sum(len(p) for p in landed),
                "whole": _with_interval([p[:, 0] for p in landed]),
                "lines": _with_interval([p[:, 1] for p in landed]),
            },
            "distance_to_player_m": {
                "hits": len(who),
                "whole": _typical(who[:, 0]),
                "one_by_one": _typical(who[:, 1]),
                "fixed_height": _typical(who[:, 2]),
            },
            "covered_px": {
                "shots": len(covered),
                "whole": _typical(covered[:, 0]),
                "cubic": _typical(covered[:, 1]),
                "line": _typical(covered[:, 2]),
                "better_than_cubic": float(np.mean(covered[:, 0] < covered[:, 1])),
            },
        },
        "simulated": fake,
    }
