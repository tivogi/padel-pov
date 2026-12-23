"""One command, one report. Learns from the women's final and is measured on the men's.

Nothing is chosen with the men's final. The protocol was committed before opening it.
"""

import itertools
import json
import warnings
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from . import arcs, broadcast, clock, hits, labels, rally, signals, strokes
from .hits import Contact
from .labels import STROKES, Match

DOCS = Path(__file__).resolve().parents[3] / "docs"
FOLDS = 5
WORKERS = 6
DRAWS = 1000
# The baseline, with the best numbers it can have on the women's final.
REACH, TURN = 0.5, 0.05
HIDDEN = 4  # frames covered in the middle of a shot, 160 ms


@dataclass(frozen=True)
class Prepared:
    """A match turned into signals, only the part where people marked hits."""

    match: Match
    scene: np.ndarray
    players: list
    rows: np.ndarray
    names: list[str]

    @classmethod
    def of(cls, match: Match) -> "Prepared":
        scene = signals.scenes(match, match.marked)
        players = signals.signals(match, match.marked)
        rows, names = signals.table(players, scene)
        return cls(match, scene, players, rows, names)

    def folds(self) -> np.ndarray:
        """Five blocks of whole points, in order: neighbours never fall on both sides."""
        points = np.unique(self.scene)
        edges = np.quantile(points, np.arange(1, FOLDS) / FOLDS)
        return np.searchsorted(edges, self.scene)


def out_of_fold(data: Prepared, contacts: list[Contact], marked=None) -> np.ndarray:
    """Probability of a hit in each frame from a model that never saw that point."""
    marked = marked or data.match.hits
    truth, taught = hits.targets(marked, contacts, len(data.scene))
    fold, out = data.folds(), np.zeros(truth.shape)
    for k in range(FOLDS):
        away = fold != k
        model = hits.learn(data.rows[away], truth[away], taught[away])
        out[~away] = hits.score(model, data.rows[~away])
    return out


def learn(data: Prepared):
    """Both models, and what they score inside the women's final."""
    marked = data.match.hits
    first = hits.guess_contacts(marked, data.players)
    contacts = hits.refine_contacts(marked, out_of_fold(data, first))
    inside = out_of_fold(data, contacts)
    truth, taught = hits.targets(marked, contacts, len(data.scene))
    finder = hits.learn(data.rows, truth, taught)

    kind = np.array([STROKES.index(h.stroke) for h in marked])
    plain, flipped = strokes.examples(contacts, data.rows, data.names, data.players, data.scene)
    fold = data.folds()[[c.frame for c in contacts]]
    guess = np.zeros((len(kind), len(STROKES)))
    for k in range(FOLDS):
        away = fold != k
        model = strokes.Strokes().fit(plain[away], flipped[away], kind[away])
        guess[~away] = model.predict(plain[~away])
    namer = strokes.Strokes().fit(plain, flipped, kind)
    return finder, namer, inside, guess


def measure(data: Prepared, scores: np.ndarray, namer=None, named=None) -> dict:
    """Hits, players and strokes of one match."""
    marked = data.match.hits
    found = hits.decode(scores, data.scene)
    loose = hits.decode(scores, data.scene, hits.Rules(same_side=0.0))
    rule = hits.simple_rule(data.players, data.scene, REACH, TURN)
    result = {
        "hits": hits.f1(found, marked) | {"interval": interval(found, data)},
        "without_rules": hits.f1(loose, marked),
        "simple_rule": hits.f1(rule, marked),
        "opposite_sides": {
            "found": hits.alternation(found, data.scene),
            "without_rules": hits.alternation(loose, data.scene),
        },
        "points": len(np.unique(data.scene)),
        "minutes": round(len(data.scene) / clock.FPS / 60, 1),
    }
    kind = np.array([STROKES.index(h.stroke) for h in marked])
    if named is None:
        contacts = hits.refine_contacts(marked, scores)
        parts = (data.rows, data.names, data.players, data.scene)
        named = namer.predict(strokes.examples(contacts, *parts)[0])
        named_found = namer.predict(strokes.examples(found, *parts)[0])
        rally.remember(data.match.name, found, named_found)
        calls = named_found.argmax(1)
        matched, _ = hits.pair_up(found, marked)
        right = sum(calls[i] == kind[j] for j, i in matched.items())
        result["found_and_named"] = 2 * right / (len(found) + len(marked))
    return result | {"strokes": name_quality(kind, named)}


