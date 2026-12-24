import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { at, calm, gaze, RATE, SPEED } from '../src/gaze.ts'
import { BrokenPoint, check, Point } from '../src/point.ts'

const folder = new URL('../public/points/', import.meta.url)
const files = readdirSync(folder).filter((f) => f.endsWith('.json'))
const read = (f: string) => JSON.parse(readFileSync(new URL(f, folder), 'utf8'))
const points = files.map((f) => [f, new Point(check(read(f)))] as const)
const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)

describe.each(points)('%s', (_name, point) => {
  it('has the ball where each hit says, and it crosses the net after it', () => {
    const { hits } = point.file
    hits.forEach((h, i) => {
      expect(distance(point.ball(h.time)!, h.at)).toBeLessThan(0.35)
      const side = point.file.players[h.player]!.side === 'far' ? -1 : 1
      expect(Math.sign(h.at[2])).toBe(side)
      if (i) expect(point.file.players[h.player]!.side).not.toBe(point.file.players[hits[i - 1]!.player]!.side)
    })
  })

  it('gives believable speeds', () => {
    point.file.hits.forEach((_, i) => {
      const speed = point.speed(i)
      expect(speed).toBeGreaterThan(12) // a drop shot from the net
      expect(speed).toBeLessThan(220)
    })
  })

  it('never jumps: bodies and ball move at human and ball speeds', () => {
    const a = new Float64Array(36)
    const b = new Float64Array(36)
    const speeds: number[] = []
    for (let t = 0; t < point.end - 0.02; t += 0.02) {
      const [p, q] = [point.ball(t), point.ball(t + 0.02)]
      if (p && q) expect(distance(p, q) / 0.02).toBeLessThan(65)
      for (let i = 0; i < 4; i++) {
        if (!point.sees(i, t) || !point.sees(i, t + 0.02)) continue
        point.joints(i, t, a)
        point.joints(i, t + 0.02, b)
        const hips = distance([a[18]!, a[19]!, a[20]!], [b[18]!, b[19]!, b[20]!]) / 0.02
        speeds.push(hips)
      }
    }
    speeds.sort((x, y) => x - y)
    expect(speeds[Math.floor(speeds.length * 0.99)]).toBeLessThan(8)
    expect(speeds.at(-1)).toBeLessThan(14)
  })

  it('is watched without making anyone sick', () => {
    for (let i = 0; i < 4; i++) {
      const g = gaze(point, i)
      for (const track of [g.yaw, g.pitch]) {
        const fastest = Math.max(...track.map((v, k) => (k ? Math.abs(v - track[k - 1]!) * RATE : 0)))
        expect(fastest).toBeLessThanOrEqual(SPEED + 1e-6)
      }
      expect(Math.max(...g.yaw.map(Math.abs))).toBeLessThan(75)
      expect(Math.min(...g.eyes.map((e) => e[1]))).toBeGreaterThan(1.3)
      expect(Math.max(...g.eyes.map((e) => e[1]))).toBeLessThan(2)
    }
  })

  it('keeps in view the ball that is ahead', () => {
    for (let i = 0; i < 4; i++) {
      const g = gaze(point, i)
      const away = point.file.players[i]!.side === 'far' ? 1 : -1
      let seen = 0
      let total = 0
      for (let t = 0; t < point.end; t += 0.04) {
        const ball = point.ball(t)
        if (!ball) continue
        const [x, , z] = g.eyes[Math.round(t * RATE)]!
        const ahead = (ball[2] - z) * away
        if (ahead < 1) continue // beside or behind: nobody can look there
        const angle = (Math.atan2((ball[0] - x) * -away, ahead) * 180) / Math.PI
        total++
        if (Math.abs(angle - at(g.yaw, t)) < 45) seen++
      }
      expect(seen / total).toBeGreaterThan(0.93)
    }
  })
})

describe('a file that is not right', () => {
  const good = read(files[0]!)
  it.each([
    ['another version', { ...good, version: 1 }],
    ['three players', { ...good, players: good.players.slice(1) }],
    ['a short ball', { ...good, ball: { ...good.ball, path: good.ball.path.slice(3) } }],
    ['no hits', { ...good, hits: [] }],
    ['no ending', { ...good, ending: undefined }],
    ['hits in disorder', { ...good, hits: good.hits.toReversed() }],
  ])('is refused: %s', (_, bad) => {
    expect(() => check(bad)).toThrow(BrokenPoint)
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
