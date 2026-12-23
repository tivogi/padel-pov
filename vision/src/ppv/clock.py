"""The real clock of the footage.

The labels say 30 frames per second, but the match was filmed at 25: one frame in six is the
previous one again. Nobody would notice by eye. With physics it is obvious, because the ball stops
in the air five times per second. This finds the repeated frames so they can be left out.
"""

import itertools

import numpy as np

STORED_FPS = 30.0
FPS = 25.0
CYCLE = 6
# The repeated frame moves less than this share of what its neighbours move.
STILL = 0.5


def repeated(ball: np.ndarray, pose: np.ndarray, cut: np.ndarray) -> np.ndarray:
    """True for every frame that only repeats the one before.

    The repetition keeps its place in the cycle until the video is edited, so each scene is
    decided as a whole, and a scene without a clear answer loses nothing.
    """
    step = np.full(len(ball), np.nan)
    step[1:] = np.linalg.norm(np.diff(ball, axis=0), axis=1)
    around = np.full(len(ball), np.nan)
    around[1:-1] = (step[:-2] + step[2:]) / 2
    ratio = np.where(around > 5, step / np.maximum(around, 1e-9), np.nan)

    body = np.full(len(ball), np.nan)
    moves = np.abs(np.diff(pose.reshape(len(pose), -1), axis=0))
    known = ~np.isnan(moves)
    body[1:] = np.where(known, moves, 0).sum(1) / np.maximum(known.sum(1), 1)
    near = np.full(len(ball), np.nan)
    near[1:-1] = (body[:-2] + body[2:]) / 2
    body_ratio = body / np.maximum(near, 1e-9)

    out = np.zeros(len(ball), bool)
    starts = [*np.flatnonzero(cut), len(ball)]
    for first, last in itertools.pairwise(starts):
        frames = np.arange(first + 1, last)
        votes = []
        for place in range(CYCLE):
            here = frames[frames % CYCLE == place]
            seen = ratio[here][~np.isnan(ratio[here])]
            if len(seen) < 3:
                seen = body_ratio[here][~np.isnan(body_ratio[here])]
            votes.append(np.median(seen) if len(seen) else np.nan)
        if np.isnan(votes).any():
            continue
        best = int(np.argmin(votes))
        if votes[best] < STILL:
            out[frames[frames % CYCLE == best]] = True
    return out
