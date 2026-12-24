"""One command, one report. Learns from the women's final and is measured on the men's.

Nothing is chosen with the men's final. The protocol was committed before opening it.
"""

import json
import warnings
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

from . import clock, flights, hits, labels, rally, signals, strokes
from .hits import Contact
from .labels import STROKES, Match

DOCS = Path(__file__).resolve().parents[3] / "docs"
FOLDS = 5
DRAWS = 1000
STRICT = range(6)  # frames of tolerance, to see how much the score depends on them
# Frames without ball around every hit: five are a body in the way, and eleven are more than a
# straight line is allowed to cross.
GONE = (5, 11)
# The baseline, with the best numbers it can have on the women's final.
REACH, TURN = 0.5, 0.05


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
    found = hits.decode(inside, data.scene)
    seen, _ = strokes.examples(found, data.rows, data.names, data.players, data.scene)
    found_fold = data.folds()[[c.frame for c in found]]
    guess, named = np.zeros((len(kind), len(STROKES))), np.zeros((len(found), len(STROKES)))
    for k in range(FOLDS):
        away, here = fold != k, found_fold == k
        model = strokes.Strokes().fit(plain[away], flipped[away], kind[away])
        guess[~away] = model.predict(plain[~away])
        if here.any():
            named[here] = model.predict(seen[here])
    namer = strokes.Strokes().fit(plain, flipped, kind)
    return finder, namer, inside, (guess, named)


def name(data: Prepared, scores: np.ndarray, namer) -> tuple[np.ndarray, np.ndarray]:
    """Strokes of the marked hits and of the found ones, by a model from the other match."""
    parts = (data.rows, data.names, data.players, data.scene)
    marked = hits.refine_contacts(data.match.hits, scores)
    found = hits.decode(scores, data.scene)
    return tuple(namer.predict(strokes.examples(c, *parts)[0]) for c in (marked, found))


def measure(data: Prepared, scores: np.ndarray, named: tuple[np.ndarray, np.ndarray]) -> dict:
    """Hits, players and strokes of one match."""
    marked = data.match.hits
    found = hits.decode(scores, data.scene)
    loose = hits.decode(scores, data.scene, hits.Rules(same_side=0.0))
    rule = hits.simple_rule(data.players, data.scene, REACH, TURN)
    kind = np.array([STROKES.index(h.stroke) for h in marked])
    calls = named[1].argmax(1)
    matched, _ = hits.pair_up(found, marked)
    right = sum(calls[i] == kind[j] for j, i in matched.items())
    centres = [
        abs(found[i].frame - (marked[j].first + marked[j].last) / 2) for j, i in matched.items()
    ]
    lost = {j for j in hits.pair_up(loose, marked)[0]} - set(matched)
    rally.remember(data.match.name, found, named[1])
    return {
        "hits": hits.f1(found, marked) | {"interval": interval(found, data)},
        "tolerance": {
            "outside": [hits.f1(found, marked, slack=k)["f1"] for k in STRICT],
            "middle": [
                2 * sum(c <= k for c in centres) / (len(found) + len(marked)) for k in STRICT
            ],
        },
        "mark_frames": float(np.median([h.last - h.first + 1 for h in marked])),
        "without_rules": hits.f1(loose, marked) | {"lost_by_the_rules": len(lost)},
        "simple_rule": hits.f1(rule, marked),
        "simple_rule_and_rules": hits.f1(
            hits.decode(hits.rule_scores(data.players, REACH, TURN), data.scene), marked
        ),
        "opposite_sides": {
            "found": hits.alternation(found, data.scene),
            "without_rules": hits.alternation(loose, data.scene),
        },
        "points": len(np.unique(data.scene)),
        "minutes": round(len(data.scene) / clock.FPS / 60, 1),
        "found_and_named": 2 * right / (len(found) + len(marked)),
        "strokes": name_quality(kind, named[0]),
    }


def name_quality(kind: np.ndarray, guess: np.ndarray) -> dict:
    from sklearn.metrics import roc_auc_score

    four = kind < 4
    called = guess[four][:, :4].argmax(1)
    areas = {s: float(roc_auc_score(kind == i, guess[:, i])) for i, s in enumerate(STROKES)}
    table = np.zeros((4, 4), int)
    np.add.at(table, (kind[four], called), 1)
    whole = np.zeros((5, 5), int)
    np.add.at(whole, (kind, guess.argmax(1)), 1)
    shares = np.bincount(kind[four], minlength=4)
    return {
        "auc": areas,
        "auc_four": float(np.mean([areas[s] for s in STROKES[:4]])),
        "accuracy_four": float((called == kind[four]).mean()),
        "balanced_four": float(np.mean(np.diag(table) / table.sum(1))),
        "always_the_commonest": float(shares.max() / shares.sum()),
        "accuracy_all": float(np.trace(whole) / whole.sum()),
        "table": whole.tolist(),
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


# --- worse inputs ------------------------------------------------------------------------------


def worse(match: Match, how: str) -> Match:
    """The same match as a worse detector would see it."""
    rng = np.random.default_rng(hits.SEED)
    ball, pose = match.ball.copy(), match.pose.copy()
    if how == "ball_missing_30":
        ball[rng.random(len(ball)) < 0.3] = np.nan
    elif how == "noisy":
        ball += rng.normal(0, 3, ball.shape)
        ball[rng.random(len(ball)) < 0.2] = np.nan
        wrong = rng.random(len(ball)) < 0.03
        ball[wrong] = rng.uniform((300, 100), (1600, 1000), (wrong.sum(), 2))
        pose += rng.normal(0, 5, pose.shape)
    elif how.startswith("ball_gone_at_hits_"):
        half = int(how.rsplit("_", 1)[1]) // 2
        for hit in match.hits:
            middle = (hit.first + hit.last) // 2
            ball[max(0, middle - half) : middle + half + 1] = np.nan
    return replace(match, ball=ball, pose=pose)


def with_worse_inputs(finder, match: Match) -> dict:
    out = {}
    for how in ("ball_missing_30", "noisy", *(f"ball_gone_at_hits_{k}" for k in GONE)):
        data = Prepared.of(worse(match, how))
        found = hits.decode(hits.score(finder, data.rows), data.scene)
        out[how] = hits.f1(found, match.hits)["f1"]
    return out


def run(open_test: bool, simulations: int = 120) -> dict:
    warnings.filterwarnings("ignore", message="X does not have valid feature names")
    women = Prepared.of(labels.load("women"))
    finder, namer, inside, named = learn(women)
    report = {"women": measure(women, inside, named)}
    report["women"]["marks_moved_1s"] = moved_marks(women, inside)
    match = women.match
    if open_test:
        men = Prepared.of(labels.load("men"))
        match, scores = men.match, hits.score(finder, men.rows)
        report["men"] = measure(men, scores, name(men, scores, namer))
        report["men"]["marks_moved_1s"] = moved_marks(men, scores)
        report["men"]["worse_inputs"] = with_worse_inputs(finder, match)
        # The other way round: learn from the men, look at the women.
        back, *_ = learn(men)
        found = hits.decode(hits.score(back, women.rows), women.scene)
        report["swapped"] = hits.f1(found, women.match.hits)
    teacher = women.match, rally.recall(women.match.name)
    report["ball"] = flights.measure(match, rally.recall(match.name), teacher, simulations)
    return report


def save(report: dict, path: Path = DOCS / "evaluation.json") -> None:
    path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n")
