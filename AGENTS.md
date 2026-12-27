# Padel POV

A real padel point, labelled from a single camera, becomes a 3D replay that you can watch from the eyes of any player.

Read `docs/ARCHITECTURE.md` before changing the vision pipeline or the contract, and `docs/DESIGN.md` before changing anything visible. Decisions live in `docs/adr/`.

## Rules

1. No footage in the repo or on the page: no frames, no clips, no names of players. Only open labels with their credit (ADR 0005). Nothing is downloaded from YouTube.
2. Everything on screen is either measured or marked as estimated. The height of the ball from one camera is always estimated.
3. Units are metres and seconds. The origin is the centre of the court at ground level, x to the right, y up, z towards the camera.
4. `contracts/match.schema.json` is the only link between Python and the viewer. Change the schema first, then both sides.
5. Model weights and training code must have a licence that allows publishing them here. Check it before adding any, and write it in `NOTICE.md`.
6. A quality number is only written if a command prints it over labelled frames that were not used for training.
7. Faces are never stored as data. Players are "Player 1" to "Player 4".
8. Yellow belongs to the ball and to what is active.

## Commands

```
cd vision
uv sync --group model
uv run pytest                       # seconds
uv run ppv fetch                    # labels, 70 MB, once
uv run ppv evaluate                 # women's final only, for working
uv run ppv evaluate --open-test     # the report, about three minutes
uv run ppv point --list             # points of the men's final
uv run ppv viewer                   # the points of the page, about 90 seconds
```

The men's final is the closed test and it is already open: never tune anything with it. `ppv` runs six processes: one command at a time.

```
cd web
npm ci
npm run dev
npm test                            # pure functions
npm run build                       # types and page; SITE=https://… for the share picture
npm run e2e                         # real browser, drawn by the processor; GPU=1 uses the card, CHROMIUM=path if Playwright has none
npm run pictures                    # the pictures of the README and the share picture
uv run tools/figure.py              # models the body again
```

## Closed files

`docs/evaluation.json`, `docs/EVALUATION.md`, `web/public/points/**`. Commands write them from the labels, so `.claude/settings.json` refuses edits by hand.

## Done means

`node check.mjs` ends in "Everything passed", and you show its last lines. `node check.mjs vision` runs one part. It is what CI runs. A push to `main` that passes all of it is published at https://tivogi.github.io/padel-pov/. Tests, lint and types pass; the page passes `npm run e2e` in both languages; it holds 60 frames per second on a normal computer.

Before committing, `.claude/agents/reviewer.md` reads the change in a new session: whoever wrote it is the worst judge of it.

`.claude/skills` holds guidance copied from ECC (see `.claude/THIRD_PARTY.md`). These rules win if they disagree.
