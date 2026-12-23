# 0002. Players on the ground first, ball height as an estimate

**Status:** accepted, 2026-12-23

## Context

With one camera, a point in the image is a whole line in space. A low ball that is near and a high ball that is far can fall on the same pixel.

## Decision

The first version places the players, who touch the ground. The ball is placed only at bounces and hits, and the arc between them is computed with physics. The file and the screen mark it as estimated.

## Alternatives

- **Two cameras:** solves it, and nobody films a friendly match like that.
- **Guess the height from the size of the ball:** a few pixels of error become metres.

## Consequences

The arc looks right and may not be exact. No measure of speed is published from the video until its error is known.
