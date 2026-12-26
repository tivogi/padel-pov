/**
 * Where a player looks. Nobody recorded it, so it is assumed: the eyes follow the ball like a person
 * would, and like a viewer can stand. The turn starts a little before the ball does, small moves of the
 * ball do not move the head, and no turn is faster than SPEED.
 * One's own hits are the exception to calm: there the eyes go to where the racket meets the ball, wherever
 * that is, and arrive before it. The view also steps back an arm's length, because a ball that passes 30
 * centimetres from the face cannot be followed by anybody.
 * The whole point is known beforehand, so every turn can start in time.
 */
import type { Point, Vec } from './point.ts'

export const RATE = 60
export const SPEED = 120 // degrees per second
const AHEAD = 0.18 // seconds
const STILL = { yaw: 12, pitch: 5 } // degrees that the ball can move without moving the head
const WIDEST = 74 // degrees from the net
const LOWEST = -30
const HIGHEST = 26
const FLOOR = 1.32 // metres: nobody plays from the ground
/** Around one's own hit: how long the eyes stay on the place, and what they may do to see it. */
export const HOLD = { before: 0.1, after: 0.03 } // seconds
const REACH = { yaw: 120, up: 62, down: -58, back: [0.65, 0.78, 0.9], comes: 0.55, goes: 0.5 }
const EYE = 0.07 // metres from the middle of the head to the eyes
const INSIDE = { x: 4.8, z: 9.8 } // the glass is at 5 and 10

export interface Gaze {
  /** Places of the eyes, RATE per second. */
  eyes: Vec[]
  /** Degrees. Zero looks straight at the net; positive is to the right of the player. */
  yaw: number[]
  pitch: number[]
  /** 1 at one's own hits, 0 far from them. */
  near: number[]
  /** Towards the net, along z. */
  away: 1 | -1
}

export function gaze(point: Point, player: number, still = false): Gaze {
  const count = Math.round(point.end * RATE) + 1
  const away = point.file.players[player]!.side === 'far' ? 1 : -1
  const raw = Array.from({ length: count }, (_, i) => point.eyes(player, i / RATE))
  const axis = (k: 0 | 1 | 2, sigma: number) => soften(raw.map((e) => e[k]), sigma)
  const [x, y, z] = [axis(0, 0.12), axis(1, 0.2), axis(2, 0.12)]
  const eyes = x.map((v, i): Vec => [clamp(v, -INSIDE.x, INSIDE.x), Math.max(FLOOR, y[i]!), clamp(z[i]!, -INSIDE.z, INSIDE.z)])
  const none = eyes.map(() => 0)
  if (still) return { eyes, yaw: none, pitch: eyes.map(() => -4), near: none, away }

  const yaw: number[] = []
  const pitch: number[] = []
  let last = point.aim(0)
  for (let i = 0; i < count; i++) {
    const ball = point.ball(Math.min(point.end, i / RATE + AHEAD)) ?? last
    last = ball
    // Facing +z, the right hand is towards -x. A ball next to the ear does not twist the neck.
    const [e, forward] = [eyes[i]!, (ball[2] - eyes[i]![2]) * away]
    const right = (ball[0] - e[0]) * -away
    const turn = Math.atan2(right, Math.max(forward, 0.35 * Math.abs(right) - 0.5, 0.4))
    const tilt = Math.atan2(ball[1] - e[1], Math.max(1.5, Math.hypot(right, forward)))
    yaw.push(clamp(degrees(turn), -WIDEST, WIDEST))
    pitch.push(clamp(degrees(tilt), LOWEST, HIGHEST))
  }

  const own = point.file.hits.filter((h) => h.player === player).map((h) => h.time)
  const spots = own.map((time) => ({ time, ...meet(point, eyes, away, time) }))
  /** How much of a hit there is at each moment, times something of that hit. */
  const around = (of: (s: (typeof spots)[number]) => number) => none.map((_, i) =>
    Math.max(0, ...spots.map((s) => {
      const late = i / RATE - s.time
      return of(s) * ease(late < -HOLD.before ? 1 + (late + HOLD.before) / REACH.comes : 1 - (late - HOLD.after) / REACH.goes)
    })),
  )
  const [near, back] = [around(() => 1), around((s) => s.back)]
  const go = (track: number[], margin: number, k: 'yaw' | 'pitch', speed: number) =>
    soften(visit(calm(track, margin, speed), spots.map((s) => ({ time: s.time, at: s[k] })), speed), 0.05)
  const [turns, tilts] = [go(yaw, STILL.yaw, 'yaw', SPEED), go(pitch, STILL.pitch, 'pitch', SPEED * 0.75)]
  return { eyes: eyes.map((e, i) => step(e, turns[i]!, away, back[i]!)), yaw: turns, pitch: tilts, near, away }
}

/**
 * What the camera of the page does with a gaze. `half` is the tangent of half the vertical angle. `settled` goes from
 * 0 to 1 while the first picture is held still: the eyes come from the net to whoever serves.
 */
