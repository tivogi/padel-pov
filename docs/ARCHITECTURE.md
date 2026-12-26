# Architecture

## Goal

Take what one fixed camera saw of a point and answer a question no broadcast answers: what did that player see?

Out of scope: detection from raw video (this version starts from [open labels](adr/0005-open-labels.md)), live processing, automatic scoring, line calls, several cameras, moving cameras.

## Shape

```mermaid
flowchart LR
  labels[Open labels<br/>bodies, ball, hits] --> clock[Real clock<br/>repeated frames out]
  clock --> tracks[Four players<br/>that keep their identity]
  court[15 marks on the court] --> camera[Camera in space]
  tracks --> model[Model: does this look like a hit?]
  model --> rules[Rules of padel<br/>choose the sequence]
  rules --> strokes[Name of each stroke]
  rules --> ball[Ball in space<br/>physics between hits]
  camera --> ball
  strokes --> contract{{match.schema.json}}
  ball --> contract
  tracks --> bodies[Bodies in space<br/>bones keep their length]
  ball --> bodies
  bodies --> contract
  contract --> viewer[3D page<br/>stand or player's eyes]
```

Vision runs once, offline. The viewer is a static page that knows nothing about video.

## Parts

| Part, in `vision/src/ppv` | Does | Does not |
|---|---|---|
| `labels.py`, `clock.py` | Reads the published labels and removes repeated frames | Correct a label |
| `tracks.py` | Keeps the identity of each player, and finds the cuts of the video | Fill gaps |
| `camera.py`, `broadcast.py` | Finds where the camera is, from marks at known heights | Assume the floor is enough |
| `signals.py`, `hits.py` | Finds when somebody hits, and who | Know the name of the stroke |
| `strokes.py` | Names each stroke | Decide if there was one |
| `arcs.py` | Solves one flight of the ball between two hits | Pretend it was measured |
| `chain.py` | Joins all the shots of a point and solves them together, starting from `arcs.py` | Accept a gap at a hit |
| `margins.py` | The server's bounce before the point, and the ball that goes on after it | Take part in what is measured |
| `bodies.py` | Gives depth to the joints of each player | Move a joint away from what the camera saw |
| `physics.py` | Simulates balls with their own air, bounces and spin, only to check the solvers | Share constants or code with them |
| `rally.py` | Writes one point as the contract says, and refuses a broken one | Draw |
| `evaluate.py`, `report.py` | Measures everything and writes the documents | Choose anything |

| Part, in `web/src` | Does | Does not |
|---|---|---|
| `point.ts` | Reads a point: where everything is at any moment | Draw |
| `gaze.ts` | Decides where the eyes look, for the whole point, beforehand | Know about the scene |
| `rally.ts` | The line of time: the zigzag, and which names fit | Touch the page |
| `court.ts`, `figure.ts`, `ball.ts`, `stage.ts` | The scene, the camera and the flight | Know any rule of padel |
| `impact.ts` | How each blow sounds, sample by sample: glass, racket, floor, mesh, net, people | Know when it happens |
| `sound.ts` | Which blow sounds when, and from where | Play before being asked |
| `copy.ts` | Every word, in Spanish and English | |
| `main.ts` | Joins them: clock, buttons, keyboard, states | Calculate |

## Geometry

The court measures 20 by 10 metres, the service lines are 6.95 metres from the net, and the net is 0.88 metres high at the centre. Those points are known, so the image can be calibrated from a single frame.

A flat calibration places anything that touches the ground: feet, bounces. It cannot place what is in the air. That is why players come first, and the ball is computed between two bounces with physics and labelled as an estimate.

The floor alone gave a camera 8.3 metres high and 18.5 behind the glass. With marks on the net, the glass and the fence it is 8.0 and 16.8, next to the 7.6 and 15.5 that the authors of the data measured in the hall.

**The key test:** a synthetic camera with a known position photographs the known points. The calibration must recover each point within a fixed error, also with noise and with one point badly marked.

