# Padel POV

A padel point filmed from the stand becomes a 3D court. Touch a player and live the point from their eyes.

![The court from the stand, with each player framed and the distance to the net](docs/img/stand.png)

![The same point from the eyes of a player](docs/img/pov.png)

> **Status:** the design of the main screen is finished and runs in the browser. **The point is invented**, with a court of official size. The computer vision part starts when there is a video with permission.

## What is hard about it

- **From pixels to metres.** The court has known measurements, so one frame is enough to calibrate the camera. A test with synthetic cameras sets the maximum error.
- **One camera cannot see height.** Players touch the ground, so they can be placed. The ball in the air can only be estimated, and the screen says so.
- **Licences matter.** The detector was chosen so that this repo can be published.

## How it works

```mermaid
flowchart LR
  A[Video] --> B[Calibration, detection, tracking]
  B --> C{{match.json}}
  C --> D[3D viewer]
```

Details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), visual decisions in [docs/DESIGN.md](docs/DESIGN.md), and the reasons in [docs/adr](docs/adr/README.md).

## See it now

Open `design/key-screen.html` in a browser.

## Credits

3D: [three.js](https://github.com/mrdoob/three.js) (MIT). Type: Saira (OFL). Court measurements: [International Padel Federation rules](https://www.padelfip.com/wp-content/uploads/2025/12/FIP_Rules-of-Padel.pdf).

Built with [Claude Code](https://claude.com/claude-code). The prompts for each stage are in [prompts](prompts/README.md).
