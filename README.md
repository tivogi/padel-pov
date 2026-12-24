# Padel POV

A real padel point, filmed by one camera, rebuilt in 3D. Press a player and live it through their eyes.

![From the eyes of player 2: a backhand has just crossed the net and flies towards their partner](docs/img/eyes.png)

The same point, as the camera saw it:

![The court from the stand, with four stick figures, the ball and the line of the rally underneath](docs/img/stand.png)

The page has four points of two professional finals. It uses no footage: the bodies, the court and the path of the ball are drawn from positions.

## How good is it

Everything was learned from the women's final and measured on the **men's final**, with other players, after [committing the rules of the test](docs/EVALUATION-PROTOCOL.md).

**The input is not raw video.** It is the open labels of PadelTracker100: joints and ball in the image, found by models and reviewed by people. From there to the 3D point, everything is done here.

| | Result | To compare |
|---|---|---|
| Finding each hit | **F1 0.974** | 0.906 for a simple rule that also knows padel |
| Telling serve, smash, forehand and backhand apart | **ROC-AUC 0.966** | 0.5 by chance |
| Finding a hit and naming it right, both at once | F1 0.814 | |
| Placing the ball in space, in simulated points | **15 cm** of typical error | 30 cm solving each shot alone |
| The same, without telling it where the players stand | 21 cm | 68 cm solving each shot alone |

The camera is 28 metres from the centre of the court. In real points nobody knows the true height of the ball, so that error can only be measured in simulation. [The report](docs/EVALUATION.md) says what else was checked and what fails.

## What is hard about it

- **One camera cannot see height.** Each frame gives a line of sight, not a place. Between two hits the ball can only fall as gravity and air allow, so the whole point is solved as one chain: every shot leaves from where the last one arrived, goes over the net and bounces where the rules let it.
- **The rules know more than the model.** After a hit, the ball has to cross the net. A search over the whole point uses that, and more than half of the false hits disappear. It costs 4 real ones.
- **The data was lying about time.** The labels say 30 frames per second. The ball said otherwise: one frame in six is a copy of the one before. With the copies inside, no speed makes sense.
- **A body from flat points.** Bones keep their length, feet touch the floor, knees bend one way. That is enough to stand each player up in 3D.
- **Seeing through someone's eyes without getting dizzy.** The head follows the ball like a person: it ignores small moves, never turns faster than 120° per second, and looks at the place of the hit before the ball gets there.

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

The page, with the four points already in the repo:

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

[Decorte and others](https://openaccess.thecvf.com/content/CVPR2024W/CVsports/html/Decorte_Multi-Modal_Hit_Detection_and_Positional_Analysis_in_Padel_Competitions_CVPRW_2024_paper.html) (2024) find padel hits from the sound of the match. [TT3D](https://arxiv.org/abs/2504.10035) (2025) chooses the bounce that best explains the image in table tennis, and [MonoTrack](https://arxiv.org/abs/2204.01899) (2022) solves each badminton shot with physics. Here the shots of a point are solved together, with glass walls in play, and the result can be entered. The numbers of those papers come from other data and cannot be compared with these.

## Credits

Data: [PadelTracker100](https://doi.org/10.5281/zenodo.17020011), by Bada-Nerin and others (CC BY 4.0), described in [Data in Brief](https://doi.org/10.1016/j.dib.2026.112546). The points in `web/public/points` are derived from it: identities, hits, strokes, bodies in space and the path of the ball were added, and repeated frames removed. Body proportions: Drillis and Contini (1966). 3D: [three.js](https://github.com/mrdoob/three.js) (MIT). Type: Saira (OFL). Court: [rules of the International Padel Federation](https://www.padelfip.com/wp-content/uploads/2025/12/FIP_Rules-of-Padel.pdf).

Built with [Claude Code](https://claude.com/claude-code). The prompts for each stage are in [prompts](prompts/README.md).
