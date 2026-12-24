# 0011. The error of the ball is measured in the real match, at its bounces

**Status:** accepted, 2026-12-24

## Context

Nobody recorded where the ball was. The error was only measured in simulation, and twice the simulator turned out to be kinder than reality. A number that depends on a simulator written by the same hands convinces nobody.

## Decision

A ball on the floor has a known height, so its mark in the image gives its place in metres. The marks around each bounce are covered, seven frames each, the whole point is solved without them, and the distance to that place is the error. A bounce counts only if the image shows a clear turn.

The simulator stays for the rest of the path and got harder: serves, lobs, smashes, bounces with spin, the holes of real points, and hits that are lost, invented, late or badly named as often as the detector does it.

## Alternatives

- **Error in pixels:** it says nothing about depth, which is what one camera gets wrong.
- **Only the simulator:** cheaper, and it had already failed twice.
- **Film with several cameras:** the right answer, with a court and four people.

## Consequences

13 cm in 115 bounces of the men's final, against 78 for straight lines. It is not perfect truth: the solver itself says that the ball was on the floor, and the place read from the marks is 8 cm off in simulation. And it only speaks of the floor. High in the air there is still nothing but simulation.
