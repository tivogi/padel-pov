"""One real point, as a file the viewer can play."""

import json
from dataclasses import replace
from itertools import pairwise
from pathlib import Path

import numpy as np
from scipy.optimize import linear_sum_assignment

from . import bodies, broadcast, chain, clock, court, flights, margins
from .hits import Contact
from .labels import DATA, STROKES, Match

SCHEMA = Path(__file__).resolve().parents[3] / "contracts" / "match.schema.json"
CREDIT = "PadelTracker100, Bada-Nerin et al., 2025"
URL = "https://doi.org/10.5281/zenodo.17020011"
TITLES = {"women": "Women's final, Barcelona 2022", "men": "Men's final, Barcelona 2022"}
# Chosen by hand to tell different stories, and not at random: only among the points that begin
# with a serve, where the ball does nothing impossible, and whose ending agrees with what people
# marked. See `unfit`.
VIEWER = SCHEMA.parents[1] / "web" / "public" / "points"
SHOWN = {
    "men-1": ("men", 16),
    "women-1": ("women", 4),
    "women-2": ("women", 28),
    "men-2": ("men", 2),
    "men-3": ("men", 3),
    "women-3": ("women", 19),
    "women-4": ("women", 18),
}
CENTRE = np.array([court.WIDTH / 2, court.NET])
AROUND = 8  # frames of a body around a hit
FINE = 4  # places of the ball for each frame
# After the last hit nobody says where the ball went, so it is followed while the camera sees it.
LAST_FLIGHT = (0.5, 1.6)  # seconds
WELL_SEEN = 6.0  # pixels
RESTS = 10  # frames that a ball stays by the net when the net stopped it
LOWEST_NET = court.NET_CENTRE - 0.03  # metres: what a ball that brushes the tape can lose
FASTEST = 1.02  # nobody gives a ball speed at a bounce; the rest is rounding
SPRINT = 9.0  # metres per second: nobody runs faster on a court of twenty metres
REACH = 1.0  # metres from the wrist to the ball at a hit: a racket and its error
NEARLY = 0.5  # metres that the marks of somebody who stands still can move between two frames


def remember(name: str, found: list[Contact], calls: np.ndarray, folder: Path = DATA / "cache"):
    """Keeps what the models found, so that writing a point does not need to learn again."""
    rows = [
        [c.frame, c.slot, STROKES[int(p.argmax())], round(float(p.max()), 3)]
        for c, p in zip(found, calls, strict=True)
    ]
    (folder / f"found_{name}.json").write_text(json.dumps(rows), encoding="utf-8")


def recall(name: str, folder: Path = DATA / "cache") -> list[tuple[Contact, str, float]]:
    path = folder / f"found_{name}.json"
    if not path.exists():
        raise SystemExit("Nothing found yet: run `ppv evaluate --open-test` first.")
    return [(Contact(f, s), k, p) for f, s, k, p in json.loads(path.read_text(encoding="utf-8"))]


