"""The camera of the match, fixed with points of known height.

The published calibration only knows the floor, and height is what the ball needs. These points
were marked by hand on one frame: the end of each service line, the corners of the court, the net,
and the top edges of glass (3 m) and fence (4 m).
"""

import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

from .camera import SIZE, Camera, from_flat

# name: (metres in the court, pixels in the image)
MARKS = {
    "near service line": ((5, 16.95, 0), (961, 783.5)),
    "far service line": ((5, 3.05, 0), (960, 370)),
    "far left corner": ((0, 0, 0), (593, 318)),
    "far right corner": ((10, 0, 0), (1336, 317)),
    "net at the centre": ((5, 10, 0.88), (960, 444.5)),
    "near left glass": ((0, 20, 3), (169, 529)),
    "near right glass": ((10, 20, 3), (1763, 527)),
    "near left fence": ((0, 20, 4), (149, 366.5)),
    "near right fence": ((10, 20, 4), (1782, 360)),
    "near left step": ((0, 18, 4), (228, 303)),
    "near right step": ((10, 18, 4), (1703, 297)),
    "far left fence": ((0, 0, 4), (580, 14)),
    "far right fence": ((10, 0, 4), (1349, 9)),
    "far left step": ((0, 2, 4), (554, 30)),
    "far right step": ((10, 2, 4), (1373, 26)),
}
FLIP = np.diag([1.0, 1.0, -1.0])


def marks() -> tuple[np.ndarray, np.ndarray]:
    metres, pixels = zip(*MARKS.values(), strict=True)
    return np.array(metres, float), np.array(pixels, float)


def fit(metres: np.ndarray, pixels: np.ndarray, start: Camera) -> Camera:
    """Camera that best explains points at any height, tolerating a badly marked one."""

    def build(values) -> Camera:
        rotation = Rotation.from_rotvec(values[1:4]).as_matrix() @ FLIP
        return Camera(values[0], rotation, values[4:7], (SIZE[0] / 2, SIZE[1] / 2))

    def miss(values):
        return np.nan_to_num(build(values).project(metres) - pixels, nan=1e4).ravel()

    first = np.r_[
        start.focal, Rotation.from_matrix(start.rotation @ FLIP).as_rotvec(), start.position
    ]
    scale = np.r_[1000, 0.1, 0.1, 0.1, 5, 5, 5]
    return build(least_squares(miss, first, x_scale=scale, loss="soft_l1", f_scale=3).x)


def match_camera(flat: np.ndarray) -> Camera:
    return fit(*marks(), from_flat(flat))


def left_out_error(flat: np.ndarray) -> np.ndarray:
    """Pixels of error at each mark when the camera is fixed without it."""
    metres, pixels = marks()
    start = from_flat(flat)
    errors = []
    for k in range(len(metres)):
        others = np.arange(len(metres)) != k
        camera = fit(metres[others], pixels[others], start)
        errors.append(np.linalg.norm(camera.project(metres[k]) - pixels[k]))
    return np.array(errors)
