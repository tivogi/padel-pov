# Padel POV

A real padel point, seen by a single camera, becomes a 3D court. Touch a player and live the point from their eyes.

![A real point from above and from the side: the ball flies over the net and bounces on the glass](docs/img/point.svg)

That is a point of the men's final of Barcelona 2022, with 7 hits. Nobody measured the height of the ball: it comes from physics.

## How good is it

Everything was learned from the women's final and measured on the **men's final**, with other players, after [committing the rules of the test](docs/EVALUATION-PROTOCOL.md).

| | Result | To compare |
|---|---|---|
| Finding each hit | **F1 0.974** | 0.858 with a simple rule |
| Telling serve, smash, forehand and backhand apart | **ROC-AUC 0.966** | 0.5 by chance |
| Placing the ball in space, simulated shots | **11 cm** of typical error | one camera, 37 metres away |

The full report, with what fails, is in [docs/EVALUATION.md](docs/EVALUATION.md).

## What is hard about it

- **One camera cannot see height.** Between two hits the ball can only fall as gravity and air allow. For each sequence of bounces that the rules permit, the flight comes from a linear system, and the one that explains the pixels wins.
- **The rules know more than the model.** After a hit, the ball must cross the net. Adding that to the search removed half of the false hits.
- **The data was lying about time.** The labels say 30 frames per second. The ball said otherwise: one frame in six is a copy of the previous one. Without removing them, no speed makes sense.
- **Matches have owners.** No footage is used on the page or stored here, only [open labels](docs/adr/0005-open-labels.md) and positions.

## How it works

```mermaid
flowchart LR
  A[Open labels] --> B[Clock, identity, camera]
  B --> C[Hits, chosen with the rules]
  C --> D[Stroke names]
  C --> E[Ball in space]
  D --> F{{match.json}}
  E --> F
  F --> G[3D viewer]
```

Details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), visual decisions in [docs/DESIGN.md](docs/DESIGN.md), and the reasons in [docs/adr](docs/adr/README.md).

## Run it

```
cd vision
uv sync --group model
uv run pytest
uv run ppv evaluate --open-test
uv run ppv point --number 27 --out match.json
```

The first command that needs the labels downloads them (70 MB) and checks them.

## The screen

![The court from the stand, with each player framed and the distance to the net](docs/img/stand.png)

![The same point from the eyes of a player](docs/img/pov.png)

The design is finished and runs in the browser: open `design/key-screen.html`. It still plays an invented point; playing the real one is the next stage.

## Credits

Data: [PadelTracker100](https://doi.org/10.5281/zenodo.17020011), by Bada-Nerin and others (CC BY 4.0), described in [Data in Brief](https://doi.org/10.1016/j.dib.2026.112546). The point in `contracts/examples` is derived from it: identities, hits, strokes and the path of the ball were added, and repeated frames removed. 3D: [three.js](https://github.com/mrdoob/three.js) (MIT). Type: Saira (OFL). Court measurements: [International Padel Federation rules](https://www.padelfip.com/wp-content/uploads/2025/12/FIP_Rules-of-Padel.pdf).

Built with [Claude Code](https://claude.com/claude-code). The prompts for each stage are in [prompts](prompts/README.md).