def near_the_hand(match: Match, camera, ground: np.ndarray, hits: list) -> list[chain.Hit]:
    """Where each hit can be: at one racket from the wrist of whoever hits."""
    spots = []
    for contact, stroke, _ in hits:
        spot = flights.feet_near(ground, contact, stroke)
        first, last = max(0, contact.frame - AROUND), contact.frame + AROUND + 1
        slot = contact.slot
        body = bodies.lift(
            camera, match.pose[first:last, slot], bodies.steady(ground[first:last, slot], 9)
        )
        here = body.joints[contact.frame - first]
        ball = match.ball[max(0, contact.frame - 1) : contact.frame + 2]
        ball = ball[~np.isnan(ball).any(1)]
        if spot.feet is not None and len(ball) and not np.isnan(here).any():
            # The place on the line of sight of the ball that is closest to a racket from a wrist.
            ray = camera.rays(ball[len(ball) // 2])[0]
            reach = []
            for wrist in here[[bodies.L_WRI, bodies.R_WRI]]:
                along = (wrist - camera.position) @ ray
                gap = np.linalg.norm(camera.position + along * ray - wrist)
                reach.append((abs(gap - min(gap, bodies.GRIP)), along))
            missing, along = min(reach)
            place = camera.position + along * ray
            if missing < 0.4 and place[2] > 0.05:
                spot = replace(
                    spot, feet=place[:2], height=float(place[2]), spread=0.25, reach=0.35
                )
        spots.append(spot)
    return spots


def netted(camera, pixels: np.ndarray, side: int) -> tuple[int, np.ndarray] | None:
    """The frame, after the last hit, when the ball reaches the net and stays there, and where."""
    known = np.flatnonzero(~np.isnan(pixels).any(1))
    if not len(known):
        return None
    along = np.full(len(pixels), np.nan)
    along[known] = camera.on_plane(pixels[known], axis=2, value=court.BALL)[:, 1]
    at_net = np.full((len(pixels), 3), np.nan)
    at_net[known] = camera.on_plane(pixels[known], axis=1, value=court.NET)
    for frame in known[known >= 3]:
        after = along[frame : frame + RESTS]
        after = after[~np.isnan(after)]
        rests = len(after) > RESTS / 2 and np.abs(after - court.NET).max() < 2 and np.ptp(after) < 2
        if rests and 0 < at_net[frame, 2] < court.NET_POST and 0 < at_net[frame, 0] < court.WIDTH:
            place = at_net[frame]
            place[1] = court.NET + (court.BALL if side else -court.BALL)
            return int(frame), place
    return None


def impossible(ball: chain.Solution, hits: list, last: int | None = None) -> str:
    """What no ball does, or nothing. `last` looks only at that shot."""
    for shot, (a, b) in enumerate(pairwise(hits)):
        if a.side == b.side or last not in (None, shot):
            continue
        over = flights.net_height(ball.at, *ball.hits[shot : shot + 2])
        if over is None or over < LOWEST_NET:
            return f"shot {shot + 1} does not go over the net"
    for bounce in ball.bounces():
        if last is not None and bounce.time < ball.hits[last]:
            continue
        before, after = (
            np.linalg.norm(ball.at([t + 1e-3]) - ball.at([t])) / 1e-3
            for t in (bounce.time - 2e-3, bounce.time + 1e-3)
        )
        if after > FASTEST * before:
            return f"it leaves the {bounce.surface} faster than it came"
    return ""


def follow(match: Match, camera, ground: np.ndarray, hits: list) -> tuple[chain.Solution, str]:
    """The ball through the whole point, and how the flight after the last hit ends.

    "net", "in" and "out" say what happened. "" means that nobody knows: the point stops at the
    last hit, because no flight that a ball could do agrees with what was seen.
    """
    first, last = hits[0][0].frame, hits[-1][0].frame
    spots = near_the_hand(match, camera, ground, hits)
    scene = np.cumsum(match.cut)
    shortest, longest = (round(s * clock.FPS) for s in LAST_FLIGHT)
    stop = min(last + longest, int(np.flatnonzero(scene == scene[last])[-1]))
    frames = np.arange(first, stop + 1)
    times, pixels = frames / clock.FPS, match.ball[first : stop + 1]
    whole = chain.solve(camera, times[: last - first + 1], pixels[: last - first + 1], spots)
    if whole is None:
        raise ValueError("the ball was not seen enough to follow it")
    side, shot = spots[-1].side, len(hits) - 1

    caught = netted(camera, pixels[last - first :], side)
    if caught:
        extra, place = caught
        cut = last - first + extra + 1
        end = chain.Hit(
            (last + extra) / clock.FPS, side, place[:2], float(place[2]), spread=0.05, reach=0.02
        )
        longer = chain.solve(camera, times[:cut], pixels[:cut], [*spots, end])
        if longer is None or longer.error[-1] > WELL_SEEN:
            return whole, ""
        return longer, "" if impossible(longer, [*spots, end], shot) else "net"

    # The longest last flight that agrees with what was seen and with what a ball can do.
    for extra in range(stop - last, shortest - 1, -4):
        cut = last - first + extra + 1
        seen = ~np.isnan(pixels[last - first : cut]).any(1)
        if seen.mean() < 0.6 or not seen[-1]:
            continue
        away = chain.Hit((last + extra) / clock.FPS, 1 - side, spread=3.0)
        longer = chain.solve(camera, times[:cut], pixels[:cut], [*spots, away])
        if longer is None or longer.error[-1] > WELL_SEEN:
            continue
        if impossible(longer, [*spots, away], shot):
            continue
        touched = longer.chain.pattern(shot)
        if touched:
            return longer, "in" if touched[0] == "floor" else "out"
    return whole, ""


def write(match: Match, title: str, hits: list) -> tuple[dict, dict]:
    """The point as the contract says, and how well it was rebuilt."""
    camera = broadcast.match_camera(match.flat)
    ground = flights.standing(match, camera)
    ball, ending = follow(match, camera, ground, hits)
    contacts, moments = ball.contacts[: len(hits)], ball.hits[: len(hits)]
    serve, end = float(ball.hits[0]), float(ball.hits[-1])

    # Everything that the camera shows without a cut, before the serve and after the last flight.
    scene = np.cumsum(match.cut)
    shown = np.flatnonzero(scene == scene[int(np.floor(serve * clock.FPS)) + 1])
    start = _first(ground, max(int(shown[0]), int((serve - margins.LEAD) * clock.FPS)), serve)
    zero = start / clock.FPS
    around = np.arange(start, shown[-1] + 1)
    marks = around / clock.FPS, match.ball[around]
    lead = margins.before(camera, *marks, serve, contacts[0])
    tail, over = margins.Path(), None
    if ending:
        longest = 2 * margins.TAIL + max(LAST_FLIGHT)
        tail = margins.after(camera, ball, *marks, longest, ending == "net")
        every = [(b.time, b.surface) for b in ball.bounces()] + tail.bounces
        over = margins.decided(ending, float(moments[-1]), end, every, tail.left)
    last = (over + margins.TAIL if ending else end) * clock.FPS
    stop = int(np.ceil(last)) + 1
    count = stop - start

    # The file can go on after the camera changed: from there on there are no bodies.
    real = np.arange(start, stop) <= shown[-1]
    inside = slice(start, start + int(real.sum()))
    solved = [b.time for b in ball.bounces()]
    calm = int(np.ceil((solved[-1] if solved else end) * clock.FPS)) + 1 - start
    after_hit = hits[-1][0].frame + 1 - start
    floor, posed = _same_people(ground[inside], match.pose[inside], after_hit)
    players, kept = [], []
    for slot in range(4):
        mine = [
            (int(np.clip(round(t * clock.FPS) - start, 0, count - 1)), place)
            for t, place, (c, *_) in zip(moments, contacts, hits, strict=True)
            if c.slot == slot
        ]
        feet, pose = np.full((count, 2), np.nan), np.full((count, 17, 2), np.nan)
        feet[real] = bodies.steady(floor[:, slot], 9)
        pose[real] = posed[:, slot]
        gone = _lost(feet, calm)
        feet[gone:], pose[gone:] = np.nan, np.nan
        body = bodies.lift(camera, pose, feet, mine)
        kept.append(body)
        players.append(
            {
                "side": "far" if slot < 2 else "near",
                "height": round(body.height, 2),
                "hand": bodies.NAMES[body.hand].split()[0],
                "feet": _plain(feet - CENTRE),
                "eyes": _plain(_up(body.eyes)),
                "joints": [None if np.isnan(j).any() else _plain(_up(j)) for j in body.joints],
            }
        )

    clocked = np.arange((count - 1) * FINE + 1) / (clock.FPS * FINE) + zero
    path = np.where((clocked < serve)[:, None], lead.at(clocked), tail.at(clocked))
    during = (clocked >= serve) & (clocked <= end)
    path[during] = ball.at(clocked[during])
    seen = np.zeros(count, bool)
    seen[real] = ~np.isnan(match.ball[inside]).any(1)
    touches = [(t, name, lead) for t, name in lead.bounces]
    touches += [(b.time, b.surface, ball) for b in ball.bounces()]
    touches += [(t, name, tail) for t, name in tail.bounces if t < zero + (count - 1) / clock.FPS]
    until = [(serve, "marks"), (end, "flight"), (zero + (count - 1) / clock.FPS, "physics")]
    document = {
        "version": 4,
        "source": {
            "name": title,
            "credit": CREDIT,
            "licence": "CC BY 4.0",
            "url": URL,
            "first_frame": int(match.stored[start]),
        },
        "fps": clock.FPS,
        "frames": int(count),
        "court": {
            "width": int(court.WIDTH),
            "length": int(court.LENGTH),
            "net": court.NET_CENTRE,
            "glass": court.GLASS,
            "fence": court.FENCE,
        },
        "camera": _seat(camera),
        "players": players,
        "ball": {
            "every": FINE,
            "path": _plain(_up(path), 3),
            "seen": [bool(s) for s in seen],
            "from": [
                {"until": round(t - zero, 3), "by": by} for t, by in until[: 3 if ending else 2]
            ],
        },
        "hits": [
            {
                "time": round(float(t - zero), 3),
                "player": c.slot,
                "stroke": stroke,
                "sure": sure,
                "at": _plain(_up(place[None]))[0],
            }
            for t, place, (c, stroke, sure) in zip(moments, contacts, hits, strict=True)
        ],
        "bounces": [
            {
                "time": round(t - zero, 3),
                "surface": name,
                "at": _plain(_up(way.at([t])))[0],
                **({"after": True} if ending and t > over + 1e-6 else {}),
            }
            for t, name, way in touches
        ],
        "ending": {
            "how": ending or "unseen",
            "won": _winner(ending, hits[-1][0].slot),
            "at": round(over - zero, 3) if ending else None,
        },
    }
    check(document)
    reach = [
        float(np.linalg.norm(kept[c.slot].joints[f, kept[c.slot].hand] - place))
        for t, place, (c, *_) in zip(moments, contacts, hits, strict=True)
        if 0 <= (f := round(t * clock.FPS) - start) < count
    ]
    point = slice(round(serve * clock.FPS) - start, round((over or end) * clock.FPS) - start + 1)
    quality = {
        "hits": len(hits),
        "seconds": round(count / clock.FPS, 1),
        "lead": round(serve - zero, 2),
        "tail": round(zero + (count - 1) / clock.FPS - (over or end), 2),
        "error_px": round(float(np.median(ball.error)), 1),
        "worst_px": round(float(np.max(ball.error)), 1),
        "tail_px": tail.error and round(tail.error, 1),
        "wrist_to_ball_m": [round(r, 2) for r in reach],
        "players_seen": round(float(np.mean([~np.isnan(b.eyes[point]).any(1) for b in kept])), 3),
        "bodies_after": [
            round(float((~np.isnan(b.eyes[point.stop :]).any(1)).sum() / clock.FPS), 1)
            for b in kept
        ],
        "ball_seen": round(float(seen[point].mean()), 2),
        "ending": ending,
        "impossible": impossible(ball, _sides(hits, ending)),
        # Somebody touched the ball before the point was over: then it was not over.
        "played_again": bool(ending and tail.touched and tail.touched < over),
    }
    return document, quality


def _first(ground: np.ndarray, start: int, serve: float) -> int:
    """The first frame from which nobody jumps until the serve."""
    until = int(serve * clock.FPS)
    feet = np.stack([bodies.steady(ground[start:until, slot], 9) for slot in range(4)], 1)
    speed = np.linalg.norm(np.diff(feet, axis=0), axis=2) * clock.FPS
    fast = np.flatnonzero((speed > SPRINT).any(1))
    return start + int(fast[-1]) + 1 if len(fast) else start


def _same_people(ground: np.ndarray, pose: np.ndarray, first: int):
    """After the last hit players walk up to the net, and the tracks, that know who is who by the
    side of the court, change their names. From `first` on each one is whoever is closest."""
    ground, pose = ground.copy(), pose.copy()
    where, when = np.full((4, 2), np.nan), np.full(4, first)
    for slot in range(4):
        known = np.flatnonzero(~np.isnan(ground[:first, slot]).any(1))
        if len(known):
            where[slot], when[slot] = ground[known[-1], slot], known[-1]
    for frame in range(first, len(ground)):
        spots, joints = ground[frame].copy(), pose[frame].copy()
        ground[frame], pose[frame] = np.nan, np.nan
        found = np.flatnonzero(~np.isnan(spots).any(1))
        away = np.linalg.norm(where[:, None] - spots[found], axis=2)
        room = NEARLY + SPRINT / clock.FPS * (frame - when)
        away = np.where(away <= room[:, None], away, 1e3)
        for slot, k in zip(*linear_sum_assignment(away), strict=True):
            if away[slot, k] < 1e3:
                ground[frame, slot], pose[frame, slot] = spots[found[k]], joints[found[k]]
                where[slot], when[slot] = spots[found[k]], frame
    return ground, pose


def _lost(feet: np.ndarray, calm: int) -> int:
    """When the ball is no longer in play the marks of the bodies are often careless. The first
    frame from `calm` on where this player would run faster than anybody does."""
    speed = np.linalg.norm(np.diff(feet[calm:], axis=0), axis=1) * clock.FPS
    fast = np.flatnonzero(speed > SPRINT)
    return calm + int(fast[0]) + 1 if len(fast) else len(feet)


def _sides(hits: list, ending: str) -> list[chain.Hit]:
    """Who hit each time, and where the last flight went."""
    sides = [chain.Hit(0.0, int(c.slot > 1)) for c, *_ in hits]
    last = sides[-1].side
    return [*sides, *([chain.Hit(0.0, last if ending == "net" else 1 - last)] if ending else [])]


def _winner(ending: str, last: int) -> str | None:
    """The pair that wins the point, from the rules: a good last shot that nobody answered."""
    pairs = ("far", "near")
    if not ending:
        return None
    return pairs[int(last > 1) if ending == "in" else 1 - int(last > 1)]


def save(document: dict, path) -> None:
    text = json.dumps(document, separators=(",", ":"))
    Path(path).write_text(text + "\n", encoding="utf-8", newline="\n")


def unfit(match: Match, hits: list, quality: dict) -> str:
    """Why a point cannot be shown, or nothing.

    One was published with a false ending: a player hit the ball once more and the solver, that had
    lost it, said that nobody did. So an ending has to agree with everything that people marked
    after the last hit: the strokes and the ball.
    """
    if hits[0][1] != "Serve":
        return "it does not begin with a serve"
    if quality["impossible"]:
        return quality["impossible"]
    if not quality["ending"]:
        return "nobody saw how it ends"
    if quality["played_again"]:
        return "the marks of the ball turn in the air before the point is over"
    if any(gap > REACH for gap in quality["wrist_to_ball_m"]):  # a hand that is not seen is nan
        return "the racket hand is far from the ball at a hit"
    last = hits[-1][0].frame
    scene = np.cumsum(match.cut)
    later = [h for h in match.hits if h.first > last + AROUND and scene[h.first] == scene[last]]
    if later:
        return f"people marked {len(later)} more strokes after the last hit"
    if not any(h.first - AROUND <= last <= h.last + AROUND for h in match.hits):
        return "nobody marked the last hit"
    return ""


def write_viewer():
    from . import labels

    VIEWER.mkdir(parents=True, exist_ok=True)
    matches = {name: labels.load(name) for name in TITLES}
    for name, (which, number) in SHOWN.items():
        match = matches[which]
        hits = flights.split(match, recall(match.name))[number]
        document, quality = write(match, TITLES[which], hits)
        if why := unfit(match, hits, quality):
            raise ValueError(f"{name} is not a point to show: {why}")
        save(document, VIEWER / f"{name}.json")
        yield name, quality


def _seat(camera) -> dict:
    """Where the real camera was and what it saw, enough to look from there again."""
    ahead = camera.rays([camera.centre])
    floor = camera.position + ahead[0] * (-camera.position[2] / ahead[0, 2])
    return {
        "at": _plain(_up(camera.position[None]))[0],
        "looks_at": _plain(_up(floor[None]))[0],
        "vertical_fov": round(float(np.degrees(2 * np.arctan(camera.centre[1] / camera.focal))), 2),
    }


def check(document: dict) -> None:
    """Refuses a file that breaks the contract, including what a schema cannot say."""
    from jsonschema import Draft202012Validator

    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    Draft202012Validator(schema).validate(document)
    count = document["frames"]
    lists = [document["ball"]["seen"]]
    lists += [p[k] for p in document["players"] for k in ("feet", "eyes", "joints")]
    if any(len(values) != count for values in lists):
        raise ValueError("every list needs one entry per frame")
    if len(document["ball"]["path"]) != (count - 1) * document["ball"]["every"] + 1:
        raise ValueError("the ball needs the same number of places for every frame")
    end = (count - 1) / document["fps"]
    if any(h["time"] > end for h in document["hits"]):
        raise ValueError("a hit falls outside the point")
    for name in ("hits", "bounces"):
        times = [event["time"] for event in document[name]]
        if times != sorted(times):
            raise ValueError(f"the {name} are not in order")
    spans = [span["until"] for span in document["ball"]["from"]]
    if spans != sorted(spans) or abs(spans[-1] - end) > 1 / document["fps"]:
        raise ValueError("the stretches of the ball do not cover the file")
    over = document["ending"]["at"]
    if (over is None) != (document["ending"]["how"] == "unseen"):
        raise ValueError("an ending that was seen has a moment, and only that one")
    if over is not None and not document["hits"][-1]["time"] < over <= end:
        raise ValueError("the point is decided after the last hit and inside the file")
    if any(
        b.get("after", False) != (over is not None and b["time"] > over)
        for b in document["bounces"]
    ):
        raise ValueError("only the bounces after the point say so")


def _up(rows: np.ndarray) -> np.ndarray:
    """From court coordinates to the ones of the contract: centred, and with y going up."""
    return np.stack([rows[:, 0] - CENTRE[0], rows[:, 2], rows[:, 1] - CENTRE[1]], 1)


def _plain(rows: np.ndarray, digits: int = 2) -> list:
    return [None if np.isnan(r).any() else [round(float(v), digits) for v in r] for r in rows]
