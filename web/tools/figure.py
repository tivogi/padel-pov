# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy>=2", "scikit-image>=0.25"]
# ///
"""Models the player: one smooth body, made of rounded volumes that melt into each other.

    uv run tools/figure.py

Writes public/figure.bin and public/figure.json. Nothing is downloaded and nobody is copied: the
proportions are the ones of Drillis and Contini (1966). One unit is the height of the person.
The figure stands with the arms open, looks towards +z, and its left is +x.
"""

import json
from pathlib import Path

import numpy as np
from skimage.measure import marching_cubes

OUT = Path(__file__).resolve().parents[1] / "public"

# --- skeleton at rest ---------------------------------------------------------------------------
HIP, KNEE, ANKLE = 0.53, 0.285, 0.045
SHOULDER, NECK, HEAD = 0.818, 0.835, 0.93
ARM = np.array([np.sin(np.radians(48)), -np.cos(np.radians(48)), 0.0])


def side(s: int) -> dict[str, np.ndarray]:
    shoulder = np.array([s * 0.105, SHOULDER, 0.0])
    arm = ARM * [s, 1, 1]
    elbow = shoulder + 0.186 * arm
    wrist = elbow + 0.146 * arm
    hip = np.array([s * 0.06, HIP, 0.0])
    knee = np.array([s * 0.068, KNEE, 0.004])
    ankle = np.array([s * 0.072, ANKLE, -0.004])
    return {
        "shoulder": shoulder, "elbow": elbow, "wrist": wrist, "fingers": wrist + 0.09 * arm,
        "hip": hip, "knee": knee, "ankle": ankle, "toe": np.array([s * 0.082, 0.02, 0.095]),
    }  # fmt: skip


L, R = side(1), side(-1)
BONES: list[tuple[str, np.ndarray, np.ndarray]] = [
    ("pelvis", np.array([0, HIP, 0.0]), np.array([0, 0.64, 0.0])),
    ("chest", np.array([0, 0.64, 0.0]), np.array([0, NECK, 0.0])),
    ("head", np.array([0, NECK, 0.0]), np.array([0, 1.0, 0.0])),
]
for tag, s in (("left", L), ("right", R)):
    BONES += [
        (f"{tag} upper arm", s["shoulder"], s["elbow"]),
        (f"{tag} forearm", s["elbow"], s["wrist"]),
        (f"{tag} hand", s["wrist"], s["fingers"]),
        (f"{tag} thigh", s["hip"], s["knee"]),
        (f"{tag} shin", s["knee"], s["ankle"]),
        (f"{tag} foot", s["ankle"], s["toe"]),
    ]
INDEX = {name: i for i, (name, *_) in enumerate(BONES)}
TOUCHING = {
    "pelvis": ["chest", "left thigh", "right thigh"],
    "chest": ["pelvis", "head", "left upper arm", "right upper arm"],
    "head": ["chest"],
}
for tag in ("left", "right"):
    chain = [f"{tag} upper arm", f"{tag} forearm", f"{tag} hand"]
    TOUCHING |= {chain[0]: ["chest", chain[1]], chain[1]: [chain[0], chain[2]], chain[2]: [chain[1]]}
    chain = [f"{tag} thigh", f"{tag} shin", f"{tag} foot"]
    TOUCHING |= {chain[0]: ["pelvis", chain[1]], chain[1]: [chain[0], chain[2]], chain[2]: [chain[1]]}


