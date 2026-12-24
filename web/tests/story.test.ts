import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COPY } from '../src/copy.ts'
import { flat, lens } from '../src/flat.ts'
import { check, Point, type PointFile, type Stroke } from '../src/point.ts'
import { type Story, story, winners } from '../src/story.ts'

const read = (name: string): PointFile => check(JSON.parse(readFileSync(new URL(`../public/points/${name}.json`, import.meta.url), 'utf8')))
const evidence = JSON.parse(readFileSync(new URL('../../docs/evaluation.json', import.meta.url), 'utf8'))
const made = (strokes: Stroke[], how: PointFile['ending']['how']): Story =>
  story({ hits: strokes.map((stroke, i) => ({ time: i, player: 0, stroke, sure: 1, at: [0, 1, 0] })), ending: { how, won: 'far' } })

describe('the story of a point', () => {
  it('is the one of its last strokes', () => {
    expect(made(['Serve', 'Smash'], 'in')).toEqual({ kind: 'smash', which: 1, of: 1 })
    expect(made(['Serve', 'Smash', 'Backhand', 'Smash'], 'in')).toEqual({ kind: 'smash', which: 2, of: 2 })
    expect(made(['Serve', 'Smash', 'Forehand'], 'in')).toEqual({ kind: 'answer' })
    expect(made(['Serve', 'Smash', 'Forehand', 'Forehand'], 'in')).toEqual({ kind: 'winner' })
    expect(made(['Serve', 'Smash'], 'net')).toEqual({ kind: 'net' })
    expect(made(['Serve'], 'unseen')).toEqual({ kind: 'unseen' })
  })

  it('names the four points without two that sound the same', () => {
    for (const t of [COPY.es, COPY.en]) {
      const names = ['men-1', 'women-1', 'women-2', 'men-2'].map((n) => {
        const file = read(n)
        return t.point(n.startsWith('women'), file.hits.length, story(file))
      })
      expect(new Set(names).size).toBe(4)
      for (const n of names) expect(n).not.toMatch(/undefined|NaN/)
    }
    expect(COPY.es.point(false, 7, { kind: 'smash', which: 1, of: 1 })).toBe('Final masculina: 7 golpes, lo define un remate')
    expect(COPY.es.point(false, 12, { kind: 'smash', which: 3, of: 3 })).toBe('Final masculina: 12 golpes, lo define el tercer remate')
    expect(COPY.en.point(true, 10, { kind: 'net' })).toBe('Women’s final: 10 shots, it ends in the net')
    expect(COPY.es.point(true, 0, null)).toBe('Final femenina')
  })

  it('says who wins only when the flight says it', () => {
    const file = read('women-2')
    expect(winners({ ...file, ending: { how: 'net', won: 'far' } })).toEqual([1, 2])
    expect(winners({ ...file, ending: { how: 'in', won: 'near' } })).toEqual([3, 4])
    expect(COPY.es.end('net', [1, 2], true)).toBe('Se queda en la red. Ganan las jugadoras 1 y 2.')
    expect(COPY.es.end('in', [3, 4], false)).toBe('Nadie la devuelve. Ganan los jugadores 3 y 4.')
    expect(COPY.en.end('out', [3, 4], false)).toBe('Out. Players 3 and 4 win the point.')
    expect(COPY.es.end('unseen', winners({ ...file, ending: { how: 'unseen', won: null } }), true)).toBe('Hasta acá lo vio la cámara.')
  })
})

describe('the explanation', () => {
  it('has no number of its own: all of them come from the evaluation', () => {
    const digits = (html: string) => (html.match(/<ul class="proof">[\s\S]*?<\/ul>/)![0].replace(/<[^>]+>/g, ' ').match(/\d+(?:[.,]\d+)*/g) ?? [])
    // Every figure of the evaluation is changed: the only ones that stay are F1 (twice), "1 is perfect" and "95% confidence".
    const other = JSON.parse(JSON.stringify(evidence), (_, v) => (typeof v === 'number' ? v * 0.5 + 0.0131 : v))
    for (const t of [COPY.es, COPY.en]) {
      const [now, then] = [digits(t.panel(evidence)), digits(t.panel(other))]
      expect(now.length).toBe(then.length)
      expect(now.length).toBeGreaterThan(14)
      expect(now.filter((n, i) => n === then[i]).sort()).toEqual(['1', '1', '1', '95'])
    }
  })
})

describe('the flat frame', () => {
  const file = read('men-1')
  it('looks through the camera of the match', () => {
    const see = lens(file.camera)
    expect(see(file.camera.looks_at)![0]).toBeCloseTo(80, 5)
    expect(see(file.camera.looks_at)![1]).toBeCloseTo(45, 5)
    // The far side is up and the right of the court is on the right.
    expect(see([0, 0, -9])![1]).toBeLessThan(see([0, 0, 9])![1])
    expect(see([4, 0, 0])![0]).toBeGreaterThan(see([-4, 0, 0])![0])
    for (const corner of [[-5, 0, -10], [5, 0, -10], [5, 0, 10], [-5, 0, 10]] as const) {
      const [x, y] = see([...corner])!
      expect(x).toBeGreaterThan(12)
      expect(x).toBeLessThan(148)
      expect(y).toBeGreaterThan(11)
      expect(y).toBeLessThan(87.5)
    }
  })
  it('has the ball and only the bodies that were seen', () => {
    const drawn = flat(new Point(file), 1.5)
    expect(drawn.match(/class="ball"/g)).toHaveLength(1)
    expect(drawn.match(/class="joint"/g)!.length % 12).toBe(0)
    expect(drawn).not.toContain('NaN')
  })
})
