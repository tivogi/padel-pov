# Prompts

One prompt per stage. Each one works in a new Claude Code session opened in this folder. Finish and commit a stage before starting the next.

| Stage | Result | Status |
|---|---|---|
| [01](01-viewer.md) | The scene, reading a match file | Done, without React: [ADR 0010](../docs/adr/0010-plain-scene.md) |
| [02](02-calibration.md) | From pixels to metres, with an error limit | Done, from open labels |
| [03](03-players.md) | Four players followed through the point | Done, from open labels |
| [04](04-ball.md) | Hits, strokes and the ball in space | Done, from open labels |
| [05](05-side-by-side.md) | Video and replay together | Not possible without footage: replaced by [the evaluation](../docs/EVALUATION.md) |
| [06](06-ship.md) | Light, tested and ready to publish | Done, except trying it on a real phone |

Stages 02 to 04 were written for a video of our own. There was none, so they were built over published labels, for the reasons in [ADR 0005](../docs/adr/0005-open-labels.md). The prompts stay as they were for whoever has a video.
