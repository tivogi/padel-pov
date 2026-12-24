import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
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
