# Architecture

## Goal

Take a short video from a fixed camera and answer a question no broadcast answers: what did that player see?

Out of scope: live processing, automatic scoring, line calls, several cameras, moving cameras.

## Shape

```mermaid
flowchart LR
  video[Video of a point<br/>fixed camera] --> court[Court calibration<br/>known points]
  video --> detect[Player and ball detection]
  detect --> track[Tracking<br/>four players, one ball]
  court --> project[Projection to metres]
  track --> project
  project --> smooth[Smoothing<br/>and marked gaps]
  smooth --> contract{{match.schema.json}}
  contract --> viewer[3D viewer<br/>stand or player's eyes]
```

Vision runs once, offline. The viewer is a static page that knows nothing about video.

## Parts

| Part | Does | Does not |
|---|---|---|
| `calibration/` | Finds how the image maps to the court, from known points | Assume a perfect lens |
| `detection/` | Boxes for players and ball in each frame | Know about metres |
| `tracking/` | Keeps the identity of each player | Fill long gaps |
| `projection/` | Turns pixels into positions on the ground | Guess heights |
| `ball/` | Estimates the arc between bounces and marks it as estimated | Pretend it was measured |
| `viewer/` | Draws the match and moves the camera | Fix data |

## Geometry

The court measures 20 by 10 metres, the service lines are 6.95 metres from the net, and the net is 0.88 metres high at the centre. Those points are known, so the image can be calibrated from a single frame.

A flat calibration places anything that touches the ground: feet, bounces. It cannot place what is in the air. That is why players come first, and the ball is computed between two bounces with physics and labelled as an estimate.

**The key test:** a synthetic camera with a known position photographs the known points. The calibration must recover each point within a fixed error, also with noise and with one point badly marked.

## The eyes of a player

The position comes from the feet. The height of the eyes comes from the height of the box, limited to human values. The direction is not measured: the viewer looks towards the ball, with a smooth head movement, and the page says so.

## Contract

`match.json` contains the frame rate, the court, four tracks with position and confidence per instant, the ball with a `measured` or `estimated` mark, and the hits. Missing instants are `null`, never repeated values.

## What can go wrong

| Failure | Response |
|---|---|
| The camera moved | The calibration error grows over time, and the run stops with that message |
| Two players cross | The track keeps its colour and position; if there is doubt, it is cut and marked |
| The ball disappears against the glass | The gap is marked and only a short arc is estimated |
| The video is vertical or cuts a corner | It is rejected at the start, listing which points are missing |

## Security and privacy

Videos stay on the owner's computer and out of git. Only positions are published. Everyone who appears in a published clip must have agreed to it in writing.

## Tests and measurement

- Calibration with synthetic cameras.
- Tracking over labelled sequences with crossings.
- Position error in metres, against points marked by hand.
- The contract, with valid and broken files.
- The viewer, with recorded matches and fixed captures.

## Known limits

- One camera cannot measure height.
- The direction of the eyes is assumed.
- It works with a fixed camera that sees the four corners.
- The current screen uses an **invented point**. It becomes a real one when there is a video with permission.
