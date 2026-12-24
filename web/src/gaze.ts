/**
 * Where a player looks. Nobody recorded it, so it is assumed: the eyes follow the ball like a person
 * would, and like a viewer can stand. The turn starts a little before the ball does, small moves of the
 * ball do not move the head, and no turn is faster than SPEED. Before hitting, the eyes go to the place where
 * the racket will meet the ball, early enough to get there at that speed.
 * The whole point is known beforehand, so the path can be smoothed without falling behind.
 */
import type { Point, Vec } from './point.ts'

export const RATE = 60
export const SPEED = 120 // degrees per second
const AHEAD = 0.18 // seconds
const STILL = { yaw: 12, pitch: 5 } // degrees that the ball can move without moving the head
const WIDEST = 74 // degrees from the net
const LOWEST = -30
const HIGHEST = 26
const MEET = { before: 0.58, after: 0.24 } // seconds around one's own hit
const FLOOR = 1.32 // metres: nobody plays from the ground

export interface Gaze {
  /** Places of the eyes, RATE per second. */
  eyes: Vec[]
  /** Degrees. Zero looks straight at the net; positive is to the right of the player. */
  yaw: number[]
  pitch: number[]
}

export function gaze(point: Point, player: number, still = false): Gaze {
  const count = Math.round(point.end * RATE) + 1
  const away = point.file.players[player]!.side === 'far' ? 1 : -1 // towards the net, along z
  const raw = Array.from({ length: count }, (_, i) => point.eyes(player, i / RATE))
  const axis = (k: 0 | 1 | 2, sigma: number) => soften(raw.map((e) => e[k]), sigma)
  const [x, y, z] = [axis(0, 0.12), axis(1, 0.2), axis(2, 0.12)]
  const eyes = x.map((v, i): Vec => [v, Math.max(FLOOR, y[i]!), z[i]!])
  if (still) return { eyes, yaw: eyes.map(() => 0), pitch: eyes.map(() => -4) }

  const yaw: number[] = []
  const pitch: number[] = []
  const own = point.file.hits.filter((h) => h.player === player)
  const towards = (e: Vec, p: Vec) => ({ forward: (p[2] - e[2]) * away, right: (p[0] - e[0]) * -away, up: p[1] - e[1] })
  let last = point.ball(0) ?? [0, 1, 0]
  for (let i = 0; i < count; i++) {
    const ball = point.ball(Math.min(point.end, i / RATE + AHEAD)) ?? last
    last = ball
    const e = eyes[i]!
    // Facing +z, the right hand is towards -x. A ball next to the ear does not twist the neck.
    const { forward, right, up } = towards(e, ball)
    let turn = degrees(Math.atan2(right, Math.max(forward, 0.35 * Math.abs(right) - 0.5, 0.4)))
    let tilt = degrees(Math.atan2(up, Math.max(1.5, Math.hypot(right, forward))))
    const now = i / RATE
    const hit = own.find((h) => now > h.time - MEET.before && now < h.time + MEET.after)
    if (hit) {
      const spot = towards(e, hit.at)
      const k = ease(now < hit.time ? 1 - (hit.time - now - 0.2) / (MEET.before - 0.2) : 1 - (now - hit.time - 0.06) / (MEET.after - 0.06))
      turn += k * (degrees(Math.atan2(spot.right, spot.forward)) - turn)
      tilt += k * (degrees(Math.atan2(spot.up, Math.hypot(spot.right, spot.forward))) - tilt)
    }
    yaw.push(clamp(turn, -WIDEST, WIDEST))
    pitch.push(clamp(tilt, LOWEST, HIGHEST))
  }
  return { eyes, yaw: calm(yaw, STILL.yaw), pitch: calm(pitch, STILL.pitch, SPEED * 0.75) }
}

/** Quiet inside a margin, never too fast, no corners. */
export function calm(track: number[], margin: number, speed = SPEED): number[] {
  let held = track[0] ?? 0
  const lazy = track.map((v) => (held = clamp(held, v - margin, v + margin)))
  const step = speed / RATE
  const there = limit(lazy, step)
  const back = limit(lazy.toReversed(), step).toReversed()
  return soften(there.map((v, i) => (v + back[i]!) / 2), 0.1)
}

function limit(track: number[], step: number): number[] {
  let at = track[0] ?? 0
  return track.map((v) => (at = clamp(v, at - step, at + step)))
}

/** Gaussian average over time; `sigma` in seconds. It never makes a turn faster than it was. */
export function soften(track: number[], sigma: number): number[] {
  const reach = Math.ceil(sigma * RATE * 3)
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-(((i - reach) / (sigma * RATE)) ** 2) / 2))
  const total = weights.reduce((a, b) => a + b, 0)
  return track.map((_, i) =>
    weights.reduce((sum, w, k) => sum + w * track[clamp(i + k - reach, 0, track.length - 1)]!, 0) / total,
  )
}

export function at(track: number[], time: number): number {
  const f = clamp(time * RATE, 0, track.length - 1)
  const a = track[Math.floor(f)]!
  return a + (track[Math.ceil(f)]! - a) * (f - Math.floor(f))
}

export const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))
const ease = (k: number) => clamp(k, 0, 1) ** 2 * (3 - 2 * clamp(k, 0, 1))
const degrees = (r: number) => (r * 180) / Math.PI
