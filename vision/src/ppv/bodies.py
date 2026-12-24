"""Bodies in 3D from joints that are only known in the image.

Each joint is somewhere along its line of sight. Where exactly comes from what is known of any
body: bones keep their length, feet touch the floor, knees bend forward, nobody moves in jumps,
and at a hit the racket hand is next to the ball. It is an estimate, and the page says so.
"""

from dataclasses import dataclass
from itertools import pairwise

import numpy as np
from scipy import sparse
from scipy.optimize import least_squares
from scipy.signal import savgol_filter

from .camera import Camera

JOINTS = tuple(
    range(5, 17)
)  # COCO, without the face: shoulders, elbows, wrists, hips, knees, ankles
NAMES = tuple(
    f"{side} {part}"
    for part in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle")
    for side in ("left", "right")
)
L_SHO, R_SHO, L_ELB, R_ELB, L_WRI, R_WRI, L_HIP, R_HIP, L_KNE, R_KNE, L_ANK, R_ANK = range(12)
# Lengths as a share of the height of a person (Drillis and Contini, 1966).
BONES = (
    (L_SHO, L_ELB, 0.186), (R_SHO, R_ELB, 0.186), (L_ELB, L_WRI, 0.146), (R_ELB, R_WRI, 0.146),
    (L_HIP, L_KNE, 0.245), (R_HIP, R_KNE, 0.245), (L_KNE, L_ANK, 0.246), (R_KNE, R_ANK, 0.246),
    (L_SHO, R_SHO, 0.210), (L_HIP, R_HIP, 0.120), (L_SHO, L_HIP, 0.290), (R_SHO, R_HIP, 0.290),
)  # fmt: skip
TALL = 1.76
EYES_OVER_SHOULDERS, EYES_AHEAD = 0.118, 0.05  # also as a share of the height
ANKLE = 0.09  # metres from the floor to the ankle of a foot that is flat on it
LOWEST = 0.05  # metres: no joint is ever below this
STANCE = 0.7  # metres between the two feet along the court, at most
FEET = (15, 16)  # the ankles, in COCO
GRIP = 0.42  # metres from the wrist to the middle of the racket
BONE_SLACK, MOVES, PLANE = 0.03, 0.03, np.r_[np.full(6, 0.4), np.full(6, 0.25)]
LONGEST_HOLE = 10  # frames


@dataclass(frozen=True)
class Body:
    joints: np.ndarray  # frame, 12 joints, (x, y, z)
    eyes: np.ndarray  # frame, (x, y, z)
    height: float
    hand: int  # the wrist that holds the racket


def lift(
    camera: Camera,
    pose: np.ndarray,
    feet: np.ndarray,
    hits: list[tuple[int, np.ndarray]] = (),
) -> Body:
    """`pose` is (frame, 17, 2) in pixels, `feet` (frame, 2) in metres, `hits` (frame, ball)."""
    pixels = steady(pose[:, JOINTS].reshape(len(pose), -1)).reshape(len(pose), 12, 2)
    known = ~(np.isnan(pixels).any((1, 2)) | np.isnan(feet).any(1))
    joints = np.full((len(pose), 12, 3), np.nan)
    eyes = np.full((len(pose), 3), np.nan)
    if known.sum() < 8:
        return Body(joints, eyes, TALL, R_WRI)
    frames = np.flatnonzero(known)
    rays = camera.rays(pixels[known].reshape(-1, 2)).reshape(-1, 12, 3)
    # Every joint starts on the vertical plane that faces the camera through the feet.
    depth = (feet[known][:, None, 1] - camera.position[1]) / rays[..., 1]
    flat = camera.position + rays * depth[..., None]
    height = _height(flat)
    spots = [(int(np.searchsorted(frames, f)), ball) for f, ball in hits if known[f]]
    hand = _racket_hand(flat, spots)
    problem = _Problem(flat, rays, feet[known], frames, height, spots, hand)
    moved = problem.solve()
    solid = _above_floor(flat + rays * moved[..., None], rays)
    joints[known], eyes[known] = solid, _eyes(solid, height)
    eyes = steady(eyes, 15)
    return Body(joints, eyes, height, hand)


