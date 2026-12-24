"""One real point, as a file the viewer can play."""

import json
from dataclasses import replace
from pathlib import Path

import numpy as np

from . import bodies, broadcast, chain, clock, court, flights
from .hits import Contact
from .labels import DATA, STROKES, Match

SCHEMA = Path(__file__).resolve().parents[3] / "contracts" / "match.schema.json"
CREDIT = "PadelTracker100, Bada-Nerin et al., 2025"
URL = "https://doi.org/10.5281/zenodo.17020011"
TITLES = {"women": "Women's final, Barcelona 2022", "men": "Men's final, Barcelona 2022"}
# Complete points that end in view, chosen by hand among the ones that were rebuilt best.
VIEWER = SCHEMA.parents[1] / "web" / "public" / "points"
SHOWN = {
    "women-1": ("women", 2),
    "men-1": ("men", 8),
    "women-2": ("women", 6),
    "men-2": ("men", 39),
}
CENTRE = np.array([court.WIDTH / 2, court.NET])
AROUND = 8  # frames of a body around a hit
FINE = 4  # places of the ball for each frame
# After the last hit nobody says where the ball went, so it is followed while the camera sees it.
LAST_FLIGHT = (0.5, 1.6)  # seconds
WELL_SEEN = 6.0  # pixels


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


def points(match: Match, found) -> list[list]:
    """The hits grouped by point of the match."""
    scene = np.cumsum(match.cut)
    groups, last = [], None
    for item in found:
        frame = item[0].frame
        if last is None or scene[last] != scene[frame] or frame - last > 3 * clock.FPS:
            groups.append([])
        groups[-1].append(item)
        last = frame
    return [g for g in groups if len(g) > 1]


def near_the_hand(match: Match, camera, hits: list) -> list[chain.Hit]:
    """Where each hit can be: at one racket from the wrist of whoever hits."""
    spots = []
    for contact, stroke, _ in hits:
        spot = flights.feet_near(match, contact, stroke)
        first, last = max(0, contact.frame - AROUND), contact.frame + AROUND + 1
        slot = contact.slot
        body = bodies.lift(
            camera, match.pose[first:last, slot], bodies.steady(match.feet[first:last, slot], 9)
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


def follow(match: Match, camera, hits: list) -> tuple[chain.Solution, bool]:
    """The ball through the whole point, and whether the flight after the last hit is there too."""
    first, last = hits[0][0].frame, hits[-1][0].frame
    spots = near_the_hand(match, camera, hits)
    scene = np.cumsum(match.cut)
    shortest, longest = (round(s * clock.FPS) for s in LAST_FLIGHT)
    stop = min(last + longest, int(np.flatnonzero(scene == scene[last])[-1]))
    frames = np.arange(first, stop + 1)
    times, pixels = frames / clock.FPS, match.ball[first : stop + 1]
    whole = chain.solve(camera, times[: last - first + 1], pixels[: last - first + 1], spots)
    if whole is None:
        raise ValueError("the ball was not seen enough to follow it")
    # The longest last flight that agrees with what was seen.
    for extra in range(stop - last, shortest - 1, -4):
        cut = last - first + extra + 1
        seen = ~np.isnan(pixels[last - first : cut]).any(1)
        if seen.mean() < 0.6 or not seen[-1]:
            continue
        away = chain.Hit((last + extra) / clock.FPS, 1 - spots[-1].side, spread=3.0)
        longer = chain.solve(camera, times[:cut], pixels[:cut], [*spots, away])
        if longer is not None and longer.error[-1] < WELL_SEEN:
            return longer, True
    return whole, False


def write(match: Match, title: str, hits: list) -> tuple[dict, dict]:
    """The point as the contract says, and how well it was rebuilt."""
    camera = broadcast.match_camera(match.flat)
    ball, after = follow(match, camera, hits)
    start = max(0, int(np.floor(ball.hits[0] * clock.FPS)))
    stop = int(np.ceil(ball.hits[-1] * clock.FPS)) + 1
    # The next picture can already be another camera: never past the last one of this.
    scene = np.cumsum(match.cut)
    stop = min(stop, int(np.flatnonzero(scene == scene[start + 1])[-1]) + 1)
    count = stop - start
    zero = start / clock.FPS
    contacts = ball.contacts[: len(hits)]
    moments = ball.hits[: len(hits)]

    players, kept = [], []
    for slot in range(4):
        mine = [
            (int(np.clip(round(t * clock.FPS) - start, 0, count - 1)), place)
            for t, place, (c, *_) in zip(moments, contacts, hits, strict=True)
            if c.slot == slot
        ]
        feet = bodies.steady(match.feet[start:stop, slot], 9)
        body = bodies.lift(camera, match.pose[start:stop, slot], feet, mine)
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
    path = ball.at(np.clip(clocked, ball.hits[0], ball.hits[-1]))
    path[clocked > ball.hits[-1] + 0.5 / clock.FPS] = np.nan
    seen = ~np.isnan(match.ball[start:stop]).any(1)
    document = {
        "version": 2,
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
        "ball": {"every": FINE, "path": _plain(_up(path), 3), "seen": [bool(s) for s in seen]},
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
                "time": round(b.time - zero, 3),
                "surface": b.surface,
                "at": _plain(_up(ball.at([b.time])))[0],
            }
            for b in ball.bounces()
        ],
        "last_flight": after,
    }
    check(document)
    reach = [
        float(np.linalg.norm(kept[c.slot].joints[f, kept[c.slot].hand] - place))
        for t, place, (c, *_) in zip(moments, contacts, hits, strict=True)
        if 0 <= (f := round(t * clock.FPS) - start) < count
    ]
    quality = {
        "hits": len(hits),
        "seconds": round(count / clock.FPS, 1),
        "error_px": round(float(np.median(ball.error)), 1),
        "worst_px": round(float(np.max(ball.error)), 1),
        "wrist_to_ball_m": [round(r, 2) for r in reach],
        "players_seen": round(float(np.mean([~np.isnan(b.eyes).any(1) for b in kept])), 3),
        "ball_seen": round(float(seen.mean()), 2),
        "last_flight": after,
    }
    return document, quality


def save(document: dict, path) -> None:
    text = json.dumps(document, separators=(",", ":"))
    Path(path).write_text(text + "\n", encoding="utf-8", newline="\n")


def write_viewer():
    from . import labels

    VIEWER.mkdir(parents=True, exist_ok=True)
    matches = {name: labels.load(name) for name in TITLES}
    for name, (which, number) in SHOWN.items():
        match = matches[which]
        document, quality = write(match, TITLES[which], points(match, recall(match.name))[number])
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
    if any(h["time"] > count / document["fps"] for h in document["hits"]):
        raise ValueError("a hit falls outside the point")


def _up(rows: np.ndarray) -> np.ndarray:
    """From court coordinates to the ones of the contract: centred, and with y going up."""
    return np.stack([rows[:, 0] - CENTRE[0], rows[:, 2], rows[:, 1] - CENTRE[1]], 1)


def _plain(rows: np.ndarray, digits: int = 2) -> list:
    return [None if np.isnan(r).any() else [round(float(v), digits) for v in r] for r in rows]
