import { describe, expect, it } from 'vitest'
import { hear } from '../e2e/wav.ts'
import { applause, type Blow, hall, murmur, pane, panes, strike } from '../src/impact.ts'

const RATE = 48000
const blow = (b: Partial<Blow>): Blow => ({ matter: 'racket', speed: 20, at: [1.3, 0.8, 9.97], ...b })
const of = (b: Partial<Blow>) => hear(strike(blow(b), RATE), RATE)
const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length
/** The same blow with twelve different throws of the dice. */
const many = (b: Partial<Blow>) => Array.from({ length: 12 }, (_, seed) => of({ ...b, seed }))

describe('the glass', () => {
  it('has the modes of a pane of 12 millimetres, two metres wide and three high', () => {
    const all = panes([1.3, 0.8, 9.97])
    // Thin plate: the density of modes is the same everywhere, surface over 3.6 times what a wave is stiff.
    expect(all.length).toBeGreaterThan(180)
    expect(all.length).toBeLessThan(260)
    expect(Math.min(...all.map((m) => m.f))).toBeGreaterThan(38)
  })
  it('knows which pane it is', () => {
    expect(pane([1.3, 0.8, 9.97])).toMatchObject({ wide: 2, high: 3, up: 0.8 })
    expect(pane([4.97, 0.8, 7]).high).toBe(2)
    expect(pane([4.97, 0.8, -9]).high).toBe(3)
  })
  it('is a dull thud and not a glass of wine: low, and gone before a fifth of a second', () => {
    for (const x of [-4.2, -1.9, 0.3, 1.3, 3.6])
      for (const y of [0.3, 0.9, 1.7]) {
        const h = of({ matter: 'glass', speed: 14, at: [x, y, 9.97] })
        expect(h.centre, `${x} ${y}`).toBeGreaterThan(280)
        expect(h.centre, `${x} ${y}`).toBeLessThan(800)
        expect(h.half[0]).toBeGreaterThan(120)
        expect(h.half[1]).toBeLessThan(1000)
        expect(h.tail).toBeGreaterThan(60)
        expect(h.tail).toBeLessThan(230)
      }
  })
  it('sounds different in every place', () => {
    const [a, b] = [strike(blow({ matter: 'glass', at: [1.3, 0.8, 9.97] }), RATE), strike(blow({ matter: 'glass', at: [0.4, 1.4, 9.97] }), RATE)]
    const dot = (x: Float32Array, y: Float32Array) => x.reduce((s, v, i) => s + v * y[i]!, 0)
    expect(Math.abs(dot(a, b)) / Math.sqrt(dot(a, a) * dot(b, b))).toBeLessThan(0.6)
  })
})

describe('the racket', () => {
  it('is short and dry, with its energy where it was measured on a court: around 800 and 1000 hertz', () => {
    for (const h of many({ speed: 22 })) {
      expect(h.half[0]).toBeGreaterThan(350)
      expect(h.half[1]).toBeLessThan(1250)
      expect(h.gone).toBeLessThanOrEqual(30)
      expect(h.tail).toBeLessThanOrEqual(60)
    }
  })
  it('is brighter and louder in a smash, and softer in a volley', () => {
    const [volley, drive, smash] = [many({ speed: 11 }), many({ speed: 22 }), many({ speed: 36, smash: true })]
    const centre = (all: typeof volley) => mean(all.map((h) => h.centre))
    const level = (all: typeof volley) => mean(all.map((h) => h.level))
    expect(centre(drive)).toBeGreaterThan(centre(volley) * 1.05)
    expect(centre(smash)).toBeGreaterThan(centre(drive) * 1.1)
    expect(level(drive)).toBeGreaterThan(level(volley) + 2.5)
    expect(level(smash)).toBeGreaterThan(level(drive) + 2)
  })
  it('is never twice the same, and always the same for the same hit', () => {
    expect(strike(blow({ seed: 1 }), RATE)).not.toEqual(strike(blow({ seed: 2 }), RATE))
    expect(strike(blow({ seed: 1 }), RATE)).toEqual(strike(blow({ seed: 1 }), RATE))
  })
})

describe('the rest of the court', () => {
  it('has a floor lower and softer than everything, a net of cloth, and a mesh that rattles', () => {
    // Each one at the speed that is usual in these points.
    const [racket, glass, mesh, floor, net] = [
      of({ matter: 'racket', speed: 18 }), of({ matter: 'glass', speed: 7 }), of({ matter: 'mesh', speed: 6 }), of({ matter: 'floor', speed: 6.5 }), of({ matter: 'net', speed: 14 }),
    ] as const
    expect(floor.centre).toBeLessThan(glass.centre)
    expect(floor.level).toBeLessThan(Math.min(racket.level, glass.level) - 4)
    expect(Math.abs(racket.level - glass.level)).toBeLessThan(5)
    expect(net.level).toBeLessThan(racket.level - 8)
    expect(mesh.centre).toBeGreaterThan(glass.centre * 1.3)
    expect(mesh.tail).toBeGreaterThan(glass.tail * 1.5)
  })
  it.each([16000, 44100, 48000])('is made at %i samples per second without going over the limit', (rate) => {
    for (const matter of ['racket', 'glass', 'mesh', 'floor', 'net'] as const)
      for (const speed of [0.5, 3, 20, 60]) {
        const s = strike(blow({ matter, speed, smash: speed > 40 }), rate)
        expect(s.every((v) => Math.abs(v) <= 1)).toBe(true)
        expect(Math.abs(s.at(-1)!)).toBeLessThan(0.002)
      }
  })
})

describe('the people', () => {
  it('clap for less than their time and stop alone', () => {
    const s = applause(24000, 3.4, 9)
    expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(0.9)
    expect(Math.max(...s.slice(-1200).map(Math.abs))).toBeLessThan(0.02)
  })
  it('talk in a loop without a seam', () => {
    const s = murmur(12000, 5.5, 3)
    const steps = s.slice(1).map((v, i) => Math.abs(v - s[i]!))
    expect(Math.abs(s[0]! - s.at(-1)!)).toBeLessThan(Math.max(...steps) * 1.5)
  })
  it('are in the open air: nothing is left after half a second', () => {
    const h = hall(48000, 11)
    const energy = (from: number, to: number) => h.slice(from * 48000, to * 48000).reduce((s, v) => s + v * v, 0)
    expect(energy(0.45, 0.62)).toBeLessThan(energy(0, 0.1) * 1e-3)
  })
})
