# 0007. The ball is solved as a linear problem for each sequence of bounces

**Status:** accepted, 2026-12-23. Details [0002](0002-players-first.md). Now it is only the first step of [0008](0008-whole-point.md).

## Context

One camera gives a line of sight per frame. Many curves in space pass through those lines, but only one falls like a ball.

## Decision

With the bounces fixed, position and speed appear only multiplied by known numbers, so the best flight comes from a linear system with an exact answer. The rules allow few sequences of bounces between two hits, so all of them are solved and the one that explains the pixels wins. Each extra bounce has to pay for itself.

Air is not linear. It is added using the speed of the previous round, three times.

## Alternatives

- **A general optimizer over the whole flight:** slower, and it stops in wrong answers when there is a bounce.
- **A network that learns height:** it needs footage with real heights, and there is none for padel.

## Consequences

Each shot takes about a second and explains itself: these bounces, this error. Short flat shots are still ambiguous, so the place of the player who hits is used as a hint. Spin is ignored.
