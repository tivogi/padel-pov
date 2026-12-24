import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { at, calm, type Gaze, gaze, look, project, RATE, SPEED } from '../src/gaze.ts'
import { check, Point, type Vec } from '../src/point.ts'

const folder = new URL('../public/points/', import.meta.url)
const points = readdirSync(folder)
  .filter((f) => f.endsWith('.json'))
  .map((f) => [f, new Point(check(JSON.parse(readFileSync(new URL(f, folder), 'utf8'))))] as const)
/** Width by height of the part of the screen where the court is drawn. */
const SHAPES = { 'a wide screen': 16 / 9, 'a laptop': 1440 / 680, 'a phone': 390 / 510, 'the whole of a phone': 390 / 844, 'a phone on its side': 844 / 260 }

describe.each(points)('%s', (_name, point) => {
  const gazes = point.file.players.map((_, i) => gaze(point, i))
  const farthest = (g: Gaze, time: number, shape: number) => {
    const p = project(point.ball(time)!, look(g, time, shape), shape)
    return Math.max(Math.abs(p.x), Math.abs(p.y))
  }

  it.each(Object.entries(SHAPES))('has the ball in the picture at every own hit, and just before it, on %s', (_, shape) => {
    for (const h of point.file.hits)
      for (const early of [0.1, 0.08, 0.06, 0.04, 0.02, 0])
        expect(farthest(gazes[h.player]!, Math.max(0, h.time - early), shape), `${h.time} s, player ${h.player + 1}, ${early} s before`).toBeLessThan(1)
  })

  it('does not leave the ball of an own hit under the menu, on a wide screen', () => {
    const shape = 1440 / 698
    for (const h of point.file.hits) {
      const { y } = project(h.at, look(gazes[h.player]!, h.time, shape), shape)
      expect(y, `${h.time} s, player ${h.player + 1}`).toBeLessThan(1 - (2 * 78) / 698)
    }
  })

  it('is watched without making anyone sick', () => {
    gazes.forEach((g, i) => {
      for (const track of [g.yaw, g.pitch]) {
        const fastest = Math.max(...track.map((v, k) => (k ? Math.abs(v - track[k - 1]!) * RATE : 0)))
        expect(fastest).toBeLessThanOrEqual(SPEED + 1e-6)
      }
      // A neck turns this much. To look further, for a ball that comes back from the glass, the body turns with it.
      const calmly = g.yaw.filter((_, k) => !point.file.hits.some((h) => h.player === i && Math.abs(h.time - k / RATE) < 1.1))
      expect(Math.max(0, ...calmly.map(Math.abs))).toBeLessThan(75)
      expect(Math.max(...g.yaw.map(Math.abs))).toBeLessThan(136)
      expect(Math.max(...g.pitch.map(Math.abs))).toBeLessThan(63)
      expect(Math.min(...g.eyes.map((e) => e[1]))).toBeGreaterThan(1.3)
      expect(Math.max(...g.eyes.map((e) => e[1]))).toBeLessThan(2)
    })
  })

  it('stays with the player: on the head, or one step behind it at a hit, and never beyond the glass', () => {
    const between = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[2] - b[2])
    gazes.forEach((g, i) => {
      const head = gaze(point, i, true).eyes
      g.eyes.forEach((e, k) => {
        expect(between(e, head[k]!)).toBeLessThan(0.08 + 0.65 * g.near[k]!)
        expect(Math.abs(e[0])).toBeLessThan(4.9)
        expect(Math.abs(e[2])).toBeLessThan(9.9)
      })
    })
  })

  it('keeps in view the ball that is ahead', () => {
    gazes.forEach((g, i) => {
      const own = point.file.hits.filter((h) => h.player === i)
      let seen = 0
      let total = 0
      for (let t = 0; t < point.end; t += 0.04) {
        const ball = point.ball(t)
        // Just after a hit the eyes are still coming back from the racket.
        if (!ball || own.some((h) => t > h.time && t < h.time + 0.6)) continue
        const [x, , z] = g.eyes[Math.round(t * RATE)]!
        const ahead = (ball[2] - z) * g.away
        if (ahead < 1) continue // beside or behind: only at one's own hits
        const angle = (Math.atan2((ball[0] - x) * -g.away, ahead) * 180) / Math.PI
        total++
        if (Math.abs(angle - at(g.yaw, t)) < 45) seen++
      }
      expect(seen / total).toBeGreaterThan(0.93)
    })
  })

  it('does not turn at all for people who asked for less movement', () => {
    const g = gaze(point, 0, true)
    expect(new Set(g.yaw).size + new Set(g.pitch).size).toBe(2)
  })
})

describe('the camera', () => {
  it('agrees with the picture: right is right, up is up', () => {
    // The far pair looks towards +z, where the right hand is on the -x side.
    const g: Gaze = { eyes: [[0, 1.5, -5]], yaw: [0], pitch: [0], near: [0], away: 1 }
    const p = project([-1, 2.5, 0], look(g, 0, 1), 1)
    expect(p.x).toBeCloseTo(p.y, 9)
    expect(p.x).toBeGreaterThan(0)
    expect(project([0, 1.5, -6], look(g, 0, 1), 1).x).toBe(Infinity)
  })
})

describe('calm', () => {
  it('does not move for small things', () => {
    const wobble = Array.from({ length: 200 }, (_, i) => 5 * Math.sin(i / 5))
    const out = calm(wobble, 12)
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(1e-9)
  })
  it('turns a sudden jump into a bounded turn, that starts before it', () => {
    const jump = Array.from({ length: 200 }, (_, i) => (i < 100 ? 0 : 90))
    const out = calm(jump, 12)
    expect(Math.max(...out.map((v, i) => (i ? (v - out[i - 1]!) * RATE : 0)))).toBeLessThanOrEqual(SPEED + 1e-6)
    expect(out[95]).toBeGreaterThan(1)
    expect(out.at(-1)).toBeCloseTo(78, 0)
  })
})
