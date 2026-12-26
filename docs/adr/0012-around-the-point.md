# 0012. A file goes on after the point, and says what is calculated

**Status:** accepted, 2026-12-25. Changes the contract of [0003](0003-match-file.md) to version 4.

## Context

The file began at the serve and ended with the last flight that the solver could follow. The page cut in the instant when the point was won, and nobody saw the server move. A person who watched it asked for more on both sides.

Looking at what comes after the last hit showed something worse. In one of the four published points the marks of the ball turn in the air 1.1 seconds after the last smash, before its second bounce, and people marked two more strokes after it. The solver had not found them, so the file said that a point was won when it was still being played.

## Decision

- **Before the serve** the file goes as far back as the labels, up to 3 seconds. The ball comes from its marks, at the depth of the server. The bounce that the server gives to it is told only when the marks show it.
- **After the point** it goes on for 2.5 seconds. The ball is calculated: it bounces, hits glass or net, rolls and stops. The marks correct it a little, never more than 1.6 m/s on each axis (5 after the net, because how a net gives the ball back is hardly known), while a ball that nobody touches can explain them. Bodies follow their labels and become null when these stop or jump.
- **`ending.at`** says when the point is decided, `ball.from` says what each stretch of the path comes from, and the bounces after the point have `after: true`.
- **An ending has to agree with what people marked after the last hit.** A point is refused if the ball turns in the air before it is decided, if somebody marked one more stroke before the video cuts, or if nobody marked the last one. It is also refused if the racket hand is more than a metre from the ball at any hit. The false one was replaced. Of 24 candidates that the solver called good, the ball refuses five: that one, and four more whose marks are not those of a free ball. In one of these the ball had gone over the glass and the solver made it bounce there. The hand refuses three more.

## Alternatives

- **Stop when the last mark ends:** nothing calculated, and the cut that was the problem.
- **Invent the movement of the server before the clip:** it would fill 3 seconds, with something that nobody saw.
- **Find the missing strokes with the human marks:** the point would be right, but the page would show a result better than the one the report measures.

## Consequences

The clips of the data set begin between 0.2 and 2.7 seconds before the serve, and between 0.4 and 1.4 in the seven points of the page, so that part is short and nothing here can fix it. How a ball rolls on the turf and how the net gives it back are assumed, not measured. Two endings rest on a calculated second bounce: in `women-1` the video cuts 0.06 seconds before it, and in `men-3` the ball has no marks for the last 0.6. None of this enters the evaluation, and the solver did not change. The human marks now help to choose which points are shown, so the points of the page say even less about how good the method is: for that there is the report.
