# Padel POV

A real padel point, filmed by one camera, rebuilt in 3D. Press a player and live it through their eyes.

**[Step onto the court](https://tivogi.github.io/padel-pov/)** in your browser. There is nothing to install.

![The camera leaves the stand, flies into the eyes of player 4 and stays there while the point goes on](docs/img/eyes.gif)

The whole story, 26 seconds with sound.

https://github.com/user-attachments/assets/6065bafa-81fd-435b-bcaf-8d4e94190240

| Through the eyes of player 4 | The same instant, as the camera saw it |
|---|---|
| ![A smash comes over the net and their partner stretches for it](docs/img/eyes.png) | ![The court from the stand, with four jointed paper figures, the ball and the line of the rally underneath](docs/img/stand.png) |

The page has seven points of two professional finals. It uses no footage: the bodies, the court and the path of the ball are drawn from positions.

## How good is it

Everything was learned from the women's final and measured on the **men's final**, with other players, after [committing the rules of the test](docs/EVALUATION-PROTOCOL.md).

**The input is not raw video.** It is the open labels of PadelTracker100: joints and ball in the image, found by models and reviewed by people. From there to the 3D point, everything is done here.

| | Result | To compare |
|---|---|---|
| Finding each hit | **F1 0.974** | 0.906 for a simple rule that also knows padel |
| Telling serve, smash, forehand and backhand apart | **90%** right | 36% always saying the commonest |
| Finding a hit and naming it right, both at once | F1 0.814 | |
| Placing the ball where it bounced, in the **real match**, with its marks around the bounce covered | **13 cm** (median, 115 bounces) | 78 cm following the marks in a straight line |
| Placing the ball along a simulated point | **16 cm** (median), one in ten above 86 cm | 33 cm solving each shot alone |
| The same, at the moment of the hit | 28 cm | |
| The same, without telling it where the players stand | 30 cm | 73 cm solving each shot alone |

The camera is 28 metres from the centre of the court. In the real match the place of the ball is only known when it touches the floor, and that is where it is measured. Everywhere else there is simulation, with the misses of the detector and the holes of the real data copied into it. Nobody marked who hits, so that has no score. The seven points of the page were picked by hand. [The report](docs/EVALUATION.md) has the intervals, the other checks and what earlier versions got wrong.

## What is hard about it

- **One camera cannot see height.** Each frame gives a line of sight, not a place. Between two hits the ball can only fall as gravity and air allow, so the whole point is solved as one chain: every shot leaves from where the last one arrived, goes over the net and bounces where the rules let it.
- **The rules know more than the model.** After a hit, the ball has to cross the net. A search over the whole point uses that, and more than half of the false hits disappear. It costs 4 real ones.
- **The data was lying about time.** The labels say 30 frames per second. The ball said otherwise: one frame in six is a copy of the one before. With the copies inside, no speed makes sense.
- **A body from flat points.** Bones keep their length, feet touch the floor, knees bend one way. That is enough to stand each player up in 3D. One detail costs 38 cm at this distance: an ankle is not on the floor, it is a hand above it.
- **A simulator that does not flatter.** Its balls have serves, lobs, smashes and a bounce that depends on the spin, and it shares no constant with the solver it judges. The first two versions were too easy, and outside reviews found it.
- **Seeing through someone's eyes without getting dizzy.** The head follows the ball like a person: it ignores small moves, never turns faster than 120° per second, and looks at the place of the hit before the ball gets there. At the player's own hits the view steps back 65 cm, and up to 90 when the ball is hit behind the shoulder, because no screen can show a ball that passes 30 cm from the face.

## How it works

```mermaid
flowchart LR
  A[Open labels] --> B[Real clock,<br/>four players, camera]
  B --> C[Hits, chosen<br/>with the rules]
  C --> D[Stroke names]
  C --> E[Ball in space]
  B --> H[Bodies in space]
  E --> H
  D --> F{{match.schema.json}}
  E --> F
  H --> F
  F --> G[3D page]
```

Python measures and writes a file. The page reads that file and nothing else. Details in [the architecture](docs/ARCHITECTURE.md), [the design](docs/DESIGN.md) and [the decisions](docs/adr/README.md).

## Run it

The page, with the seven points already in the repo:

```
cd web
npm ci
npm run dev
```

The numbers and the points, from the labels (70 MB, downloaded and checked the first time):

```
cd vision
uv sync --group model
uv run pytest
uv run ppv evaluate --open-test
uv run ppv viewer
```

## Limits

- Two matches, one tournament, one camera, professional players. A friendly match filmed with a phone is another problem.
- Detection from raw video is not here, and its quality is not claimed.
- The height of the ball and the depth of the bodies are estimates. Nobody recorded where the players looked: the page assumes they watch the ball.
- Spin is a small correction in the solver, not a measure.

## Others who worked on this

[Decorte and others](https://openaccess.thecvf.com/content/CVPR2024W/CVsports/html/Decorte_Multi-Modal_Hit_Detection_and_Positional_Analysis_in_Padel_Competitions_CVPRW_2024_paper.html) (2024) find padel hits from the sound of the match. [TT3D](https://arxiv.org/abs/2504.10035) (2025) chooses the bounce that best explains the image in table tennis, and [MonoTrack](https://arxiv.org/abs/2204.01899) (2022) solves each badminton shot with physics. Networks trained with synthetic flights do the same job without solving equations: [Where Is The Ball](https://openaccess.thecvf.com/content/CVPR2025W/CVSPORTS/html/Ponglertnapakorn_Where_Is_The_Ball_3D_Ball_Trajectory_Estimation_From_2D_CVPRW_2025_paper.html) (2025) for several sports, and [Uplifting Table Tennis](https://arxiv.org/abs/2511.20250) (2025), which also gives the spin. Here the shots of a point are solved together, with glass walls in play, and the result can be entered. The numbers of those papers come from other data and cannot be compared with these.

## Credits

Data: [PadelTracker100](https://doi.org/10.5281/zenodo.17020011), by Bada-Nerin and others (CC BY 4.0), described in [Data in Brief](https://doi.org/10.1016/j.dib.2026.112546). The points in `web/public/points` are derived from it: identities, hits, strokes, bodies in space and the path of the ball were added, and repeated frames removed. Body proportions: Drillis and Contini (1966). 3D: [three.js](https://github.com/mrdoob/three.js) (MIT). Type: Saira (OFL). Court: [rules of the International Padel Federation](https://www.padelfip.com/wp-content/uploads/2025/12/FIP_Rules-of-Padel.pdf).

## How it was built

With [Claude Code](https://claude.com/claude-code), one stage at a time. Every agent reads the same [instructions](AGENTS.md), each stage has its [prompt](prompts/README.md), and each decision is [written down](docs/adr/README.md) with what was discarded. One command, `node check.mjs`, runs every check here and in CI. The files with results are [closed](.claude/settings.json) to edits by hand, and [a reviewer](.claude/agents/reviewer.md) that did not write the change looks for the mistakes this project is prone to.

The history was rewritten once, just before it was published, to change the author's address and the licence file. Dates, code and messages are the originals, and the commit numbers that the documents quote were updated.

## License

Copyright © 2026 Tomás Vicente. You may read and run this code for noncommercial purposes. Changing it, copying it into another project or distributing it needs my written permission: [PolyForm Strict 1.0.0](LICENSE). The source is public, but this is not open source.

What comes from others keeps its own licence: [NOTICE.md](NOTICE.md).
