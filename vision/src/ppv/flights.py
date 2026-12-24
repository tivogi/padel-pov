"""How well the ball is placed in space: on simulated points, where the truth is known, and on the
real ones, where some things can be hidden from the solver and looked at afterwards.
"""

from concurrent.futures import ProcessPoolExecutor
from dataclasses import replace
from itertools import pairwise

import numpy as np

from . import arcs, broadcast, chain, clock, court, physics
from .camera import Camera
from .hits import Contact
from .labels import Match

WORKERS = 6
HIDDEN = 4  # frames covered in the middle of each shot, 160 ms
SHOTS = 5  # in each simulated point
FIRST_SEED = 5000
AHEAD = 0.4  # metres: people hit the ball a little in front of them, on the way to the net
# Usual height of the ball at each stroke, and how much it varies, in metres.
HEIGHTS = {
    "Serve": (0.9, 0.3),
    "Smash": (2.2, 0.4),
    "Forehand": (1.0, 0.4),
    "Backhand": (1.0, 0.4),
}
# Real cameras: pixels of a badly marked point, as measured leaving marks out.
CAMERA_SHAKE = 3.0


def feet_near(match: Match, contact: Contact, stroke: str | None = None) -> chain.Hit:
    """A hit, with the place where the player was standing around it."""
    around = match.feet[max(0, contact.frame - 2) : contact.frame + 3, contact.slot]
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
    """The same hits without saying where the players were."""
    return [replace(h, feet=None) for h in hits]


def points(match: Match, found: list[Contact], strokes=None) -> list[list[chain.Hit]]:
    """The hits of each point of the match, cut where nobody touched the ball for three seconds."""
    scene = np.cumsum(match.cut)
    strokes = strokes or [None] * len(found)
    groups, last = [], None
    for contact, stroke in zip(found, strokes, strict=True):
        new = last is None or scene[last.frame] != scene[contact.frame]
        if new or contact.frame - last.frame > 3 * clock.FPS:
            groups.append([])
        groups[-1].append(feet_near(match, contact, stroke))
        last = contact
    return [g for g in groups if len(g) > 1]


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


# --- simulated points --------------------------------------------------------------------------


def shaken(camera: Camera, rng: np.random.Generator) -> Camera:
    """The camera we would have found with marks as badly placed as the real ones."""
    metres, pixels = broadcast.marks()
    moved = camera.project(metres) + rng.normal(0, CAMERA_SHAKE, pixels.shape)
    return broadcast.fit(metres, moved, camera)


def simulated(job) -> dict:
    """One simulated point, where the truth is known in three dimensions."""
    camera, seed = job
    rng = np.random.default_rng(seed)
    clock_, path, when, bounces = physics.random_point(rng, SHOTS)

    def true_at(times):
        return np.stack([np.interp(times, clock_, path[:, k]) for k in range(3)], 1)

    times = np.arange(0, when[-1], 1 / clock.FPS)
    truth = true_at(times)
    pixels = camera.project(truth) + rng.normal(0, 2.5, (len(times), 2))
    pixels[rng.random(len(times)) < 0.1] = np.nan
    # The detector is a couple of frames off, and a racket is not where the feet are.
    found = np.round((when + rng.uniform(-0.06, 0.06, len(when))) * clock.FPS) / clock.FPS
    found = found.clip(0, times[-1])
    hits = [
        chain.Hit(float(t), int(p[1] > court.NET), p[:2] + rng.normal(0, 0.6, 2))
        for t, p in zip(found, true_at(when), strict=True)
    ]
    ours = shaken(camera, rng)

    def alone(known):
        off = np.full(len(times), np.nan)
        for (a, b), flight in zip(
            pairwise(known), one_by_one(ours, times, pixels, known), strict=True
        ):
            inside = (times >= a.time) & (times <= b.time)
            if flight:
                off[inside] = np.linalg.norm(
                    flight.at(times[inside] - a.time) - truth[inside], axis=1
                )
        return off

    def together(known):
        whole = chain.solve(ours, times, pixels, known)
        off = np.full(len(times), np.nan)
        if whole is None:
            return off, 0
        inside = (times >= whole.hits[0]) & (times <= whole.hits[-1])
        off[inside] = np.linalg.norm(whole.at(times[inside]) - truth[inside], axis=1)
        return off, sum(whole.chain.pattern(k) == tuple(b) for k, b in enumerate(bounces))

    with_players, same = together(hits)
    without, _ = together(blind(hits))
    return {
        "alone_blind": alone(blind(hits)),
        "alone": alone(hits),
        "chain_blind": without,
        "chain": with_players,
        "same": same / SHOTS,
    }


# --- summary -----------------------------------------------------------------------------------


def _typical(values) -> dict:
    values = np.asarray(values, float)
    values = values[~np.isnan(values)]
    return {"median": float(np.median(values)), "p90": float(np.quantile(values, 0.9))}


def measure(match: Match, found: list[Contact], strokes: list[str], simulations: int) -> dict:
    """Everything about the ball in space, for one match and its own camera."""
    camera = broadcast.match_camera(match.flat)
    times = np.arange(len(match.ball)) / clock.FPS
    jobs = []
    for hits in points(match, found, strokes):
        first, last = round(hits[0].time * clock.FPS), round(hits[-1].time * clock.FPS) + 1
        jobs.append((camera, times[first:last], match.ball[first:last], hits))
    jobs.sort(key=lambda job: -len(job[3]))
    seeds = [(camera, FIRST_SEED + k) for k in range(simulations)]
    with ProcessPoolExecutor(WORKERS) as pool:
        true = list(pool.map(real, jobs))
        fake = list(pool.map(simulated, seeds))

    def every(name: str) -> list:
        return [value for point in true for value in point.get(name, [])]

    def low(name: str) -> float:
        heights = [h for h in every(name) if h is not None]
        return float(np.mean(np.array(heights) < court.NET_CENTRE))

    who, covered = np.array(every("players")), np.array(every("covered"))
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
        "simulated": {
            "points": len(fake),
            "shots": len(fake) * SHOTS,
            "same_bounces": float(np.mean([f["same"] for f in fake])),
            "error_m": {
                name: _typical(np.concatenate([f[name] for f in fake]))
                for name in ("alone_blind", "alone", "chain_blind", "chain")
            },
        },
    }