## The bodies

Joints are known in the image. Their depth comes from what is true of any body: bones keep their length, feet touch the floor, knees bend forward, nobody jumps from one place to another between frames, and at a hit the racket hand is next to the ball. A player stands where the line of sight of the ankles crosses the height of an ankle, not the floor: from this camera that is 24 cm of difference on the near side and 38 on the far one. It is one least squares problem per player and point ([ADR 0009](adr/0009-bodies-from-bones.md)).

## The eyes of a player

The place comes from the head of that body, never lower than 1.32 metres. The direction is **not** measured, and the page says so. `gaze.ts` knows the whole point in advance, so it can follow the ball like a person and stay comfortable: it ignores small moves, turns at most 120° per second, and looks at the place of the next hit just before it happens.

At the player's own hits the view gives up some exactness to stay watchable. A ball that passes 30 centimetres from the face leaves any screen, so for about half a second before and after the view steps back 65 centimetres from the eyes, up to 90 when the ball is hit behind the shoulder, and the racket is moved up to 40 so that it meets the ball. A test projects the ball at every own hit of the seven points, on five shapes of screen: it is always inside the picture.

## Contract

[`match.schema.json`](../contracts/match.schema.json) has the frame rate, the camera, four players with feet, eyes and joints in space, the path of the ball (always estimated), the frames in which the ball was visible, the hits, the bounces and how and when the point ends: the net stopped the ball, it was good and nobody answered, it went out, or the camera did not see enough. The pair that wins is worked out from that. Missing instants are `null`, never repeated values.

A file begins before the serve, as far back as the labels go, and lasts 2.5 seconds after the point is decided ([ADR 0012](adr/0012-around-the-point.md)). `ball.from` says what each stretch of the path comes from: the marks at the depth of the server, the flights solved together, or physics alone after the last one. The seven points in [`web/public/points`](../web/public/points) follow it, and `rally.py` refuses to write one that does not.

## What can go wrong

| Failure | Response |
|---|---|
| Two players cross | The track keeps its colour and position; if there is doubt, it is cut and marked |
| The ball disappears against the glass | The gap is marked and only a short arc is estimated |
| The video cuts to another camera | The point ends there. If it was already decided, the ball goes on alone, calculated |
| The browser has no 3D, or the point does not load | The page says it, with a picture or a button to try again |
| The last flight would be impossible: under the net, or faster after a bounce | The point is not published |
| After the point the marks of a body jump | That body is `null` from there on |
| The solver loses a hit and calls the point too early | The marks after the last hit do not agree with a ball that nobody touches, or people marked one more stroke: the point is not published |
| A bounce at the very end of a shot | It is not proposed: without frames after it, it cannot be told from noise |
| The published clock is wrong | Repeated frames are found by the movement itself, point by point |

## Security and privacy

No footage is stored or published: only positions, with the credit of the data. Players have no name here.

## Tests and measurement

- Cameras, bodies and balls that are simulated, so the truth is known.
- Identity of players, clock and rules, with small hand-made cases.
- The contract, with real points and with broken files.
- The page in a real browser: enter and leave each pair of eyes, keyboard, seven sizes of screen, two languages, accessibility, less movement, no 3D, broken file.
- A simulator with serves, lobs, smashes, spin and the misses of the real detector, and covered bounces of the real match.
- One command that learns from one match and is measured on another: [EVALUATION.md](EVALUATION.md).

## Known limits

- One camera cannot measure height. In the real match a covered bounce is found 13 cm away from where it was, typically. In simulation the ball is 16 cm off along the path and 28 at the hits, and one time in ten more than 86.
- The solver takes the side walls as glass. Most of them are wire mesh, where a ball bounces in odd ways.
- After the point the ball is calculated. How it rolls and how the net gives it back are assumed.
- The direction of the eyes is assumed, and the depth of the limbs is an estimate.
- Two matches from one tournament and one camera.
