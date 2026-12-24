# 0010. The page is plain three.js, without a framework

**Status:** accepted, 2026-12-23

## Context

The first plan said React and React Three Fiber. The page has one scene that changes sixty times per second and a dozen controls that almost never do.

## Decision

TypeScript, three.js and the browser. What can be decided before playing, such as where the eyes look or which names fit, is a pure function with tests. The scene only reads results.

## Alternatives

- **React Three Fiber:** comfortable when the scene grows from the state of an application. Here it would add a layer to every frame and weight to the first load.
- **An animation library for the flight:** the flight is one function of time.

## Consequences

One dependency at run time, plus the typeface. The controls are updated by hand, so the browser tests cover each of them.
