# 0005. Start from open labels, and publish positions instead of footage

**Status:** accepted, 2026-12-23. Replaces [0004](0004-own-video.md).

## Context

There will be no video of our own. Broadcast matches are on YouTube, but its terms do not allow downloading them, and they have owners. A portfolio that republishes them would be a bad example of the job it wants to show.

PadelTracker100 publishes, under CC BY 4.0, what people marked on two professional finals: bodies, ball, places on the court and hits.

## Decision

The project starts from those labels. What is published is positions in metres, a 3D scene and the attribution. No frame, no clip and no name of a player.

The camera was fixed with 15 points read by hand from one frame of the 30 MB sample that the authors shared with the first version of the data. Only the coordinates are in the repo.

## Alternatives

- **Download matches from YouTube:** against its terms, and the result could not be shown.
- **PadelVic,** an amateur match with four cameras: its licence only allows research.
- **Keep the invented point:** honest, and proves nothing.

## Consequences

There is a real point, and a test with thousands of labelled moments that nobody here wrote. In exchange, detection from raw video is not part of this version and its quality is not claimed.
