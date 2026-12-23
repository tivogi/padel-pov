# 03. Four players

**Read first:** `CLAUDE.md`, ADR 0001 and 0004, `.claude/skills/mle-workflow`, and the code in `vision/`.

**First:** confirm that `data/` has a video and `data/PERMISSION.md` says who authorised it. Without both, stop.

**Build:**

1. Detection of people with RF-DETR in an allowed size. Write its licence and version in `docs/MODELS.md`.
2. Tracking of the four players, using the position on the court and not only the image. People outside the court are ignored.
3. Position of the feet in metres, smoothed without delay, with gaps marked.
4. Export to `match.json`, validated.
5. A set of frames labelled by hand, separate from any training, and a command that prints the position error and the changes of identity.

**Do not:** store faces, fill gaps longer than half a second, or report a number obtained on training frames.

**Done when:** the viewer plays the real point, the command prints the quality, and you show the three worst moments with their cause.
