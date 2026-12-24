"""When somebody hits the ball, and who.

Two parts. A model looks at each player around each frame and says how much it looks like a hit.
Then the rules of padel choose the sequence: after a hit the ball must cross the net, so the next
hit belongs to the other side. The rules know nothing about the images and fix what the model
cannot know.
"""

import itertools
from dataclasses import dataclass

import numpy as np

from .labels import Hit

SEED = 7
CONTACT = 2  # frames around the contact that count as the same hit when learning
CARE = 3  # frames around a marked hit where nothing is taught
SLACK = 3  # frames outside a marked hit where a finding still counts, as the protocol says


@dataclass(frozen=True)
class Rules:
    """How the sequence is chosen. Set with the women's final only."""

    doubt: float = 0.7  # probability a frame needs before it is worth calling it a hit
    same_side: float = 6.0  # price, in log odds, of two hits in a row from one side
    apart: int = 8  # frames between two hits


@dataclass(frozen=True)
class Contact:
    frame: int
    slot: int


def guess_contacts(hits, players) -> list[Contact]:
    """People marked when, not who. First guess: the hand that gets closest to the ball."""
    near = np.stack([s["ball_to_hand"] for s in players], 1)
    speed = np.stack(
        [
            np.fmax(
                np.hypot(s["wrist_l_speed_x"], s["wrist_l_speed_y"]),
                np.hypot(s["wrist_r_speed_x"], s["wrist_r_speed_y"]),
            )
            for s in players
        ],
        1,
    )
    found = []
    for hit in hits:
        part = near[hit.first : hit.last + 1]
        if np.isnan(part).all():
            part = -speed[hit.first : hit.last + 1]
        frame, slot = np.unravel_index(np.nanargmin(part), part.shape)
        found.append(Contact(hit.first + int(frame), int(slot)))
    return found


def refine_contacts(hits, scores: np.ndarray) -> list[Contact]:
    """Second guess: inside each marked hit, the player and moment a model finds most likely."""
    found = []
    for hit in hits:
        part = scores[hit.first : hit.last + 1]
        frame, slot = np.unravel_index(part.argmax(), part.shape)
        found.append(Contact(hit.first + int(frame), int(slot)))
    return found


def targets(hits, contacts, frames: int, slots: int = 4) -> tuple[np.ndarray, np.ndarray]:
    """What to teach: 1 at the contact, 0 far from any hit, and silence in between."""
    truth = np.zeros((frames, slots), bool)
    taught = np.ones((frames, slots), bool)
    for hit in hits:
        taught[max(0, hit.first - CARE) : hit.last + CARE + 1] = False
    for contact in contacts:
        around = slice(max(0, contact.frame - CONTACT), contact.frame + CONTACT + 1)
        truth[around, contact.slot] = True
        taught[around] = True
    return truth, taught


def new_model(trees: int = 300):
    from lightgbm import LGBMClassifier

    return LGBMClassifier(
        n_estimators=trees,
        learning_rate=0.05,
        num_leaves=31,
        min_child_samples=40,
        subsample=0.7,
        subsample_freq=1,
        colsample_bytree=0.3,
        scale_pos_weight=3,
        random_state=SEED,
        deterministic=True,
        force_row_wise=True,
        n_jobs=6,
        verbose=-1,
    )


def learn(rows: np.ndarray, truth: np.ndarray, taught: np.ndarray):
    return new_model().fit(rows[taught], truth[taught])


def score(model, rows: np.ndarray) -> np.ndarray:
    """Probability of a hit per frame and player, averaged over three frames."""
    frames, slots, columns = rows.shape
    raw = model.predict_proba(rows.reshape(-1, columns))[:, 1].reshape(frames, slots)
    padded = np.pad(raw, ((1, 1), (0, 0)))
    return (padded[:-2] + padded[1:-1] + padded[2:]) / 3


def decode(scores: np.ndarray, scene: np.ndarray, rules: Rules = Rules()) -> list[Contact]:
    """The most likely sequence of hits in each scene, by dynamic programming."""
    safe = np.clip(scores, 1e-4, 1 - 1e-4)
    gain = np.log(safe / (1 - safe)) - np.log(rules.doubt / (1 - rules.doubt))
    found: list[Contact] = []
    for number in np.unique(scene):
        frames = np.flatnonzero(scene == number)
        found += [Contact(int(frames[t]), slot) for t, slot in _best_chain(gain[frames], rules)]
    return found


