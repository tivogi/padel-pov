"""Where the camera is, worked out from the floor.

A flat calibration (homography) says where on the floor each pixel falls. With two honest
assumptions, square pixels and the optical centre in the middle of the image, that same matrix
also gives the focal length and the position of the camera. Then the height of things stops being
invisible: every pixel becomes a ray in space.
"""

from dataclasses import dataclass

import numpy as np

SIZE = (1920, 1080)


@dataclass(frozen=True)
class Camera:
    focal: float
    rotation: np.ndarray  # world to camera
    position: np.ndarray  # metres, in court coordinates
    centre: tuple[float, float] = (SIZE[0] / 2, SIZE[1] / 2)

    @property
    def intrinsics(self) -> np.ndarray:
        cx, cy = self.centre
        return np.array([[self.focal, 0, cx], [0, self.focal, cy], [0, 0, 1.0]])

    def project(self, points) -> np.ndarray:
        """Metres to pixels. Points behind the camera come out as NaN."""
        points = np.atleast_2d(np.asarray(points, float))
        seen = (points - self.position) @ self.rotation.T
        pixels = seen @ self.intrinsics.T
        depth = np.where(pixels[:, 2:] > 1e-6, pixels[:, 2:], np.nan)
        return pixels[:, :2] / depth

    def rays(self, pixels) -> np.ndarray:
        """Direction in the court of the line of sight of each pixel, with length one."""
        pixels = np.atleast_2d(np.asarray(pixels, float))
        inside = np.linalg.solve(self.intrinsics, np.c_[pixels, np.ones(len(pixels))].T).T
        world = inside @ self.rotation
        return world / np.linalg.norm(world, axis=1, keepdims=True)

    def on_plane(self, pixels, axis: int, value: float) -> np.ndarray:
        """Where the line of sight crosses a wall, the net or a height."""
        rays = self.rays(pixels)
        step = (value - self.position[axis]) / rays[:, axis]
        return self.position + rays * step[:, None]

    def floor_matrix(self) -> np.ndarray:
        """The flat calibration this camera implies, pixels to metres."""
        r, t = self.rotation, -self.rotation @ self.position
        return normalised(np.linalg.inv(self.intrinsics @ np.c_[r[:, 0], r[:, 1], t]))


def normalised(matrix) -> np.ndarray:
    matrix = np.asarray(matrix, float)
    return matrix / matrix[2, 2]


def apply_flat(matrix, points) -> np.ndarray:
    points = np.atleast_2d(np.asarray(points, float))
    out = np.c_[points, np.ones(len(points))] @ np.asarray(matrix, float).T
    return out[:, :2] / out[:, 2:]


def fit_flat(pixels, metres) -> np.ndarray:
    """Flat calibration from marked points, pixels to metres, by normalised DLT."""
    pixels, metres = np.asarray(pixels, float), np.asarray(metres, float)
    if len(pixels) < 4:
        raise ValueError("a flat calibration needs at least four points")
    a, pa = _condition(pixels)
    b, pb = _condition(metres)
    rows = []
    for (x, y), (u, v) in zip(pa, pb, strict=True):
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u])
        rows.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    solution = np.linalg.svd(np.array(rows))
    if solution[1][7] < 1e-9 * solution[1][0]:
        raise ValueError("the points are on one line: they do not fix the court")
    return normalised(np.linalg.inv(b) @ solution[2][-1].reshape(3, 3) @ a)


def fit_flat_robust(pixels, metres, tolerance_m: float = 0.25) -> tuple[np.ndarray, np.ndarray]:
    """The same, surviving badly marked points. Returns the matrix and the points it trusted."""
    pixels, metres = np.asarray(pixels, float), np.asarray(metres, float)
    from itertools import combinations

    best = np.zeros(len(pixels), bool)
    spread = np.inf
    for chosen in combinations(range(len(pixels)), 4):
        try:
            matrix = fit_flat(pixels[list(chosen)], metres[list(chosen)])
        except (ValueError, np.linalg.LinAlgError):
            continue
        error = np.linalg.norm(apply_flat(matrix, pixels) - metres, axis=1)
        good = error < tolerance_m
        if (good.sum(), -error[good].sum()) > (best.sum(), -spread):
            best, spread = good, error[good].sum()
    if best.sum() < 4:
        raise ValueError("fewer than four points agree with each other")
    return fit_flat(pixels[best], metres[best]), best


def _condition(points):
    middle = points.mean(0)
    scale = np.sqrt(2) / np.linalg.norm(points - middle, axis=1).mean()
    matrix = np.array([[scale, 0, -scale * middle[0]], [0, scale, -scale * middle[1]], [0, 0, 1.0]])
    return matrix, (points - middle) * scale


def from_flat(matrix, size=SIZE) -> Camera:
    """Recover the whole camera from its flat calibration (pixels to metres)."""
    cx, cy = size[0] / 2, size[1] / 2
    shift = np.array([[1, 0, -cx], [0, 1, -cy], [0, 0, 1.0]])
    h = shift @ np.linalg.inv(np.asarray(matrix, float))
    h1, h2, _h3 = h.T
    # The two directions of the floor are perpendicular and have the same length.
    # Each fact gives the focal length by itself; solving both together is steadier.
    a = np.array([h1[2] * h2[2], h1[2] ** 2 - h2[2] ** 2])
    b = -np.array(
        [h1[0] * h2[0] + h1[1] * h2[1], h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2]
    )
    squared = (a @ b) / (a @ a)
    if not np.isfinite(squared) or squared <= 0:
        raise ValueError("this calibration does not match a real camera")
    focal = float(np.sqrt(squared))
    bare = np.diag([1 / focal, 1 / focal, 1]) @ h
    scale = 2 / (np.linalg.norm(bare[:, 0]) + np.linalg.norm(bare[:, 1]))
    if scale * bare[2, 2] < 0:
        scale = -scale
    r1, r2, t = (scale * bare).T
    u, _, vt = np.linalg.svd(np.c_[r1, r2, np.cross(r1, r2)])
    rotation = u @ np.diag([1, 1, np.linalg.det(u @ vt)]) @ vt
    position = -rotation.T @ t
    # The court is drawn seen from above, so its axes are left-handed and "up" comes out negative.
    if position[2] < 0:
        position = position * [1, 1, -1]
        rotation = rotation * [1, 1, -1]
    return Camera(focal, rotation, position, (cx, cy))
