# How this is measured

Written and committed before opening the test. The commit history shows the order.

## Data

[PadelTracker100](https://doi.org/10.5281/zenodo.17020011) (CC BY 4.0): two finals of the 2022 World Padel Tour in Barcelona, with bodies, ball, positions on the court and hits marked by people. No video is used or stored.

- **Women's final:** for learning and for every decision.
- **Men's final:** the closed test. Other players, other style, another match. It is opened once, with `ppv evaluate --open-test`.

Repeated frames are removed in both, with a rule that looks only at the movement of ball and bodies. The hits of the men's final were not looked at.

## Frozen

| What | Value |
|---|---|
| Hit model | LightGBM, 300 trees, 438 signals per player and moment |
| Passes to decide who hit | 2 |
| Rules | doubt 0.7, price of two hits from one side 6.0, 8 frames apart |
| Stroke model | 500 extra trees and LightGBM, same weight, with mirrored examples |
| Baseline | ball closer than 0.5 body heights to a hand and a turn over 0.05, the best values for it on the women's final |
| Ball in space | the constants in `arcs.py` |

## Measures

1. **Hits (headline):** F1. A finding is right when it falls inside a marked hit, with three frames of tolerance. Each marked hit can be used once; a second finding in it is an error. 95% interval by drawing whole points.
2. **Strokes:** mean ROC-AUC over serve, smash, forehand and backhand; accuracy among the four; "Other" on its own.
3. **Found and named:** F1 where the stroke must also be right.
4. **Ball, real shots:** pixels of error in four frames that were covered in the middle of each shot, against a straight line between the frames next to the gap.
5. **Ball, simulated shots:** metres of error in space, because only a simulation knows the truth. The simulator is separate code, integrates the full equations, and draws its own bounces.

## What must fail

- The same findings against marks moved one second. Hits come every second and a half, so chance alone gives a high number: it is reported as the floor.
- The model without the rules of padel, to know what the rules add.

## Written before looking

On the women's final, with points the model had not seen: hits F1 0.973, strokes AUC 0.963, ball 12 cm in simulation. I expect the men's final to be lower: smashes are faster and the ball is marked in fewer frames.
