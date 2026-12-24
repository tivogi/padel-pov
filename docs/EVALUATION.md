# How good is it?

Written by `ppv evaluate --open-test`. The rules were [committed before](EVALUATION-PROTOCOL.md) opening the test. Everything was learned from the **women's final**; the numbers below are from the **men's final**, with other players.

**The input is not the video.** It is the published labels of [PadelTracker100](https://doi.org/10.5281/zenodo.17020011): bodies, ball and positions found by models (YOLOv8 and ViTPose-L) and then reviewed by people. With an automatic detector alone the numbers would be lower. That step is not measured here.

## In one paragraph

It finds **97.5% of the hits** and 97.3% of what it calls a hit is one: **F1 0.974** (95% interval 0.962 to 0.985, 475 hits in 11.2 minutes of play). Finding the hit **and** naming the stroke right: F1 **0.814**. In simulated points, where the truth is known, it places the ball within **15 cm** (median) with one camera, and within 21 cm without being told where the players stand.

## Finding the hits

| | F1 | Precision | Recall |
|---|---|---|---|
| **Model and rules of padel** | **0.974** | 0.973 | 0.975 |
| Model alone | 0.960 | 0.940 | 0.981 |
| Simple rule and rules of padel | 0.906 | 0.899 | 0.914 |
| Simple rule: ball near a hand and a sharp turn | 0.858 | 0.787 | 0.943 |
| Chance: same findings, marks moved one second | 0.433 | | |

The simple rule also gets the rules of padel, so the fair comparison is 0.974 against 0.906.

**How strict is this?** People marked each hit as a stretch of video, typically 9 frames long (0.36 s). A finding counts if it falls inside, or two frames outside.

| Stricter | F1 |
|---|---|
| Inside the stretch, no frames of grace | 0.961 |
| Within two frames (80 ms) of the middle of the stretch | 0.852 |

The last row is hard to read: nobody marked the exact moment of contact, and the middle of the stretch is not it.

**Other checks**

| Changed | F1 |
|---|---|
| The other way round: learn from the men, look at the women | 0.966 |
| The ball disappears in 30% of the frames | 0.971 |
| The ball disappears around every hit | 0.969 |
| Bodies and ball tremble | 0.970 |

The rules remove 20 findings of the model. 4 of them were real hits: that is their price.

Nobody marked *who* hit, so that part has no direct score. There is an indirect one: after a hit the ball must cross the net. The model alone respects it in 94.8% of consecutive hits without being told.

## Naming the stroke

| Stroke | ROC-AUC, men's final | ROC-AUC, women's final |
|---|---|---|
| Serve | 0.999 | 0.999 |
| Smash | 0.985 | 0.988 |
| Forehand | 0.929 | 0.920 |
| Backhand | 0.951 | 0.946 |
| Other | 0.738 | 0.730 |

Among the four named strokes it is right 90.2% of the time (90.9% if each stroke weighs the same); always saying the commonest would give 36.1%. "Other" is what people could not name either, and it shows.

| Marked as | Serve | Smash | Forehand | Backhand |
|---|---|---|---|---|
| **Serve** | 37 | 0 | 2 | 0 |
| **Smash** | 0 | 90 | 7 | 3 |
| **Forehand** | 0 | 3 | 118 | 20 |
| **Backhand** | 0 | 4 | 4 | 150 |

Most mistakes are forehands and backhands near the body, where both hands are together.

## The ball in space

![A real point seen from above and from the side, with the ball rising over the net and bouncing on the glass](img/point.svg)

**In simulation, where the truth is known.** 80 points of five shots. Each one draws its own ball, air, spin and bounces, and gives the solver a camera as badly placed as a real one.

| Error in space | Median | One in ten above |
|---|---|---|
| Each shot alone, without the players | 68 cm | 426 cm |
| Each shot alone | 30 cm | 113 cm |
| Whole point, without the players | 21 cm | 132 cm |
| **Whole point** | 15 cm | 56 cm |

It gets the right sequence of bounces in 92% of 400 shots.

**In real points nobody knows the truth in metres**, so these are three partial answers, from 42 points and 432 shots.

*How far is the ball from whoever hits it?* The solver is not told where the players are. People hit the ball half a metre to a metre away from their feet, so this cannot be zero.

| | Median | One in ten above |
|---|---|---|
| **Whole point** | 1.25 m | 3.0 m |
| Usual height of each stroke, on the line of sight | 1.45 m | 3.2 m |
| Each shot alone | 1.50 m | 4.6 m |

*Where was the ball while it was covered?* Four frames in the middle of each shot are hidden. In pixels, so it says nothing about depth.

| | Median | One in ten above |
|---|---|---|
| **Whole point** | 1.5 | 5.6 |
| Cubic curve through the frames on both sides | 1.9 | 12.0 |
| Straight line | 5.0 | 10.8 |

*Does it break the laws of physics or of padel?*

| | Each shot alone | Whole point |
|---|---|---|
| Gap between two shots that meet at a hit, median | 1.06 m | none |
| Shots that would go under the net | 14% | 2% |
| Distance to the ball in the image, median | 3.0 px | 1.3 px |

The camera was worked out from 15 marks of the court: 8.0 m high, 16.8 m behind the glass and 28 m from the centre. The authors of the data report 7.6 and 15.5. A mark left out of the sum falls 5.9 pixels away.

## What the first version got wrong

An outside review made this project measure again. The first report said **11 cm** in simulation. The solver knew where the players stood and the report did not say so; the sample was small and lucky; and the simulator shared constants with the code it was judging. Measured properly, that solver gives 30 cm with the players and 68 without them. The one that solves whole points was written after that, with the women's final and simulated points only. The men's final had already been opened once for the hits.

## A discovery in the data

The labels are published as 30 frames per second. The footage is really 25: **one frame in six repeats the previous one**, in all the points of both matches. It is invisible by eye and ruins any speed: the ball seems to stop five times per second. `clock.py` finds and removes them.

## Limits

- Two matches, one tournament, one camera, professional players. An amateur match filmed with a phone is another problem.
- Height is estimated with physics, never measured. The spin of real shots is not known.
- The bodies of the viewer are lifted from the same labels, with bones of fixed length. Their depth was not measured against anything.
- Hits come every second and a half and marks are wide, so chance alone scores 0.43. The number to compare with is that one, not zero.