def stand(camera: Camera, pose: np.ndarray) -> np.ndarray:
    """Where a player stands, in metres on the floor, from `pose` (frame, 17, 2) in pixels.

    The published positions take the ankles as if they touched the floor. They are a hand above it,
    and to a camera behind the court that looks like standing 24 cm further away on the near side
    and 38 on the far one. So the line of sight is cut at the height of an ankle.
    """
    ankles = pose[:, FEET].reshape(-1, 2)
    known = ~np.isnan(ankles).any(1)
    spots = np.full((len(ankles), 2), np.nan)
    rays = np.full((len(ankles), 3), np.nan)
    if known.any():
        spots[known] = camera.on_plane(ankles[known], axis=2, value=ANKLE)[:, :2]
        rays[known] = camera.rays(ankles[known])
    spots, rays = spots.reshape(-1, 2, 2), rays.reshape(-1, 2, 3)
    # A foot in the air looks further away than it is, so it follows the one that is closer.
    closest = np.fmax(spots[:, 0, 1], spots[:, 1, 1])[:, None]
    back = np.maximum(closest - STANCE - spots[..., 1], 0)
    spots = spots + back[..., None] * rays[..., :2] / rays[..., 1:2]
    seen = ~np.isnan(spots).any(2)
    total = np.where(seen[..., None], spots, 0).sum(1)
    return np.where(seen.any(1)[:, None], total / np.maximum(seen.sum(1), 1)[:, None], np.nan)


def steady(track: np.ndarray, window: int = 7) -> np.ndarray:
    """Takes the tremble out, and crosses short holes in a straight line."""
    out = track.copy()
    known = np.flatnonzero(~np.isnan(track).any(1))
    if len(known) < 2:
        return out
    for a, b in pairwise(known):
        if 1 < b - a <= LONGEST_HOLE:
            share = (np.arange(a + 1, b) - a)[:, None] / (b - a)
            out[a + 1 : b] = track[a] * (1 - share) + track[b] * share
    whole = ~np.isnan(out).any(1)
    edges = np.flatnonzero(np.diff(np.r_[False, whole, False].astype(int)))
    for a, b in zip(edges[::2], edges[1::2], strict=True):
        size = min(window, (b - a) - (1 - (b - a) % 2))
        if size > 3:
            out[a:b] = savgol_filter(out[a:b], size, 2, axis=0)
    return out


def _above_floor(solid: np.ndarray, rays: np.ndarray) -> np.ndarray:
    """What is still under the floor comes up along its line of sight."""
    missing = np.maximum(LOWEST - solid[..., 2], 0)
    return solid + rays * (missing / rays[..., 2])[..., None]


def _height(flat: np.ndarray) -> float:
    """A bone never looks longer than it is, so its longest looks give the height."""
    shares = [
        np.quantile(np.linalg.norm(flat[:, a] - flat[:, b], axis=1), 0.9) / share
        for a, b, share in BONES[4:8] + BONES[10:]
    ]
    return float(np.clip(np.median(shares), 0.9 * TALL, 1.12 * TALL))


def _racket_hand(flat, spots) -> int:
    if not spots:
        return R_WRI
    gaps = [[np.linalg.norm(flat[f, w] - ball) for w in (L_WRI, R_WRI)] for f, ball in spots]
    votes = np.sign(np.diff(np.array(gaps), axis=1)).sum()
    return L_WRI if votes > 0 else R_WRI


def facing(solid: np.ndarray) -> np.ndarray:
    """Where the chest looks, on the floor."""
    across = (solid[..., R_SHO, :2] - solid[..., L_SHO, :2]) + (
        solid[..., R_HIP, :2] - solid[..., L_HIP, :2]
    )
    ahead = np.stack([across[..., 1], -across[..., 0]], -1)
    return ahead / np.maximum(np.linalg.norm(ahead, axis=-1, keepdims=True), 1e-6)


def _eyes(solid: np.ndarray, height: float) -> np.ndarray:
    neck = solid[:, [L_SHO, R_SHO]].mean(1)
    trunk = neck - solid[:, [L_HIP, R_HIP]].mean(1)
    up = trunk / np.linalg.norm(trunk, axis=1, keepdims=True)
    up = up + [0, 0, 1.0]  # people keep the head more upright than the back
    up /= np.linalg.norm(up, axis=1, keepdims=True)
    ahead = np.c_[facing(solid), np.zeros(len(solid))]
    return neck + height * (EYES_OVER_SHOULDERS * up + EYES_AHEAD * ahead)


