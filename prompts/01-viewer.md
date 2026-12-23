# 01. The viewer

**Read first:** `CLAUDE.md`, `docs/DESIGN.md`, `docs/ARCHITECTURE.md` ("Contract"), and `design/key-screen.html` with its source `design/key-screen.src.js` (approved: it is the reference).

**Build:**

1. `contracts/match.schema.json`: frame rate, court, four tracks, ball with `measured` or `estimated`, hits, `null` for missing instants.
2. A script that turns the synthetic point of the key screen into a valid `match.json`.
3. `web/` with Vite, React, strict TypeScript and React Three Fiber: court, glass, mesh, players, ball, dusk light.
4. The playback as pure functions: position at time *t*, whose eyes, flight. No scene inside them.
5. Every state in `DESIGN.md`, including no 3D support.

**Tests:** interpolation does not cross a gap; the flight starts and ends exactly where it should; the head limit; a broken file shows a clear message.

**Do not:** redesign, add physics engines or effects that were not approved, or place anything on top of the court.

**Check with your own eyes:** the four players at three moments each, in 390, 768 and 1440 px. Nothing may cut the view: arm, racket, glass. At least three rounds of corrections.

**Done when:** tests and build pass, 60 frames per second on a normal computer and 30 on a mid-range phone, and the keyboard can choose a player and return.
