import { describe, expect, it } from 'vitest'
import { COPY } from '../src/copy.ts'
import { fitting, row } from '../src/rally.ts'

describe('names on the line of time', () => {
  it('stay inside and never touch', () => {
    const marks = [0, 30, 62, 90, 118, 215].map((at, i) => ({ at, width: 48, above: i % 2 === 0 }))
    const starts = fitting(marks, 220)
    const shown = starts.flatMap((s, i) => (s === null ? [] : [{ s, above: marks[i]!.above }]))
    for (const { s } of shown) {
      expect(s).toBeGreaterThanOrEqual(4)
      expect(s + 48).toBeLessThanOrEqual(216)
    }
    for (const side of [true, false]) {
      const row = shown.filter((x) => x.above === side).map((x) => x.s)
      row.forEach((s, i) => i && expect(s - row[i - 1]!).toBeGreaterThanOrEqual(56))
    }
    expect(starts[0]).toBe(4)
  })
  it('always have a place for the stroke of this moment', () => {
    const marks = [0, 30, 62, 90, 118, 215].map((at) => ({ at, width: 48, above: true }))
    marks.forEach((_, now) => {
      const starts = fitting(marks, 220, now)
      expect(starts[now]).not.toBeNull()
      const shown = starts.filter((s) => s !== null)
      shown.forEach((s, i) => i && expect(s - shown[i - 1]!).toBeGreaterThanOrEqual(56))
    })
  })
  it('puts the far side on top', () => {
    expect(row(-9)).toBeLessThan(row(0))
    expect(row(9)).toBeGreaterThan(row(0))
  })
})

describe('words', () => {
  it('are the same ones in both languages', () => {
    expect(Object.keys(COPY.en)).toEqual(Object.keys(COPY.es))
  })
  it('do not promise a speed that is not known', () => {
    expect(COPY.es.hit('Serve', 2, true, Number.NaN)).toBe('Saque de la jugadora 2')
    expect(COPY.en.hit('Smash', 1, false, 91.6)).toBe('Smash by player 1, about 92 km/h')
  })
})