def _best_chain(gain: np.ndarray, rules: Rules) -> list[tuple[int, int]]:
    halves = np.stack([gain[:, :2].max(1), gain[:, 2:].max(1)], 1).tolist()
    # until[t][side]: the best chain that ends with a hit from `side` at frame t or before.
    until: list[list[tuple[float, int]]] = []
    previous: list[list[tuple[int, int] | None]] = []
    for t, here in enumerate(halves):
        ends, links = [], []
        for side in (0, 1):
            total, link = here[side], None
            if t > rules.apart:
                for other in (0, 1):
                    worth, at = until[t - rules.apart - 1][other]
                    worth -= rules.same_side if other == side else 0.0
                    if worth > 0 and here[side] + worth > total:
                        total, link = here[side] + worth, (at, other)
            links.append(link)
            best = (total, t)
            ends.append(max(best, until[-1][side], key=lambda c: c[0]) if t else best)
        until.append(ends)
        previous.append(links)
    if not until:
        return []
    side = 0 if until[-1][0][0] >= until[-1][1][0] else 1
    worth, t = until[-1][side]
    chain: list[tuple[int, int]] = []
    if worth <= 0:
        return chain
    step: tuple[int, int] | None = (t, side)
    while step:
        t, side = step
        pair = gain[t, 2 * side : 2 * side + 2]
        chain.append((t, 2 * side + int(pair.argmax())))
        step = previous[t][side]
    return chain[::-1]


def simple_rule(players, scene: np.ndarray, reach: float, turn: float) -> list[Contact]:
    """The baseline: the ball is next to a hand and changes direction sharply."""
    near = np.stack([s["ball_to_hand"] for s in players], 1)
    bend = np.stack([s["ball_turns"] for s in players], 1)
    fits = (near < reach) & (bend > turn)
    worth = np.where(fits, bend, 0.0)
    found: list[Contact] = []
    top = worth.max(1)
    for frame in np.argsort(-top, kind="stable"):
        if top[frame] <= 0:
            break
        if all(abs(frame - c.frame) > 12 for c in found):
            found.append(Contact(int(frame), int(worth[frame].argmax())))
    return sorted(found, key=lambda c: c.frame)


def rule_scores(players, reach: float, turn: float) -> np.ndarray:
    """The same baseline as a score, so that the rules of padel can choose among its findings."""
    near = np.stack([s["ball_to_hand"] for s in players], 1)
    bend = np.stack([s["ball_turns"] for s in players], 1)
    return np.where((near < reach) & (bend > turn), 0.75 + 0.2 * np.tanh(bend), 0.0)


def pair_up(found: list[Contact], hits, slack: int = SLACK) -> tuple[dict[int, int], list[int]]:
    """Matches each finding with one marked hit. A second finding in the same hit is an error."""
    matched: dict[int, int] = {}
    extra = []
    for index, contact in enumerate(found):
        options = [
            j
            for j, hit in enumerate(hits)
            if j not in matched and hit.first - slack <= contact.frame <= hit.last + slack
        ]
        if options:
            middle = [abs(contact.frame - (hits[j].first + hits[j].last) / 2) for j in options]
            matched[options[int(np.argmin(middle))]] = index
        else:
            extra.append(index)
    return matched, extra


def f1(found: list[Contact], hits: tuple[Hit, ...], slack: int = SLACK) -> dict[str, float]:
    matched, _ = pair_up(found, hits, slack)
    good = len(matched)
    precision, recall = good / max(1, len(found)), good / max(1, len(hits))
    total = precision + recall
    return {
        "f1": 2 * precision * recall / total if total else 0.0,
        "precision": precision,
        "recall": recall,
        "found": len(found),
        "marked": len(hits),
    }


def alternation(found: list[Contact], scene: np.ndarray) -> float:
    """Share of consecutive hits that come from opposite sides, as the rules demand."""
    pairs = [
        (a.slot // 2) != (b.slot // 2)
        for a, b in itertools.pairwise(found)
        if scene[a.frame] == scene[b.frame]
    ]
    return float(np.mean(pairs)) if pairs else float("nan")
