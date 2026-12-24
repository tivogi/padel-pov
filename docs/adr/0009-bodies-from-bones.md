# 0009. Bodies get their depth from the length of the bones

**Status:** accepted, 2026-12-23

## Context

From the eyes of a player the others are near, and flat figures break the scene. The data has joints in the image, without depth.

## Decision

Each joint is somewhere on its line of sight. One least squares problem per player finds where: bones of fixed length, feet on the floor, knees that bend forward, smooth movement, and the racket hand next to the ball at each hit. The page puts one modelled body on those joints. The body is built by a script from published proportions, so it is nobody in particular.

Where a player stands was first worked out as if ankles touched the floor. A review measured it: 24 to 38 cm of error. Since 2026-12-24 it is where the line of sight crosses the height of an ankle, and no joint goes under the floor.

## Alternatives

- **A network that lifts joints to 3D:** good ones are published with weights that do not allow this use, and they were trained on everyday poses.
- **A parametric body such as SMPL:** its licence is for research only.
- **Sticks:** honest, and used from the stand, where that is what the camera saw.

## Consequences

Small and explainable. When an arm points at the camera its depth is weak, and a pose can look stiff. Hands, feet and faces are not in the data: they are drawn, not measured.
