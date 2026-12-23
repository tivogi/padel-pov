# Padel POV

A video of a padel point, filmed from the stand, becomes a 3D replay that you can watch from the eyes of any player.

Read `docs/ARCHITECTURE.md` before changing the vision pipeline or the contract, and `docs/DESIGN.md` before changing anything visible. Decisions live in `docs/adr/`.

## Rules

1. Only videos filmed by the owner or used with written permission. No clips from broadcasts or the internet, not even for tests.
2. Everything on screen is either measured or marked as estimated. The height of the ball from one camera is always estimated.
3. Units are metres and seconds. The origin is the centre of the court at ground level, x to the right, y up, z towards the camera.
4. `contracts/match.schema.json` is the only link between Python and the viewer. Change the schema first, then both sides.
5. Model weights and training code must have a licence that allows publishing this repo. Check it before adding any.
6. A quality number is only written if a command prints it over labelled frames that were not used for training.
7. Faces are never stored as data. Players are "Player 1" to "Player 4".
8. Yellow belongs to the ball and to what is active.

## Commands

```
npx esbuild design/key-screen.src.js --bundle --minify --format=iife --outfile=design/key-screen.js
```

It needs `three` 0.188 installed. The pipeline commands are added in stage 02.

## Done means

Tests, lint and types pass; the replay was compared with the video side by side; it holds 60 frames per second on a normal computer.

`.claude/skills` holds guidance copied from ECC (see `.claude/THIRD_PARTY.md`). These rules win if they disagree.