# --- volumes: distance from each point to the surface -------------------------------------------
def cone(p, a, b, ra, rb):
    """A limb: a rounded cone from a to b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    axis = b - a
    t = np.clip(((p - a) @ axis) / (axis @ axis), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * axis, axis=-1) - (ra + (rb - ra) * t)


def egg(p, centre, radii):
    q = (p - np.asarray(centre, float)) / radii
    k = np.linalg.norm(q, axis=-1)
    g = np.linalg.norm(q / radii, axis=-1)
    return k * (k - 1) / np.maximum(g, 1e-9)


def melt(parts, k):
    """Union without a crease: `k` is how much the volumes flow into each other."""
    out = parts[0]
    for part in parts[1:]:
        h = np.clip(0.5 + 0.5 * (part - out) / k, 0, 1)
        out = part * (1 - h) + out * h - k * h * (1 - h)
    return out


def along(a, b, t):
    return np.asarray(a) + (np.asarray(b) - np.asarray(a)) * t


def skin(p):
    parts = [
        melt([
            cone(p, [0, 0.80, -0.008], [0, 0.88, 0.004], 0.034, 0.029),
            egg(p, [0, 0.938, 0.006], [0.043, 0.062, 0.051]),
            egg(p, [0, 0.905, 0.022], [0.031, 0.034, 0.034]),
        ], 0.022),
    ]  # fmt: skip
    for s in (L, R):
        arm = [
            cone(p, s["shoulder"], along(s["shoulder"], s["elbow"], 0.45), 0.034, 0.030),
            cone(p, along(s["shoulder"], s["elbow"], 0.45), s["elbow"], 0.029, 0.022),
            cone(p, s["elbow"], along(s["elbow"], s["wrist"], 0.3), 0.023, 0.0255),
            cone(p, along(s["elbow"], s["wrist"], 0.3), s["wrist"], 0.0245, 0.0155),
            egg(p, along(s["wrist"], s["fingers"], 0.5), [0.019, 0.034, 0.024]),
        ]
        leg = [
            cone(p, s["hip"], along(s["hip"], s["knee"], 0.6), 0.058, 0.045),
            cone(p, along(s["hip"], s["knee"], 0.6), s["knee"], 0.044, 0.034),
            egg(p, s["knee"] + [0, 0.004, 0.008], [0.031, 0.036, 0.031]),
            cone(p, s["knee"], along(s["knee"], s["ankle"], 0.33) - [0, 0, 0.012], 0.031, 0.037),
            cone(p, along(s["knee"], s["ankle"], 0.33) - [0, 0, 0.012], s["ankle"], 0.036, 0.0185),
        ]
        parts += [melt(arm, 0.014), melt(leg, 0.018)]
    return np.min(parts, axis=0)


def shirt(p):
    body = melt([
        egg(p, [0, 0.752, 0.0], [0.108, 0.098, 0.068]),
        egg(p, [0, 0.66, 0.002], [0.090, 0.115, 0.062]),
        egg(p, [0, 0.562, 0.0], [0.114, 0.092, 0.086]),
        cone(p, [0.098, 0.808, -0.004], [-0.098, 0.808, -0.004], 0.038, 0.038),
    ], 0.045)  # fmt: skip
    body = np.maximum(body, 0.522 - p[..., 1] + 0.012 * np.cos(p[..., 2] * 22))
    sleeves = []
    for s in (L, R):
        end = along(s["shoulder"], s["elbow"], 0.62)
        axis = (s["elbow"] - s["shoulder"]) / np.linalg.norm(s["elbow"] - s["shoulder"])
        sleeve = cone(p, s["shoulder"], along(s["shoulder"], s["elbow"], 0.7), 0.042, 0.043)
        sleeves.append(np.maximum(sleeve, (p - end) @ axis))
    whole = melt([body, *sleeves], 0.03)
    # The collar leaves the neck out.
    return np.maximum(whole, -cone(p, [0, 0.83, 0.012], [0, 0.95, 0.03], 0.037, 0.05))


def shorts(p):
    parts = [egg(p, [0, 0.535, 0.0], [0.103, 0.06, 0.073])]
    for s in (L, R):
        end = along(s["hip"], s["knee"], 0.60)
        leg = cone(p, s["hip"], along(s["hip"], s["knee"], 0.72), 0.063, 0.063)
        parts.append(np.maximum(leg, end[1] - p[..., 1] - 0.10 * (p[..., 0] - end[0]) * np.sign(end[0])))
    return melt(parts, 0.02)


def shoes(p):
    parts = []
    for s in (L, R):
        heel = s["ankle"] + [0, -0.017, -0.014]
        shoe = melt([
            cone(p, heel, s["toe"] + [0, 0.004, -0.016], 0.026, 0.0235),
            cone(p, s["ankle"] + [0, 0.012, 0.0], along(heel, s["toe"], 0.5), 0.024, 0.022),
        ], 0.016)  # fmt: skip
        parts.append(np.maximum(shoe, 0.0 - p[..., 1]))
        sock = cone(p, s["ankle"], s["ankle"] + [0, 0.045, 0.002], 0.0225, 0.0245)
        parts.append(np.maximum(sock, p[..., 1] - s["ankle"][1] - 0.045))
    return np.min(parts, axis=0)


def short_hair(p):
    cap = egg(p, [0, 0.948, -0.004], [0.049, 0.062, 0.057])
    face = np.maximum(0.955 + 0.10 * (p[..., 2] - 0.02) - p[..., 1], p[..., 2] + 0.018)
    front = 0.957 - p[..., 1] + 0.35 * (p[..., 2] - 0.03)
    back = 0.905 - p[..., 1]
    return np.maximum(cap, np.minimum(np.maximum(front, -face), np.maximum(back, p[..., 2] + 0.012)))


def long_hair(p):
    tail = melt([
        cone(p, [0, 0.965, -0.055], [0, 0.93, -0.092], 0.014, 0.021),
        cone(p, [0, 0.93, -0.092], [0, 0.835, -0.088], 0.021, 0.007),
    ], 0.012)  # fmt: skip
    return melt([short_hair(p), tail], 0.01)


def cap(p):
    dome = np.maximum(egg(p, [0, 0.950, -0.001], [0.0505, 0.062, 0.0595]), 0.957 - p[..., 1])
    peak = np.maximum(
        egg(p, [0, 0.957, 0.048], [0.041, 0.0055, 0.056]), 0.028 - p[..., 2]
    )
    return np.minimum(dome, peak)


def hair_under_cap(p):
    return np.maximum(short_hair(p), p[..., 1] - 0.954)


# What nobody can see is left out: a hidden surface so close to the one on top would show through it
# as soon as the body bends.
UNDER = {
    "skin": (shirt, shorts, shoes, short_hair), "shorts": (shirt,), "hair under": (cap,),
}  # fmt: skip
DEEP = 0.003

PARTS = {
    "skin": (skin, 0.0072), "shirt": (shirt, 0.0085), "shorts": (shorts, 0.0085),
    "shoes": (shoes, 0.0062), "hair short": (short_hair, 0.0055),
    "hair long": (long_hair, 0.0055), "hair under": (hair_under_cap, 0.0055), "cap": (cap, 0.0045),
}  # fmt: skip


def surface(shape, step):
    low = np.array([-0.48, -0.015, -0.13])
    high = np.array([0.48, 1.03, 0.16])
    grid = np.stack(np.meshgrid(*[np.arange(a, b, step) for a, b in zip(low, high)], indexing="ij"), -1)
    values = np.concatenate([shape(block) for block in np.array_split(grid, 24)])
    points, faces, *_ = marching_cubes(values, 0.0)
    points = points * step + low
    e = 5e-4
    slope = [shape(points + e * d) - shape(points - e * d) for d in np.eye(3)]
    normals = np.stack(slope, 1)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
    # Triangles must look outwards.
    a, b, c = (points[faces[:, i]] for i in range(3))
    if (np.cross(b - a, c - a) * normals[faces[:, 0]]).sum() < 0:
        faces = faces[:, ::-1]
    return points, normals, faces


def in_sight(points, normals, faces, covers):
    hidden = np.min([cover(points) for cover in covers], axis=0) < -DEEP
    faces = faces[~hidden[faces].all(1)]
    used, faces = np.unique(faces, return_inverse=True)
    return points[used], normals[used], faces.reshape(-1, 3)


def weights(p, part):
    """Which bones each point follows: the nearest one and the ones it touches."""
    gap = np.stack([
        cone(p, a, b, r, r) for (_, a, b), r in zip(BONES, thickness(), strict=True)
    ], 1)  # fmt: skip
    if part.startswith(("hair", "cap")):
        gap[:, INDEX["head"]] = -1
    nearest = gap.argmin(1)
    allowed = np.eye(len(BONES), dtype=bool)
    for name, others in TOUCHING.items():
        allowed[INDEX[name], [INDEX[o] for o in others]] = True
    pull = np.where(allowed[nearest], np.exp(-(gap - gap.min(1, keepdims=True)) / 0.013), 0)
    # The back bends little by little.
    trunk = [INDEX["pelvis"], INDEX["chest"]]
    share = pull[:, trunk].sum(1)
    up = np.clip((p[:, 1] - 0.56) / 0.16, 0, 1)
    up = up * up * (3 - 2 * up)
    pull[:, trunk[0]], pull[:, trunk[1]] = share * (1 - up), share * up
    top = np.argsort(-pull, 1)[:, :4]
    value = np.take_along_axis(pull, top, 1)
    return top.astype(np.uint8), value / value.sum(1, keepdims=True)


def in_bytes(value):
    """Shares as whole numbers that add up to exactly 255.

    If they added up to 254, a player ten metres from the net would have points four centimetres off.
    """
    exact = value * 255
    whole = np.floor(exact)
    missing = (255 - whole.sum(1)).astype(int)
    order = np.argsort(np.argsort(-(exact - whole), 1), 1)
    whole += order < missing[:, None]
    assert (whole.sum(1) == 255).all()
    return whole.astype("u1")


def thickness():
    sizes = {"pelvis": 0.085, "chest": 0.09, "head": 0.045, "arm": 0.032, "forearm": 0.024,
             "hand": 0.02, "thigh": 0.052, "shin": 0.033, "foot": 0.026}  # fmt: skip
    return [sizes[name.split()[-1]] for name, *_ in BONES]


def main() -> None:
    blocks, parts, at = [], {}, 0
    for name, (shape, step) in PARTS.items():
        points, normals, faces = surface(shape, step)
        if name in UNDER:
            points, normals, faces = in_sight(points, normals, faces, UNDER[name])
        bones, value = weights(points, name)
        arrays = [
            points.astype("<f4"), np.round(normals * 127).astype("i1"), bones,
            in_bytes(value), faces.astype("<u2"),
        ]  # fmt: skip
        assert len(points) < 65536
        offsets = []
        for array in arrays:
            raw = array.tobytes()
            raw += b"\0" * (-len(raw) % 4)
            offsets.append(at)
            blocks.append(raw)
            at += len(raw)
        parts[name] = {"points": len(points), "faces": len(faces), "at": offsets}
        print(f"{name:12} {len(points):6} points {len(faces):6} faces")
    OUT.mkdir(exist_ok=True)
    (OUT / "figure.bin").write_bytes(b"".join(blocks))
    skeleton = [
        {"name": n, "from": np.round(a, 4).tolist(), "to": np.round(b, 4).tolist()}
        for n, a, b in BONES
    ]
    text = json.dumps({"bones": skeleton, "parts": parts}, indent=1)
    (OUT / "figure.json").write_text(text + "\n", encoding="utf-8", newline="\n")
    print(f"{at / 1024:.0f} KB")


if __name__ == "__main__":
    main()
