import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BrokenPoint, check, material, Point } from '../src/point.ts'
import { score } from '../src/sound.ts'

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

  it('begins before the serve and goes on after the point is won', () => {
    const { bounces, ending, hits, ball } = point.file
    expect(point.serve).toBeGreaterThan(0.3) // the videos begin no earlier
    expect(point.end - point.decided).toBeGreaterThan(1.9)
    expect(point.decided).toBeGreaterThan(hits.at(-1)!.time)
    expect(ball.from.map((f) => f.by)).toEqual(['marks', 'flight', 'physics'])
    expect(point.by(point.serve + 0.1)).toBe('flight')
    expect(point.by(point.end)).toBe('physics')
    for (const b of bounces) expect(!!b.after, `${b.time}`).toBe(b.time > ending.at! + 1e-3)
  })

  it('has something to hear at every hit and at every bounce, and each wall sounds as what it is', () => {
    const cues = score(point)
    const net = point.file.ending.how === 'net' ? 1 : 0
    expect(cues).toHaveLength(point.file.hits.length + point.file.bounces.length + net)
    cues.forEach((c, i) => {
      expect(c.speed, `${c.time} ${c.matter}`).toBeGreaterThan(0)
      expect(c.speed, `${c.time} ${c.matter}`).toBeLessThan(62)
      if (i) expect(c.time).toBeGreaterThanOrEqual(cues[i - 1]!.time)
      if (c.matter === 'glass') expect(c.at[1]).toBeLessThanOrEqual(3)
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

describe('the walls', () => {
  it('are glass and mesh where the rules put them', () => {
    expect(material('floor', [0, 0, 0])).toBe('floor')
    expect(material('near', [1, 2.9, 9.97])).toBe('glass')
    expect(material('far', [1, 3.4, -9.97])).toBe('mesh')
    expect(material('left', [-4.97, 1.5, 7])).toBe('glass')
    expect(material('left', [-4.97, 2.4, 7])).toBe('mesh')
    expect(material('right', [4.97, 2.4, -9])).toBe('glass')
    expect(material('right', [4.97, 0.5, 2])).toBe('mesh')
  })
})

describe('a file that is not right', () => {
  const good = read(files[0]!)
  it.each([
    ['another version', { ...good, version: 1 }],
    ['three players', { ...good, players: good.players.slice(1) }],
    ['a short ball', { ...good, ball: { ...good.ball, path: good.ball.path.slice(3) } }],
    ['no hits', { ...good, hits: [] }],
    ['won before its last hit', { ...good, ending: { ...good.ending, at: 0.2 } }],
    ['no ending', { ...good, ending: undefined }],
    ['hits in disorder', { ...good, hits: good.hits.toReversed() }],
  ])('is refused: %s', (_, bad) => {
    expect(() => check(bad)).toThrow(BrokenPoint)
  })
})
