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

---

# Third round, written before measuring it on the men's final

## What a second outside review found

- The table of strict scores named its own thresholds wrong: "two frames" was three, both outside the stretch and from its middle. The headline does not move, but the row from the middle was better than it said.
- "The ball disappears around every hit" was false: it disappeared around half of them, for five frames, and a straight line fills up to seven.
- The simulation was easier than a real point: every hit was found, frames went missing one by one, there were no lobs, no fast smashes and no serves, spin did not change the bounce, and the noise had the same size as the margins of the solver. The error at the moment of the hit, the one the page is about, was never reported.
- Where a player stands was worked out as if ankles touched the floor. They are a hand above it, and from this camera that is 24 cm on the near side and 38 on the far one.
- A point that ended in the net was drawn as a ball that crossed it. The solver took the longest last flight that agreed with the image, without asking whether a ball can do that.
- Points were cut after three seconds without a hit. A high lob lasts longer, so some points began in the middle.

## What changes

- A point begins with a serve, a jump of the video, or after five seconds without a hit.
- The solver knows that no ball leaves a bounce faster than it came, and that a racket does not fit under a ball that rolls. A last flight that breaks the rules of physics is refused, and a ball that stays by the net ends there.
- Players stand where the line of sight crosses the height of an ankle. No joint goes under the floor.
- The simulator has serves, lobs up to 11 m, smashes up to 36 m/s, and bounces that depend on the spin and the speed.

The model that finds the hits, the one that names strokes, and the rules are the same, bit by bit. Their numbers on the men's final cannot change.

## What is measured now

1. **Hits:** the score for every tolerance from 0 to 5 frames, both outside the stretch and from its middle. The ball hidden around every hit, for 5 frames and for 11, which is more than a straight line may cross.
2. **Strokes:** the table with its fifth row, "Other".
3. **Simulated points:** 120 points of five shots. The headline is the hard case: missing frames copied from real points of the women's final, and hits lost, invented, late and badly named as often as the detector does it there. The easy cases are reported next to it. Error over the path and at the hits, with 95% intervals drawing whole points.
4. **Real points, in metres.** The marks of the ball around every floor bounce are covered, seven frames each, and the point is solved without them. A ball that touches the floor has a known height, so its mark there gives its place in metres: that is the truth. The rival follows the marks of each side in a straight line. Only bounces with a clear turn in the image count, and it is the solver, with all the marks, who says that they were on the floor.
5. **Real points, the checks of the second round,** now without the height of each stroke for the solver that knows nothing about the players.

For the ball this is a third look at the men's final. Nothing was adjusted on it.

## Written before looking

Women's final: covered bounces within 14 cm (0.13 to 0.16) in 191 bounces, against 77 cm for the straight lines. Simulated, hard case, with 24 points: 16 cm along the path (0.13 to 0.19) and 28 at the hits, with one in ten above 62. I expect the same for the men, within the interval, and a clear fall when the ball is hidden for 11 frames around every hit.

## What came out

Measured once, on 24 December 2026. Covered bounces: 13 cm (10 to 18) in 115 bounces, against 78. Simulated, hard case, with 120 points: 16 cm along the path (15 to 18) and 28 at the hits. One in ten is worse than what 24 points had shown: above 86 along the path and 69 at the hits, where 62 was written. With the ball hidden for 11 frames around every hit, the score falls from 0.974 to 0.128. The hits and the strokes did not move. [The report](EVALUATION.md).