def name_quality(kind: np.ndarray, guess: np.ndarray) -> dict:
    from sklearn.metrics import roc_auc_score

    four = kind < 4
    called = guess[four][:, :4].argmax(1)
    areas = {s: float(roc_auc_score(kind == i, guess[:, i])) for i, s in enumerate(STROKES)}
    table = np.zeros((4, 4), int)
    np.add.at(table, (kind[four], called), 1)
    shares = np.bincount(kind[four], minlength=4)
    return {
        "auc": areas,
        "auc_four": float(np.mean([areas[s] for s in STROKES[:4]])),
        "accuracy_four": float((called == kind[four]).mean()),
        "balanced_four": float(np.mean(np.diag(table) / table.sum(1))),
        "always_the_commonest": float(shares.max() / shares.sum()),
        "table": table.tolist(),
        "examples": len(kind),
    }


def interval(found: list[Contact], data: Prepared) -> list[float]:
    """95% interval of the F1, drawing whole points again and again."""
    marked = data.match.hits
    matched, extra = hits.pair_up(found, marked)
    points = np.unique(data.scene)
    good, wrong, total = (np.zeros(points.max() + 1) for _ in range(3))
    for j, hit in enumerate(marked):
        total[data.scene[hit.first]] += 1
        good[data.scene[hit.first]] += j in matched
    for i in extra:
        wrong[data.scene[found[i].frame]] += 1
    rng = np.random.default_rng(hits.SEED)
    drawn = rng.choice(points, (DRAWS, len(points)))
    tp, fp, all_ = good[drawn].sum(1), wrong[drawn].sum(1), total[drawn].sum(1)
    return np.quantile(2 * tp / (tp + fp + all_), [0.025, 0.975]).tolist()


def moved_marks(data: Prepared, scores: np.ndarray, seconds: float = 1.0) -> float:
    """Placebo: the same findings against marks moved one second. It must fall apart."""
    gap = int(seconds * clock.FPS)
    moved = tuple(labels.Hit(h.first + gap, h.last + gap, h.stroke) for h in data.match.hits)
    return hits.f1(hits.decode(scores, data.scene), moved)["f1"]


# --- the ball in space -------------------------------------------------------------------------


def shots(data: Prepared, found: list[Contact]) -> list[tuple[Contact, Contact]]:
    """Pairs of consecutive hits of the same point, up to three seconds."""
    pairs = itertools.pairwise(found)
    return [
        (a, b)
        for a, b in pairs
        if data.scene[a.frame] == data.scene[b.frame] and b.frame - a.frame <= 3 * clock.FPS
    ]


def feet_near(match: Match, contact: Contact) -> np.ndarray:
    """Where the player stands around a hit, with the usual height of a contact."""
    around = match.feet[max(0, contact.frame - 2) : contact.frame + 3, contact.slot]
    known = around[~np.isnan(around).any(1)]
    place = np.median(known, 0) if len(known) else np.array([5.0, 10.0])
    return np.r_[place, arcs.HIT_HEIGHT]


def cover_and_guess(job) -> dict | None:
    """Rebuilds one real shot with a few frames covered, and looks at them afterwards."""
    camera, pixels, start, end = job
    times = np.arange(len(pixels)) / clock.FPS
    seen = ~np.isnan(pixels).any(1)
    middle = len(pixels) // 2 - HIDDEN // 2
    covered = np.arange(middle, middle + HIDDEN)
    whole = arcs.solve(camera, times, pixels, times[-1], start, end)
    if whole is None:
        return None
    out = {"error": whole.error, "bounces": len(whole.bounces)}
    if len(pixels) >= 14 and seen[middle - 1 : middle + HIDDEN + 1].all():
        partial = pixels.copy()
        partial[covered] = np.nan
        guess = arcs.solve(camera, times, partial, times[-1], start, end)
        if guess is not None:
            off = camera.project(guess.at(times[covered])) - pixels[covered]
            share = np.arange(1, HIDDEN + 1)[:, None] / (HIDDEN + 1)
            line = pixels[middle - 1] * (1 - share) + pixels[middle + HIDDEN] * share
            out["covered"] = float(np.median(np.linalg.norm(off, axis=1)))
            out["line"] = float(np.median(np.linalg.norm(line - pixels[covered], axis=1)))
    return out


