"""One real point, as a file the viewer can play."""

import json
from concurrent.futures import ProcessPoolExecutor
from itertools import pairwise
from pathlib import Path

import numpy as np

from . import arcs, broadcast, clock, court
from .hits import Contact
from .labels import DATA, STROKES, Match

SCHEMA = Path(__file__).resolve().parents[3] / "contracts" / "match.schema.json"
CREDIT = "PadelTracker100, Bada-Nerin et al., 2025"
URL = "https://doi.org/10.5281/zenodo.17020011"
HEAD = slice(0, 5)  # nose, eyes and ears
EYES = (0.9, 2.1)
CENTRE = np.array([court.WIDTH / 2, court.NET])
LEAD = 12  # frames shown before the first hit
TAIL = 25  # and after the last one
SMOOTH = 9
JOIN = 5  # frames used to bring together two shots that meet at a hit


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
    groups: dict[int, list] = {}
    for item in found:
        groups.setdefault(int(scene[item[0].frame]), []).append(item)
    return list(groups.values())


def _flight(job):
    return arcs.solve(*job)


def write(match: Match, title: str, hits: list) -> tuple[dict, dict]:
    """The point as the contract says, and how well it was rebuilt."""
    camera = broadcast.match_camera(match.flat)
    first_hit, last_hit = hits[0][0].frame, hits[-1][0].frame
    scene = np.cumsum(match.cut)
    same = np.flatnonzero(scene == scene[first_hit])
    start, stop = max(same[0], first_hit - LEAD), min(same[-1], last_hit + TAIL) + 1
    count = stop - start

    players = []
    feet = np.stack([_smooth(match.feet[start:stop, s]) for s in range(4)], 1)
    for slot in range(4):
        joints, eyes = _body(camera, match.pose[start:stop, slot], feet[:, slot])
        players.append(
            {
                "side": "far" if slot < 2 else "near",
                "feet": _plain(feet[:, slot] - CENTRE),
                "eyes": [None if np.isnan(e) else round(float(e), 2) for e in eyes],
                "joints": [
                    None if np.isnan(j).all() else _plain(j - [CENTRE[0], 0]) for j in joints
                ],
            }
        )

    pairs = list(pairwise([h[0] for h in hits]))
    jobs = []
    for a, b in pairs:
        times = np.arange(b.frame - a.frame + 1) / clock.FPS
        spots = [np.r_[feet[c.frame - start, c.slot], arcs.HIT_HEIGHT] for c in (a, b)]
        jobs.append((camera, times, match.ball[a.frame : b.frame + 1], times[-1], *spots))
    with ProcessPoolExecutor(4) as pool:
        flights = list(pool.map(_flight, jobs))

    path = np.full((count, 3), np.nan)
    bounces, errors = [], []
    for (a, b), flight in zip(pairs, flights, strict=True):
        if flight is None:
            continue
        errors.append(flight.error)
        frames = np.arange(a.frame, b.frame + 1)
        path[frames[:-1] - start] = flight.at((frames[:-1] - a.frame) / clock.FPS)
        for bounce in flight.bounces:
            bounces.append(
                {
                    "time": round((a.frame - start) / clock.FPS + bounce.time, 3),
                    "surface": bounce.surface,
                    "at": _plain(_up(flight.at(bounce.time)[None]))[0],
                }
            )
    _join(path, pairs, flights, start)
    seen = ~np.isnan(match.ball[start:stop]).any(1)
    document = {
        "version": 1,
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
        "players": players,
        "ball": {"path": _plain(_up(path)), "seen": [bool(s) for s in seen]},
        "hits": [
            {"frame": int(c.frame - start), "player": c.slot, "stroke": stroke, "sure": sure}
            for c, stroke, sure in hits
        ],
        "bounces": bounces,
    }
    check(document)
    quality = {
        "hits": len(hits),
        "seconds": round(count / clock.FPS, 1),
        "shots_rebuilt": f"{len(errors)} of {len(pairs)}",
        "error_px": round(float(np.median(errors)), 1) if errors else None,
        "worst_px": round(float(np.max(errors)), 1) if errors else None,
    }
    return document, quality


