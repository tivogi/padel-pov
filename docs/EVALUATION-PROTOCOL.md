# How this is measured

Written and committed before opening the test. The commit history shows the order.

## Data

[PadelTracker100](https://doi.org/10.5281/zenodo.17020011) (CC BY 4.0): two finals of the 2022 World Padel Tour in Barcelona, with bodies, ball, positions on the court and hits. The bodies and the ball were found by models (YOLOv8 and ViTPose-L) and then reviewed by people; an earlier version of this line said that people had marked them. No video is used or stored.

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

---

# Second round, written before measuring it on the men's final

## What an outside review found

The first report said that a simulated ball was placed within 11 cm. That number was better than it should be:

- The solver was told roughly where both players stood, and the report did not say so. Without that help the error was three times larger.
- Sixty shots are few, and that sample was a lucky one.
- The simulator shared constants with the code it was checking, and had no spin.
- Two shots that meet at a hit were solved apart and ended a metre from each other. The code hid the gap by blending them.
- The input was described as marked by people. It was found by models (YOLOv8, ViTPose-L) and then reviewed by people.

## What changes

`chain.py` solves all the shots of a point together. The ball leaves each hit from where it arrived, goes over the net, lands on the side of whoever hits next, and the moment of each hit can move a few frames. It was written and adjusted with simulated points and the **women's final** only.

The simulator now draws its own ball, air, bounces and spin for every point, and the camera it gives the solver is as badly placed as a real one.

## What is measured now

Always with the hits and strokes that the models find, not the marked ones.

1. **Simulated points:** 80 points of five shots. Error in space, median and one in ten, for each shot alone and for the whole point, with and without the place of the players.
2. **Real points, a check in metres:** the solver is not told where the players are. How far from the player who hit does the ball turn out to be? A person hits about half a metre to a metre away from their feet, so it cannot be zero. The rival assumes the usual height of each stroke and follows the line of sight.
3. **Real points, in pixels:** four covered frames in the middle of each shot, against a cubic curve through the three frames on each side, and a straight line. This says nothing about depth.
4. **Rules of physics and padel:** the gap between shots that meet, and balls that would go under the net.
5. **Hits:** also with no tolerance, near the middle of the mark, with worse inputs, and learning from the men to look at the women.

The men's final was already opened once, for the hits. For the ball this is a second look, with a solver that was not adjusted on it.

## Written before looking

Women's final: 21 cm without the players and 15 with them in simulation; 1.2 m from the player against 1.5 for the rival; 1.8 pixels in covered frames against 3.0 for the cubic; balls under the net from 10% to 1%. I expect the men's to be a little worse, because they hit harder.