export function look(g: Gaze, time: number, shape: number, settled = 1): { eye: Vec; way: Vec; half: number } {
  const f = clamp(time * RATE, 0, g.eyes.length - 1)
  const [a, b] = [g.eyes[Math.floor(f)]!, g.eyes[Math.ceil(f)]!]
  const eye = a.map((v, k) => v + (b[k]! - v) * (f % 1)) as Vec
  return { eye, way: way(at(g.yaw, time) * ease(settled), at(g.pitch, time) * ease(settled), g.away), half: lens(shape, at(g.near, time)) }
}

/**
 * 62 degrees up and down, unless a wide screen would show so much from side to side that the edges bend, or
 * a tall one so little that the ball gets lost. Around one's own hits, a little wider where one side is short.
 */
export function lens(shape: number, near: number): number {
  const side = tangent(46 + 10 * clamp((shape - 1.9) / 1.3, 0, 1))
  const short = clamp(Math.max(1.5 - shape, shape - 2.2) / 0.7, 0, 1)
  return clamp(tangent(31), tangent(27) / shape, side / shape) * (1 + 0.24 * near * short)
}

/** Where a place falls in the picture: -1 to 1 is inside. */
export function project(place: Vec, { eye, way: w, half }: ReturnType<typeof look>, shape: number): { x: number; y: number } {
  const d = [place[0] - eye[0], place[1] - eye[1], place[2] - eye[2]] as const
  const flat = Math.hypot(w[0], w[2])
  const deep = d[0] * w[0] + d[1] * w[1] + d[2] * w[2]
  if (deep < 0.05) return { x: Infinity, y: Infinity }
  const right = (d[2] * w[0] - d[0] * w[2]) / flat
  const up = d[1] * flat - (w[1] * (d[0] * w[0] + d[2] * w[2])) / flat
  return { x: right / (deep * half * shape), y: up / (deep * half) }
}

function way(yaw: number, pitch: number, away: number): Vec {
  const [a, b] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180]
  return [Math.sin(a) * -away * Math.cos(b), Math.sin(b), Math.cos(a) * away * Math.cos(b)]
}

/** The eyes are in front of the head; around one's own hit the view is a step behind it, without crossing the glass. */
function step(head: Vec, yaw: number, away: number, back: number): Vec {
  const [x, , z] = way(yaw, 0, away)
  const k = EYE - back
  return [clamp(head[0] + x * k, -INSIDE.x, INSIDE.x), head[1], clamp(head[2] + z * k, -INSIDE.z, INSIDE.z)]
}

/**
 * The look that keeps the ball best inside the frame while it arrives, on a wide screen and on a phone, and how far
 * back it has to be. A ball that is hit behind the shoulder needs a longer step than the others.
 */
function meet(point: Point, eyes: Vec[], away: 1 | -1, time: number): { yaw: number; pitch: number; back: number } {
  const moments = [0, 0.02, 0.04, 0.06, 0.08, HOLD.before].flatMap((early) => {
    const t = Math.max(0, time - early)
    const ball = point.ball(t)
    return ball ? [{ ball, head: eyes[Math.round(t * RATE)]!, weight: 1.1 - early * 1.2 }] : []
  })
  let best = { yaw: 0, pitch: 0, back: 0, cost: Infinity, worst: Infinity }
  for (const back of REACH.back) {
    if (best.worst < 1) break
    best.cost = Infinity
    for (let yaw = -REACH.yaw; yaw <= REACH.yaw; yaw += 3)
      for (let pitch = REACH.down; pitch <= REACH.up; pitch += 4) {
        let worst = 0
        for (const { ball, head, weight } of moments)
          for (const shape of [16 / 9, 0.75]) {
            const p = project(ball, { eye: step(head, yaw, away, back), way: way(yaw, pitch, away), half: lens(shape, 1) }, shape)
            // The menu of the page is over the top of the picture.
            worst = Math.max(worst, Math.abs(p.x) * weight, -p.y * weight, p.y * 1.4 * weight)
          }
        // Among the looks that see it well, the one that turns the head less.
        const cost = Math.max(worst, 0.6) + (Math.abs(yaw) / 90) ** 2 * 0.12 + (pitch / 60) ** 2 * 0.12
        if (cost < best.cost) best = { yaw, pitch, back, cost, worst }
      }
  }
  return best
}

/** The same track, but at certain moments it is where it has to be, and it leaves early enough to get there. */
function visit(track: number[], spots: { time: number; at: number }[], speed: number): number[] {
  return track.map((v, i) => {
    let [low, high] = [-Infinity, Infinity]
    for (const s of spots) {
      const far = Math.max(0, s.time - HOLD.before - i / RATE, i / RATE - s.time - HOLD.after) * speed
      low = Math.max(low, s.at - far)
      high = Math.min(high, s.at + far)
    }
    return clamp(v, low, high)
  })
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
const tangent = (d: number) => Math.tan((d * Math.PI) / 180)
