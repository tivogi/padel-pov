"""The court, in metres. x goes across (0 to 10), y goes along (0 to 20), z goes up."""

import numpy as np

WIDTH = 10.0
LENGTH = 20.0
NET = 10.0
SERVICE = 6.95
NET_CENTRE = 0.88
NET_POST = 0.92
GLASS = 3.0
FENCE = 4.0
BALL = 0.0325  # radius of the ball

# Points of the floor that a camera behind the glass can see and a person can mark.
FLOOR_POINTS = np.array(
    [
        [0, 0],
        [WIDTH, 0],
        [0, NET - SERVICE],
        [WIDTH / 2, NET - SERVICE],
        [WIDTH, NET - SERVICE],
        [0, NET],
        [WIDTH, NET],
        [0, NET + SERVICE],
        [WIDTH / 2, NET + SERVICE],
        [WIDTH, NET + SERVICE],
        [0, LENGTH],
        [WIDTH, LENGTH],
    ],
    dtype=float,
)


def side(y):
    """0 for the far half, 1 for the half next to the camera."""
    return (np.asarray(y) > NET).astype(int)
