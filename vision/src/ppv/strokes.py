"""What kind of hit it was, from the bodies and the ball around the contact.

One match has few players and most are right-handed, so a model could learn "the ball is on the
right" instead of "the ball is on the racket side". Each example is therefore also shown in a
mirror: left becomes right and the name of the stroke stays the same.
"""

import numpy as np

from .hits import SEED, Contact
from .labels import STROKES
from .signals import STILL

MISSING = -9.0
FIRST = 300  # frames "since the previous hit" for the first hit of a point


def mirror(rows: np.ndarray, names: list[str]) -> np.ndarray:
    """The same moments, seen in a mirror."""
    where = {n: i for i, n in enumerate(names)}
    out = rows.copy()
    for name, column in where.items():
        signal, moment = name.split("@")
        sign = -1.0 if signal.endswith("_x") else 1.0
        out[:, column] = sign * rows[:, where[f"{_other_hand(signal)}@{moment}"]]
    return out


def _other_hand(signal: str) -> str:
    if signal in STILL or signal.startswith("ball_turn"):
        return signal
    parts = ["r" if p == "l" else "l" if p == "r" else p for p in signal.split("_")]
    return "_".join(parts)


def busy_hand(players, scene: np.ndarray) -> np.ndarray:
    """Which hand holds the racket: the one that swings faster during the point. > 0 is right."""
    out = np.zeros((len(scene), len(players)))
    for slot, s in enumerate(players):
        left = np.nan_to_num(np.hypot(s["wrist_l_speed_x"], s["wrist_l_speed_y"]))
        right = np.nan_to_num(np.hypot(s["wrist_r_speed_x"], s["wrist_r_speed_y"]))
        fastest = np.maximum(left, right)
        for number in np.unique(scene):
            here = scene == number
            top = here & (fastest >= np.quantile(fastest[here], 0.93))
            out[here, slot] = np.log((right[top].mean() + 1e-6) / (left[top].mean() + 1e-6))
    return out


def describe(rows, names, since_last, hand) -> np.ndarray:
    """Everything the classifier sees about each contact."""
    where = {n: i for i, n in enumerate(names)}

    def at(signal, k):
        return rows[:, where[f"{signal}@{k:+d}"]]

    extra = [since_last, hand]
    for k in (-3, -1, 0, 1, 3):
        left = at("ball_to_l", k) < at("ball_to_r", k)
        extra += [
            left,
            np.where(left, at("wrist_l_x", k), at("wrist_r_x", k)),
            np.where(left, at("wrist_l_y", k), at("wrist_r_y", k)),
        ]
    heights = np.stack([at("ball_y", k) for k in (-4, -2, 0, 2)], 1)
    extra.append(np.where(np.isnan(heights), np.inf, heights).min(1).clip(max=9))
    for k in (-6, -3, 0, 3, 6):
        apart_x = at("wrist_l_x", k) - at("wrist_r_x", k)
        apart_y = at("wrist_l_y", k) - at("wrist_r_y", k)
        extra.append(np.hypot(apart_x, apart_y))
    return np.nan_to_num(np.c_[rows, np.stack(extra, 1)], nan=MISSING)


def examples(contacts: list[Contact], rows, names, players, scene) -> tuple[np.ndarray, np.ndarray]:
    """The contacts as they were, and in the mirror."""
    frame = np.array([c.frame for c in contacts], int)
    slot = np.array([c.slot for c in contacts], int)
    since = np.full(len(contacts), FIRST, float)
    for i in range(1, len(contacts)):
        if scene[frame[i]] == scene[frame[i - 1]]:
            since[i] = frame[i] - frame[i - 1]
    hand = busy_hand(players, scene)[frame, slot]
    picked = rows[frame, slot]
    plain = describe(picked, names, since, hand)
    flipped = describe(mirror(picked, names), names, since, -hand)
    return plain, flipped


class Strokes:
    """Two different kinds of forest that vote with the same weight."""

    def fit(self, plain, flipped, stroke) -> "Strokes":
        from lightgbm import LGBMClassifier
        from sklearn.ensemble import ExtraTreesClassifier

        kinds = [
            ExtraTreesClassifier(
                500,
                min_samples_leaf=2,
                max_features=0.2,
                class_weight="balanced_subsample",
                random_state=SEED,
                n_jobs=6,
            ),
            LGBMClassifier(
                n_estimators=250,
                learning_rate=0.04,
                num_leaves=15,
                min_child_samples=10,
                colsample_bytree=0.2,
                subsample=0.8,
                subsample_freq=1,
                random_state=SEED,
                deterministic=True,
                force_row_wise=True,
                n_jobs=6,
                verbose=-1,
            ),
        ]
        both = np.r_[plain, flipped]
        self.models = [m.fit(both, np.r_[stroke, stroke]) for m in kinds]
        return self

    def predict(self, plain) -> np.ndarray:
        """Probability of each stroke, in the order of `STROKES`."""
        out = np.zeros((len(plain), len(STROKES)))
        for model in self.models:
            out[:, model.classes_] += model.predict_proba(plain) / len(self.models)
        return out
