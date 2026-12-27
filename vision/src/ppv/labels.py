"""Reads the published labels of PadelTracker100 and leaves them as plain arrays.

One match becomes one `Match`: four player slots per frame that keep their identity while the
shot lasts, the ball, and the hits that people marked. Frames where something is missing hold NaN.
"""

import csv
import hashlib
import json
import zipfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from . import clock, court
from .camera import apply_flat, normalised
from .tracks import follow

SOURCE = "https://zenodo.org/api/records/17020011/files/labels.zip/content"
MD5 = "8f8e6ab3fd520c7bbeae9eff9b396265"
DATA = Path(__file__).resolve().parents[3] / "data"
RAW = DATA / "raw" / "padeltracker100"

# The women's final is for learning. The men's final is the closed test.
MATCHES = {"women": "2022_BCN_FinalF_1", "men": "2022_BCN_FinalM_1"}
STROKES = ("Serve", "Smash", "Forehand", "Backhand", "Other")
ANKLES = (15, 16)


@dataclass(frozen=True)
class Hit:
    """A stroke as a person marked it: first and last frame, and its name."""

    first: int
    last: int
    stroke: str


@dataclass(frozen=True)
class Match:
    name: str
    pose: np.ndarray  # frame, slot, joint, (x, y) in pixels
    box: np.ndarray  # frame, slot, (x, y, w, h) in pixels
    feet: np.ndarray  # frame, slot, (x, y) in metres. Rough: see `bodies.stand`
    ball: np.ndarray  # frame, (x, y) in pixels
    cut: np.ndarray  # frame: True when the video jumps just before it
    stored: np.ndarray  # frame: its number in the published labels
    flat: np.ndarray  # pixels to metres on the floor
    hits: tuple[Hit, ...]
    marked: int  # frames that people reviewed looking for hits

    def __len__(self) -> int:
        return len(self.pose)


def fetch(raw: Path = RAW) -> Path:
    """Downloads the labels once and checks them. Returns the folder with the files."""
    import urllib.request

    archive, folder = raw / "labels.zip", raw / "labels"
    if not archive.exists():
        raw.mkdir(parents=True, exist_ok=True)
        part = archive.with_suffix(".part")
        request = urllib.request.Request(SOURCE, headers={"User-Agent": "padel-pov/0.1"})
        with urllib.request.urlopen(request, timeout=60) as answer, part.open("wb") as out:
            while block := answer.read(1 << 20):
                out.write(block)
        part.replace(archive)
    # The publisher gives an MD5. It finds a broken download, which is all that is asked of it.
    if hashlib.md5(archive.read_bytes(), usedforsecurity=False).hexdigest() != MD5:
        raise ValueError(f"{archive} is not the published file: delete it and try again")
    if not folder.exists():
        with zipfile.ZipFile(archive) as packed:
            packed.extractall(folder)
    return folder


def read_hits(path: Path) -> tuple[tuple[Hit, ...], int]:
    """Joins the marked frames into hits. The rare drop shots (4 in total) count as Other."""
    with path.open(encoding="utf-8") as lines:
        rows = [
            (int(r["file_name"][6:12]), r["has_shot"] == "1", r["category"])
            for r in csv.DictReader(lines, delimiter=";")
        ]
    hits: list[Hit] = []
    previous = None
    for frame, is_hit, name in rows:
        name = "Other" if name == "Dropshot" else name
        if is_hit and previous == (frame - 1, name):
            hits[-1] = Hit(hits[-1].first, frame, name)
        elif is_hit:
            hits.append(Hit(frame, frame, name))
        previous = (frame, name) if is_hit else None
    return tuple(hits), rows[-1][0] + 1


def load(which: str, folder: Path | None = None, cache: Path = DATA / "cache") -> Match:
    """A match by its short name, from the cache when the reading was already done."""
    name = MATCHES[which]
    stored = cache / f"{name}.npz"
    folder = folder or fetch()
    if not stored.exists():
        cache.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(stored, **_arrays(folder, name))
    with np.load(stored) as packed:
        arrays = {k: packed[k] for k in packed.files}
    hits, marked = read_hits(folder / f"{name}_shots.csv")
    return Match(
        name=name,
        hits=_renumber(hits, arrays["stored"]),
        marked=int(np.searchsorted(arrays["stored"], marked)),
        **arrays,
    )


def _arrays(folder: Path, name: str) -> dict[str, np.ndarray]:
    poses = json.loads((folder / f"{name}_pose.json").read_text(encoding="utf-8"))
    balls = json.loads((folder / f"{name}_ball.json").read_text(encoding="utf-8"))
    places = json.loads((folder / f"{name}_homography.json").read_text(encoding="utf-8"))
    flat = normalised(places["homography"][0]["H"])
    frames = 1 + max(_number(i) for i in poses["images"])

    people = [[] for _ in range(frames)]
    number = {i["id"]: _number(i) for i in poses["images"]}
    for a in poses["annotations"]:
        joints = np.array(a["keypoints"], float).reshape(17, 3)
        joints[joints[:, 2] == 0] = np.nan
        people[number[a["image_id"]]].append((joints[:, :2], np.array(a["bbox"], float)))

    ball = np.full((frames, 2), np.nan)
    number = {i["id"]: _number(i) for i in balls["images"]}
    for a in balls["annotations"]:
        x, y, w, h = a["bbox"]
        if number[a["image_id"]] < frames:
            ball[number[a["image_id"]]] = x + w / 2, y + h / 2

    pose, box, feet, cut = follow(people, lambda joints, b: _on_floor(flat, joints, b))
    keep = ~clock.repeated(ball, pose, cut)
    track = {
        "pose": pose,
        "box": box,
        "feet": feet,
        "ball": ball,
        "cut": cut,
        "stored": np.arange(frames),
    }
    return {k: v[keep] for k, v in track.items()} | {"flat": flat}


def _renumber(hits: tuple[Hit, ...], stored: np.ndarray) -> tuple[Hit, ...]:
    """Hits were marked on the published numbering; repeated frames no longer exist."""
    out = []
    for hit in hits:
        first = int(np.searchsorted(stored, hit.first))
        last = int(np.searchsorted(stored, hit.last, side="right")) - 1
        out.append(Hit(min(first, last), max(first, last), hit.stroke))
    return tuple(out)


def _on_floor(flat, joints, box) -> np.ndarray:
    """The ankles as if they touched the floor: enough to tell the four players apart, and what
    the model that finds the hits learned from. Where they really stand is in `bodies.stand`."""
    ankles = joints[list(ANKLES)]
    if np.isnan(ankles).all():
        point = np.array([box[0] + box[2] / 2, box[1] + box[3]])
    else:
        point = np.nanmean(ankles, axis=0)
    return apply_flat(flat, point)[0]


def _number(image: dict) -> int:
    return int(image["file_name"][6:12])


def sides(match: Match) -> np.ndarray:
    return court.side(match.feet[:, :, 1])
