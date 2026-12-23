# 0003. A file joins vision and viewer

**Status:** accepted, 2026-12-23

## Context

Vision is slow, needs Python and changes often. The viewer must open on a phone.

## Decision

Vision writes `match.json` following a schema. The viewer reads that file and nothing else. The synthetic point follows the same schema, so the viewer can be finished before there is a video.

## Alternatives

- **Process in the browser:** heavy, and it would send people's video through a page.
- **A server that processes uploads:** cost, waiting and private videos to protect.

## Consequences

Both halves can be built and tested apart. People cannot upload their own point to the public page.
