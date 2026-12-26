# How good is it?

Written by `ppv evaluate --open-test`. The rules were [committed before](EVALUATION-PROTOCOL.md) opening the test. Everything was learned from the **women's final**; the numbers below are from the **men's final**, with other players.

**The input is not the video.** It is the published labels of [PadelTracker100](https://doi.org/10.5281/zenodo.17020011): bodies, ball and positions found by models (YOLOv8 and ViTPose-L) and then reviewed by people. With an automatic detector alone the numbers would be lower. That step is not measured here.

## In one paragraph

It finds **97.5% of the hits** and 97.3% of what it calls a hit is one: **F1 0.974** (95% interval 0.962 to 0.985, 475 hits in 11.2 minutes of play). Finding the hit **and** naming the stroke right: F1 **0.814**. The ball, with one camera: when its marks around a bounce of the real match are covered, it is placed **13 cm** (median) from where it touched the floor. In simulated points, where the truth is known all the time, **16 cm** along the path and 28 at the moment of the hit.

## Finding the hits

| | F1 | Precision | Recall |
|---|---|---|---|
| **Model and rules of padel** | **0.974** | 0.973 | 0.975 |
| Model alone | 0.960 | 0.940 | 0.981 |
| Simple rule and rules of padel | 0.906 | 0.899 | 0.914 |
| Simple rule: ball near a hand and a sharp turn | 0.858 | 0.787 | 0.943 |
| Chance: same findings, marks moved one second | 0.433 | | |

The simple rule also gets the rules of padel, so the fair comparison is 0.974 against 0.906. The interval draws points of this match: it says nothing about other matches.

**How strict is this?** People marked each hit as a stretch of video, typically 9 frames long (0.36 s). A finding counts if it falls inside, or up to 3 frames outside. This is the F1 for other tolerances:

| Frames of tolerance | Outside the stretch | From its middle |
|---|---|---|
| 0 (0 ms) | 0.961 | 0.109 |
| 1 (40 ms) | 0.972 | 0.503 |
| 2 (80 ms) | 0.974 | 0.734 |
| 3 (120 ms) | 0.974 | 0.852 |
| 4 (160 ms) | 0.974 | 0.896 |
| 5 (200 ms) | 0.974 | 0.923 |

The last column is hard to read: nobody marked the exact moment of contact, and the middle of the stretch is not it.

**Other checks**

| Changed | F1 |
|---|---|
| The other way round: learn from the men, look at the women | 0.966 |
| The ball disappears in 30% of the frames, one by one | 0.971 |
| The ball disappears around every hit, for 5 frames (0.20 s) | 0.963 |
| The ball disappears around every hit, for 11 frames (0.44 s) | 0.128 |
| Bodies and ball tremble | 0.970 |

A hole of up to 7 frames is crossed with a straight line before looking for hits, so five frames hide the contact but not the turn. The rules were set on the women's final, so the first row is not a clean test of them.

The rules remove 20 findings of the model. 4 of them were real hits: that is their price.

Nobody marked *who* hit, so that part has no direct score. There is an indirect one: after a hit the ball must cross the net. The model alone respects it in 94.8% of consecutive hits without being told.

## Naming the stroke

Among the four strokes with a name it is right **90.2%** of the time (90.9% if each stroke weighs the same); always saying the commonest would give 36.1%. With "Other", which is what people could not name either, it is right 83.6%.

| Marked as | Serve | Smash | Forehand | Backhand | Other |
|---|---|---|---|---|---|
| **Serve** | 37 | 0 | 2 | 0 | 0 |
| **Smash** | 0 | 90 | 7 | 3 | 0 |
| **Forehand** | 0 | 3 | 118 | 20 | 0 |
| **Backhand** | 0 | 4 | 4 | 150 | 0 |
| **Other** | 1 | 8 | 13 | 13 | 2 |

It hardly ever says "Other": 2 times, against 37 marked. Most of the remaining mistakes are forehands and backhands near the body, where both hands are together.

| Stroke | ROC-AUC, men's final | ROC-AUC, women's final |
|---|---|---|
| Serve | 0.999 | 0.999 |
| Smash | 0.985 | 0.988 |
| Forehand | 0.929 | 0.920 |
| Backhand | 0.951 | 0.946 |
| Other | 0.738 | 0.730 |

## The ball in space

![A real point seen from above and from the side, with the ball rising over the net and bouncing on the glass](img/point.svg)

### In the real match, in metres

Nobody knows where the ball was, with one exception: when it touches the floor its height is known, and then its mark in the image gives its place. So the marks around each bounce are covered, 7 frames (0.28 s), the point is solved without them, and the ball is looked for where it really landed. **115 bounces**, all the ones with a clear turn in the image and enough marks around.

| Distance to where it landed | Median | 95% interval, cm | One in ten above |
|---|---|---|---|
| **Whole point** | 13 cm | 10 to 18 | 42 cm |
| The marks on each side, followed in a straight line | 78 cm | 74 to 84 | 112 cm |

It is the solver, looking at all the marks, who says that those bounces were on the floor. And the place read from the marks is not perfect either: in simulated bounces, read the same way, it is 8 cm off.

### In simulation, where the truth is known all the time

120 points of five shots: 120 serves, 238 drives, 138 lobs and 104 smashes. Each point draws its own ball, air, spin and bounces, and a camera worked out from marks that are 3 pixels off. The frames without ball are copied from real points of the women's final, with their real length. Hits are lost (2%), invented (3%), badly named (10%) and late (50 ms) as in that match; 24 points have a hit too many or too few.

| Error along the path | Median | 95% interval, cm | One in ten above |
|---|---|---|---|
| Each shot alone, without the players | 73 cm | 65 to 82 | 536 cm |
| Each shot alone | 33 cm | 30 to 35 | 141 cm |
| Whole point, without the players | 30 cm | 26 to 34 | 251 cm |
| **Whole point** | 16 cm | 15 to 18 | 86 cm |

"Without the players" means without knowing where they stand or how high each stroke is hit. The rows with players know it roughly: the ball is somewhere within a metre of their feet.

The same solver, when the input is better or worse:

| Whole point | Along the path | One in ten above | At the hits | One in ten above |
|---|---|---|---|---|
| Every hit found, no frames missing | 11 cm | 40 cm | 22 cm | 52 cm |
| Every hit found, real holes | 14 cm | 54 cm | 24 cm | 54 cm |
| **As the detector gives it** | 16 cm | 86 cm | 28 cm | 69 cm |
| Only the points where a hit is missing or invented | 19 cm | 195 cm | | |

The moment of the hit is the hardest: the ball is at the end of two arcs, near a body, and nothing says its height. With every hit found it gets the right sequence of bounces in 91% of the shots.

### Other checks in the real match

39 points, 35 of them from the serve, and 437 shots.

*How far is the ball from whoever hits it?* The solver is told on which side the hitter is, and nothing else. People hit the ball half a metre to a metre away from their feet, so this cannot be zero.

| | Median | One in ten above |
|---|---|---|
| **Whole point** | 1.17 m | 3.2 m |
| Usual height of each stroke, on the line of sight | 1.35 m | 2.8 m |
| Each shot alone | 1.51 m | 4.4 m |

*Where was the ball while it was covered?* Four frames in the middle of each shot are hidden, in the 350 shots with enough marks for it. In pixels, so it says nothing about depth. The curve sees six frames; the solver sees the whole point.

| | Median | One in ten above |
|---|---|---|
| **Whole point** | 1.5 | 5.6 |
| Cubic curve through the frames on both sides | 1.9 | 12.0 |
| Straight line | 5.0 | 10.8 |

The solver is closer than the curve in 57% of the shots: in the easy ones both are good, and it wins in the bad ones.

*What each shot alone gets wrong, and the whole point is not allowed to.* This is how the solver is built, not a proof that it is right.

| | Each shot alone | Whole point |
|---|---|---|
| Gap between two shots that meet at a hit, median | 1.07 m | none |
| Shots that would go under the net | 10% | 0.7% |
| Distance to the ball in the image, median | 3.0 px | 1.3 px |

The camera was worked out from 15 marks of the court: 8.0 m high, 16.8 m behind the glass and 28 m from the centre. The authors of the data report 7.6 and 15.5. A mark left out of the sum falls 5.9 pixels away.

## What earlier versions got wrong

Two outside reviews made this project measure again.

**The first report said 11 cm** in simulation. The solver knew where the players stood and the report did not say so; the sample was small and lucky; and the simulator shared constants with the code it was judging.

**The second said 15 cm**, in points that were too easy: every hit was found, frames went missing one by one, and nobody played a lob. It also named two of its own thresholds wrong, and said that the ball disappeared around every hit when it was half of them. The players stood 24 to 38 cm away from their place, because their ankles were taken as if they touched the floor. One of the points of the page ended with a ball that crossed the net at the height of a shoe.

**The page then said who won a point that was still being played.** The solver had lost the last strokes: 1.1 seconds after what it took for the winning smash, the marks of the ball turn in the air, and people had marked two more strokes. That point was replaced. Now an ending is refused if it does not agree with every human mark after the last hit, of the ball and of the strokes. The measured numbers did not change, because no score is given to who wins.

What changed each time, and what was expected before measuring, is in the [protocol](EVALUATION-PROTOCOL.md). The hits of the men's final were measured once and that number never moved.

## A discovery in the data

The labels are published as 30 frames per second. The footage is really 25: **one frame in six repeats the previous one**, in all the points of both matches. It is invisible by eye and ruins any speed: the ball seems to stop five times per second. `clock.py` finds and removes them.

## Limits

- Two matches, one tournament, one camera, professional players. An amateur match filmed with a phone is another problem.
- Height is estimated with physics, never measured. The spin of real shots is not known.
- The side walls are treated as glass. In a real court most of them is wire mesh, and a ball bounces off it in odd ways.
- The bodies of the viewer are lifted from the same labels, with bones of fixed length. Their depth was not measured against anything.
- Who won each point of the page is worked out from its last flight. The data does not say it.
- The seven points of the page were chosen by hand, to tell different stories, among the ones that begin with a serve, where the ball does nothing impossible and whose ending agrees with what people marked. They look better than a point taken at random.
- What the page shows before the serve and after the point is not measured. After the last flight the ball is calculated; how it rolls on the turf and how the net gives it back are assumed.
- Hits come every second and a half and marks are wide, so chance alone scores 0.43. The number to compare with is that one, not zero.
