# How good is it?

Written by `ppv evaluate --open-test`. The rules of the test were [committed before](EVALUATION-PROTOCOL.md) opening it. Everything was learned from the women's final; the numbers below are from the **men's final**, with other players and another match.

## In one paragraph

It finds **97.5% of the hits** and 97.3% of what it calls a hit is one: **F1 0.974** (95% interval 0.962 to 0.985, 475 hits in 11.2 minutes of play). It tells serve, smash, forehand and backhand apart with a mean ROC-AUC of **0.966**. In simulated shots, where the truth is known, it places the ball in space with a typical error of **11 cm** from a single camera.

## Finding the hits

| | F1 | Precision | Recall |
|---|---|---|---|
| **Model and rules of padel** | **0.974** | 0.973 | 0.975 |
| Model alone | 0.960 | 0.940 | 0.981 |
| Simple rule: ball near a hand and a sharp turn | 0.858 | 0.787 | 0.943 |
| Chance: same findings, marks moved one second | 0.433 | | |

Inside the women's final, with points the model had not seen, F1 was 0.973: it did not get worse with other players.

Nobody marked *who* hit, so that part has no direct score. There is an indirect one: after a hit the ball must cross the net. The model alone respects that in 94.8% of consecutive hits without being told, and the rules bring it to 100.0%.

## Naming the stroke

| Stroke | ROC-AUC, men's final | ROC-AUC, women's final |
|---|---|---|
| Serve | 0.999 | 0.999 |
| Smash | 0.985 | 0.988 |
| Forehand | 0.929 | 0.920 |
| Backhand | 0.951 | 0.946 |
| Other | 0.738 | 0.730 |

Among the four named strokes it is right 90.2% of the time; always saying the commonest would give 36.1%. "Other" is what people could not name either, and it shows. Finding the hit **and** naming it right: F1 0.814.

| Marked as | Serve | Smash | Forehand | Backhand |
|---|---|---|---|---|
| **Serve** | 37 | 0 | 2 | 0 |
| **Smash** | 0 | 90 | 7 | 3 |
| **Forehand** | 0 | 3 | 118 | 20 |
| **Backhand** | 0 | 4 | 4 | 150 |

Most mistakes are forehands and backhands near the body, where both hands are together.

## The ball in space

![A real point seen from above and from the side, with the ball rising over the net and bouncing on the glass](img/point.svg)

| Check | Result |
|---|---|
| Simulated shots, typical error in space | 11 cm (one in ten above 39 cm) |
| Simulated shots with the right sequence of bounces | 95% of 60 |
| Real shots, distance to the marked ball | 3.2 pixels (108 shots) |
| Real shots, four covered frames | 3.4 pixels; a straight line misses by 5.0 |
| Camera found from 15 marks | 8.0 m high and 16.8 m behind the glass; the authors of the data report 7.6 and 15.5 |

The simulator is separate code, with its own bounces and air. Real footage has no truth in metres, so the pixel checks are the only evidence there.

## A discovery in the data

The labels are published as 30 frames per second. The footage is really 25: **one frame in six repeats the previous one**, in all the points of both matches. It is invisible by eye and ruins any speed: the ball seems to stop five times per second. `clock.py` finds and removes them, and the error of the ball in real shots fell from 5.8 to 3.7 pixels on the women's final.

## Limits

- It starts from published labels (bodies, ball, positions), checked by people. With an automatic detector the numbers will be lower. That step is not measured here.
- Two matches, one tournament, one camera. An amateur match filmed with a phone is another problem.
- Height is estimated with physics, never measured. Spin is not modelled.
- Hits come every second and a half and marks are wide, so chance alone scores 0.43. The number to compare with is that one, not zero.