class _Problem:
    """How far each joint is from the plane, along its line of sight."""

    def __init__(self, flat, rays, feet, frames, height, spots, hand):
        self.flat, self.rays, self.feet, self.frames = flat, rays, feet, frames
        self.height, self.spots, self.hand = height, spots, hand
        self.a, self.b = np.array([b[:2] for b in BONES]).T
        self.length = np.array([b[2] for b in BONES]) * height
        # The front of the body as the image shows it, before knowing any depth.
        way = facing(flat)
        self.front = np.c_[way, np.zeros(len(way))]

    def errors(self, x: np.ndarray) -> np.ndarray:
        return np.concatenate([part.ravel() for part, _ in self._parts(x.reshape(-1, 12))])

    def _parts(self, moved):
        """Each error, and the (frame, joint) pairs it looks at."""
        solid = self.flat + self.rays * moved[..., None]
        count = len(moved)
        f = np.arange(count)
        bones = np.linalg.norm(solid[:, self.a] - solid[:, self.b], axis=2)
        yield (bones - self.length) / BONE_SLACK, (f[:, None], [self.a, self.b])
        yield moved / PLANE, (f[:, None], [np.arange(12)])
        if count > 2:
            turn = solid[2:] - 2 * solid[1:-1] + solid[:-2]
            near = (self.frames[2:] - self.frames[:-2] == 2)[:, None, None]
            yield (
                np.where(near, turn, 0) / MOVES,
                (f[1:-1, None, None], [np.arange(12)[None, :, None]], (-1, 0, 1)),
            )
        # Knees bend forward and elbows back.
        for top, middle, end, way in (
            (L_HIP, L_KNE, L_ANK, 1), (R_HIP, R_KNE, R_ANK, 1),
            (L_SHO, L_ELB, L_WRI, -1), (R_SHO, R_ELB, R_WRI, -1),
        ):  # fmt: skip
            bend = solid[:, middle] - (solid[:, top] + solid[:, end]) / 2
            bent = (bend * self.front).sum(1) * way
            slack = 0.05 if way > 0 else 0.15
            yield np.minimum(bent - 0.02, 0) / slack, (f, [top, middle, end])
        # The lower foot is on the floor or close to it, and no foot goes under.
        ankles = solid[:, [L_ANK, R_ANK], 2]
        yield (ankles.min(1) - ANKLE) / 0.12, (f, [L_ANK, R_ANK])
        yield np.minimum(ankles - ANKLE, 0) / 0.02, (f[:, None], [np.array([L_ANK, R_ANK])])
        middle = solid[:, [L_ANK, R_ANK], :2].mean(1)
        yield (middle - self.feet) / 0.15, (f[:, None], [L_ANK, R_ANK])
        # The back leans, but a person does not fall.
        lean = solid[:, [L_SHO, R_SHO], :2].mean(1) - solid[:, [L_HIP, R_HIP], :2].mean(1)
        yield lean / 0.25, (f[:, None], [L_SHO, R_SHO, L_HIP, R_HIP])
        for frame, ball in self.spots:
            reach = np.linalg.norm(solid[frame, self.hand] - ball)
            yield np.array([(reach - GRIP) / 0.05]), (np.array([frame]), [self.hand])

    def _pattern(self):
        moved = np.zeros((len(self.flat), 12))
        rows, columns, at = [], [], 0
        for part, (frame, joints, *shifts) in self._parts(moved):
            index = np.arange(part.size).reshape(part.shape)
            for joint in joints:
                for shift in shifts[0] if shifts else (0,):
                    where = np.broadcast_to((frame + shift) * 12 + joint, part.shape)
                    rows.append((at + index).ravel())
                    columns.append(where.ravel())
            at += part.size
        ones = np.ones(sum(len(r) for r in rows))
        shape = (at, moved.size)
        return sparse.csr_matrix((ones, (np.concatenate(rows), np.concatenate(columns))), shape)

    def solve(self) -> np.ndarray:
        # Depth is born flat, where a bone does not know which way to grow: a push helps.
        start = np.zeros((len(self.flat), 12))
        start[:, [L_KNE, R_KNE]] = 0.05 * np.sign((self.rays[:, :1] * self.front[:, None]).sum(-1))
        found = least_squares(
            self.errors,
            start.ravel(),
            jac_sparsity=self._pattern(),
            loss="soft_l1",
            method="trf",
            max_nfev=60,
            xtol=1e-4,
            ftol=1e-4,
        )
        return found.x.reshape(-1, 12)
