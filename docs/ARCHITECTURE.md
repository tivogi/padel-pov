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
  tracks --> contract
  contract --> viewer[3D viewer<br/>stand or player's eyes]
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
| `arcs.py` | Solves the flight of the ball between two hits | Pretend it was measured |
| `physics.py` | Simulates balls, only to check `arcs.py` | Share code with it |
| `rally.py` | Writes one point as the contract says, and refuses a broken one | Draw |
| `evaluate.py`, `report.py` | Measures everything and writes the documents | Choose anything |
| `viewer/` (next stage) | Draws the match and moves the camera | Fix data |

## Geometry

The court measures 20 by 10 metres, the service lines are 6.95 metres from the net, and the net is 0.88 metres high at the centre. Those points are known, so the image can be calibrated from a single frame.

A flat calibration places anything that touches the ground: feet, bounces. It cannot place what is in the air. That is why players come first, and the ball is computed between two bounces with physics and labelled as an estimate.

The floor alone gave a camera 8.3 metres high and 18.5 behind the glass. With marks on the net, the glass and the fence it is 8.0 and 16.8, next to the 7.6 and 15.5 that the authors of the data measured in the hall.

**The key test:** a synthetic camera with a known position photographs the known points. The calibration must recover each point within a fixed error, also with noise and with one point badly marked.

## The eyes of a player

The position comes from the feet. The height of the eyes comes from the head in the image, on the vertical plane where the player stands, limited to human values. The direction is not measured: the viewer looks towards the ball, with a smooth head movement, and the page says so.

## Contract

[`match.schema.json`](../contracts/match.schema.json) has the frame rate, the court, four players with feet, eyes and joints, the path of the ball (always estimated) with a mark for the frames in which it was visible, the hits and the bounces. Missing instants are `null`, never repeated values. [A real point](../contracts/examples/point.json) is included.

## What can go wrong

| Failure | Response |
|---|---|
| Two players cross | The track keeps its colour and position; if there is doubt, it is cut and marked |
| The ball disappears against the glass | The gap is marked and only a short arc is estimated |
| A bounce at the very end of a shot | It is not proposed: without frames after it, it cannot be told from noise |
| The published clock is wrong | Repeated frames are found by the movement itself, point by point |

## Security and privacy

No footage is stored or published: only positions, with the credit of the data. Players have no name here.

## Tests and measurement

- Cameras and balls that are simulated, so the truth is known.
- Identity of players, clock and rules, with small hand-made cases.
- The contract, with a real point and with broken files.
- One command that learns from one match and is measured on another: [EVALUATION.md](EVALUATION.md).

## Known limits


- One camera cannot measure height: the ball is an estimate, about 11 cm off in simulation.
- The direction of the eyes is assumed.
- Two matches from one tournament and one camera.
- The main screen still plays an invented point. The real one is ready in `contracts/examples` for the next stage.