def simulated(job) -> dict:
    """Rebuilds one simulated shot, where the truth is known in three dimensions."""
    from .physics import random_shot

    camera, seed = job
    rng = np.random.default_rng(seed)
    times, path, bounces = random_shot(rng)
    frames = np.arange(0, times[-1], 1 / clock.FPS)
    truth = np.stack([np.interp(frames, times, path[:, k]) for k in range(3)], 1)
    pixels = camera.project(truth) + rng.normal(0, 2.5, (len(frames), 2))
    pixels[rng.random(len(frames)) < 0.1] = np.nan

    def player(point):
        return np.r_[point[:2] + rng.normal(0, 0.45, 2), arcs.HIT_HEIGHT]

    flight = arcs.solve(camera, frames, pixels, times[-1], player(path[0]), player(path[-1]))
    if flight is None:
        return {"error": None}
    off = np.linalg.norm(flight.at(frames) - truth, axis=1)
    same = [b.surface for b in flight.bounces] == [s for _, s in bounces]
    return {"error": float(np.median(off)), "same_bounces": same}


def ball_quality(data: Prepared, found: list[Contact], every: int, simulations: int) -> dict:
    match = data.match
    camera = broadcast.match_camera(match.flat)
    jobs = [
        (camera, match.ball[a.frame : b.frame + 1], feet_near(match, a), feet_near(match, b))
        for a, b in shots(data, found)[::every]
    ]
    with ProcessPoolExecutor(WORKERS) as pool:
        real = [r for r in pool.map(cover_and_guess, jobs, chunksize=4) if r]
        seeds = [(camera, seed) for seed in range(1000, 1000 + simulations)]
        fake = [r for r in pool.map(simulated, seeds, chunksize=4)]
    solved = [r for r in fake if r["error"] is not None]
    pairs = [(r["covered"], r["line"]) for r in real if "covered" in r]
    off = broadcast.left_out_error(match.flat)
    return {
        "camera": {
            "height_m": float(camera.position[2]),
            "behind_glass_m": float(camera.position[1] - 20),
            "left_out_px": float(np.mean(off)),
            "marks": len(off),
        },
        "real": {
            "shots": len(real),
            "error_px": float(np.median([r["error"] for r in real])),
            "covered_shots": len(pairs),
            "covered_px": float(np.median([p[0] for p in pairs])),
            "line_px": float(np.median([p[1] for p in pairs])),
            "better_than_line": float(np.mean([p[0] < p[1] for p in pairs])),
        },
        "simulated": {
            "shots": len(fake),
            "solved": len(solved),
            "error_m": float(np.median([r["error"] for r in solved])),
            "error_m_p90": float(np.quantile([r["error"] for r in solved], 0.9)),
            "same_bounces": float(np.mean([r["same_bounces"] for r in solved])),
        },
    }


def run(open_test: bool, every: int = 4, simulations: int = 60) -> dict:
    warnings.filterwarnings("ignore", message="X does not have valid feature names")
    women = Prepared.of(labels.load("women"))
    finder, namer, inside, guess = learn(women)
    report = {"women": measure(women, inside, named=guess)}
    report["women"]["marks_moved_1s"] = moved_marks(women, inside)
    data, scores = women, inside
    if open_test:
        men = Prepared.of(labels.load("men"))
        data, scores = men, hits.score(finder, men.rows)
        report["men"] = measure(men, scores, namer=namer)
        report["men"]["marks_moved_1s"] = moved_marks(men, scores)
    report["ball"] = ball_quality(data, hits.decode(scores, data.scene), every, simulations)
    report["ball"]["match"] = data.match.name
    return report


def save(report: dict, path: Path = DOCS / "evaluation.json") -> None:
    path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
