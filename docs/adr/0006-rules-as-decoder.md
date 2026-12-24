# 0006. The rules of padel choose the sequence of hits

**Status:** accepted, 2026-12-23

## Context

A model that looks at each moment alone finds almost all the hits, and also finds too many: a player who swings without touching the ball, or the same hit twice.

## Decision

The model gives a probability per player and frame. A search over the whole point then chooses the most likely sequence, where two hits in a row from the same side pay a high price and two hits cannot be closer than a third of a second.

## Alternatives

- **A larger model over longer windows:** it could learn the rule by itself, with many more matches than two.
- **Forbid two hits from one side:** a single missed hit would then break the rest of the point.

## Consequences

It removes more than half of the false hits: precision goes from 0.940 to 0.973 in the men's final. It has a price: 4 real hits of 475 are lost, and 1 of 462 in the women's. The rules are one page of code, tested without any model, and they also decide who hit.
