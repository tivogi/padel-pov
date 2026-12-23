# 05. Side by side

**Read first:** `docs/DESIGN.md`, the viewer, and the output of the vision pipeline.

**Build:**

1. The opening: the real video dissolves into the 3D court from exactly the same camera. The calibration gives that position. It must match to the pixel, or it is not shown.
2. A technical view, one click away: video on one side, replay on the other, same instant, with the boxes and the error.
3. `docs/EVALUATION.md`, written by a command: position error, changes of identity, share of instants with the ball seen, number of frames and dates.
4. The states "track lost" and "estimated ball" with real cases.

**Do not:** adjust positions by hand to make it look better. If something needs a correction, record it in the file as corrected.

**Done when:** I can pause at any moment and compare both sides, and the document says clearly what fails.