def _join(path, pairs, flights, start) -> None:
    """Each shot is solved alone, so two of them end and begin a few centimetres apart.

    The hit goes halfway and the difference fades in a few frames, never past a bounce.
    """
    for i, (a, b) in enumerate(pairs):
        if flights[i] is None:
            continue
        here = b.frame - start
        ends = flights[i].path[-1]
        after = flights[i + 1] if i + 1 < len(flights) else None
        meet = ends if after is None else (ends + after.path[0]) / 2
        times = [t.time * clock.FPS for t in flights[i].bounces]
        room = min(JOIN, int(b.frame - a.frame - (times[-1] if times else 0)) - 1)
        for k in range(1, room + 1):
            path[here - k] += (meet - ends) * (1 - k / (room + 1))
        path[here] = meet
        if after is None:
            continue
        times = [t.time * clock.FPS for t in after.bounces]
        room = min(JOIN, int(times[0]) - 1 if times else JOIN)
        for k in range(1, room + 1):
            if here + k < len(path):
                path[here + k] += (meet - after.path[0]) * (1 - k / (room + 1))


def check(document: dict) -> None:
    """Refuses a file that breaks the contract, including what a schema cannot say."""
    from jsonschema import Draft202012Validator

    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    Draft202012Validator(schema).validate(document)
    count = document["frames"]
    lists = [document["ball"]["path"], document["ball"]["seen"]]
    lists += [p[k] for p in document["players"] for k in ("feet", "eyes", "joints")]
    if any(len(values) != count for values in lists):
        raise ValueError("every list needs one entry per frame")
    if any(h["frame"] >= count for h in document["hits"]):
        raise ValueError("a hit falls outside the point")


def _body(camera, pose, feet) -> tuple[np.ndarray, np.ndarray]:
    """Joints on the vertical plane through the feet that faces the camera."""
    joints = np.full((len(pose), 17, 2), np.nan)
    for frame, (body, place) in enumerate(zip(pose, feet, strict=True)):
        if np.isnan(place).any():
            continue
        joints[frame] = camera.on_plane(body, axis=1, value=float(place[1]))[:, [0, 2]]
    for joint in range(17):
        joints[:, joint] = _smooth(joints[:, joint], 5)
    joints[..., 1] = np.clip(joints[..., 1], 0, 3.2)
    head = joints[:, HEAD, 1]
    known = ~np.isnan(head).all(1)
    eyes = np.full((len(pose), 1), np.nan)
    eyes[known, 0] = np.nanmean(head[known], axis=1)
    eyes = _smooth(eyes, 25)[:, 0].clip(*EYES)
    return joints, eyes


def _smooth(track: np.ndarray, window: int = SMOOTH) -> np.ndarray:
    """Takes the tremble out of each stretch without inventing what is missing."""
    from scipy.signal import savgol_filter

    out = track.copy()
    known = ~np.isnan(track).any(1)
    edges = np.flatnonzero(np.diff(np.r_[False, known, False].astype(int)))
    for a, b in zip(edges[::2], edges[1::2], strict=True):
        size = min(window, b - a if (b - a) % 2 else b - a - 1)
        if size > 3:
            out[a:b] = savgol_filter(track[a:b], size, 2, axis=0)
    return out


def _up(rows: np.ndarray) -> np.ndarray:
    """From court coordinates to the ones of the contract: centred, and with y going up."""
    return np.stack([rows[:, 0] - CENTRE[0], rows[:, 2], rows[:, 1] - CENTRE[1]], 1)


def _plain(rows: np.ndarray) -> list:
    return [None if np.isnan(r).any() else [round(float(v), 2) for v in r] for r in rows]
