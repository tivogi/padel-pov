# 04. The ball

**Read first:** ADR 0002, `docs/ARCHITECTURE.md` ("Geometry"), `.claude/skills/mle-workflow`.

**Build:**

1. A plan to label the ball in few hours: which frames, with what tool, how many. Wait for my approval.
2. Detection of the ball, trained on a free cloud notebook. The notebook is saved in the repo and can be run from start to finish.
3. Detection of bounces and hits from the changes in the path.
4. The arc between two of those moments with simple physics, marked as `estimated` along with its possible error.
5. A test with a synthetic ball: known arc, camera, pixels with noise, and recovery within a limit.

**Do not:** show a speed taken from the video without its margin of error, or hide the parts in which the ball was not seen.

**Done when:** the arcs pass through the seen bounces, the estimated part looks different in the viewer, and you explain in one paragraph when the estimate fails.
