import { describe, expect, it } from 'vitest'
import { type Box, settle, shared, type Wanted } from '../src/labels.ts'

/** The same ones every time. */
function dice(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}
const court = (random: () => number, wide: number, tall: number, [width, height]: [number, number]): { wanted: Wanted[]; ball: Box } => {
  const wanted = [0, 1, 2, 3].map((i): Wanted => {
    const far = i < 2
    const size = tall * (far ? 0.08 : 0.17)
    const x = wide * (0.3 + 0.4 * random())
    const y = tall * (far ? 0.28 + 0.14 * random() : 0.45 + 0.25 * random())
    return { body: { left: x - size * 0.3, right: x + size * 0.3, top: y, bottom: y + size }, width, height, far }
  })
  const [x, y] = [wide * (0.25 + 0.5 * random()), tall * (0.2 + 0.6 * random())]
  return { wanted, ball: { left: x - 13, right: x + 13, top: y - 13, bottom: y + 13 } }
}

describe('labels', () => {
  it.each([
    ['a phone', 390, 500, [32, 26]],
    ['a small phone', 320, 290, [32, 26]],
    ['a phone on its side', 844, 250, [32, 26]],
    ['a tablet', 768, 780, [165, 28]],
    ['a computer', 1440, 680, [165, 28]],
  ] as const)('never share a place nor hide the ball on %s', (_, wide, tall, size) => {
    const random = dice(7)
    for (let n = 0; n < 400; n++) {
      const { wanted, ball } = court(random, wide, tall, [...size])
      const spots = settle(wanted, [{ box: ball, weight: 60 }], wide, tall)
      spots.forEach(({ box, under }, i) => {
        expect(box.left).toBeGreaterThanOrEqual(0)
        expect(box.right).toBeLessThanOrEqual(wide)
        expect(box.top).toBeGreaterThanOrEqual(0)
        expect(box.bottom).toBeLessThanOrEqual(tall)
        expect(shared(box, ball)).toBe(0)
        if (wanted[i]!.far) expect(under).toBe(false)
        spots.forEach((other, k) => k > i && expect(shared(box, other.box)).toBe(0))
      })
    }
  })

  it('go over the head when nothing is in the way', () => {
    const body = { left: 100, right: 144, top: 200, bottom: 280 }
    const [one] = settle([{ body, width: 60, height: 20, far: false }], [], 400, 400)
    expect(one).toMatchObject({ under: false, stem: 9, shift: 0 })
  })

  it('do not jump to and fro for a small gain', () => {
    const body = { left: 100, right: 144, top: 200, bottom: 280 }
    const wanted = [{ body, width: 60, height: 20, far: false }]
    const under = settle(wanted, [{ box: { left: 110, right: 136, top: 176, bottom: 196 }, weight: 60 }], 400, 400)
    expect(under[0]!.under || under[0]!.stem > 9).toBe(true)
    expect(settle(wanted, [], 400, 400, under)).toEqual(under)
  })
})
