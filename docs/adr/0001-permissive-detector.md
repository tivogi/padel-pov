# 0001. Use a detector with a permissive licence

**Status:** accepted, 2026-12-23

## Context

The most popular detector for this kind of project is published under AGPL. Using it would extend that licence to this repo, or require a commercial one.

## Decision

RF-DETR, in the sizes published under Apache 2.0 (up to Large). The size is fixed in the configuration, because the largest ones have another licence. It is trained on a free cloud notebook, since the owner's graphics card does not support CUDA.

## Alternatives

- **Ultralytics YOLO:** the owner has experience with it. Discarded only because of the licence.
- **A general model without training:** good for people, poor for a small and fast ball.

## Consequences

There is less example code to copy. Before each new weight file, its licence is checked and written down.
