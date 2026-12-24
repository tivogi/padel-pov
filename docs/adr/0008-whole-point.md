# 0008. All the shots of a point are solved together

**Status:** accepted, 2026-12-23. Builds on [0007](0007-ball-from-physics.md).

## Context

An outside review measured what the first solver hid: two shots that meet at a hit ended and began a metre apart. The code blended the gap and the drawing looked fine. One camera sees direction much better than depth, so each shot alone chooses its own depth.

## Decision

A racket hits one ball in one place. All the shots of a point are one chain: each leaves from where the last one arrived, goes over the net and lands on the side of whoever hits next. The moment of each hit can move a few hundredths of a second. The chain starts from the shots of 0007 and improves by least squares, with real air and a small push for spin.

## Alternatives

- **Keep the blend:** pretty, and false.
- **Fix the height of each stroke** (a smash is high, a volley low): simple. It was measured as a rival and places the ball further from the player who hits.

## Consequences

In simulation the typical error halves, from 33 to 16 cm, and one in ten goes from 141 to 86. In real points the gap is gone and the shots under the net fall from 10% to 0.7%. A wrong hit now damages its neighbours too, because they are tied to it.
