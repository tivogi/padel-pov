/**
 * What a padel ball sounds like against each thing on a court, worked out sample by sample. Pure numbers: the same
 * code runs in the page, in the tests and in the script that writes WAV files.
 *
 * Each thing is a set of modes (a frequency and how fast it dies) pushed by a blow as long as the ball stays in
 * contact. The glass is the real pane: its modes come from its size and thickness, and from where the ball hit it.
 */
import type { Vec } from './point.ts'

export type Matter = 'racket' | 'glass' | 'mesh' | 'floor' | 'net'
export interface Blow {
  matter: Matter
  /** Metres per second at which the ball arrives, or leaves a racket. */
  speed: number
  at: Vec
  smash?: boolean
  seed?: number
}
interface Mode {
  f: number // hertz
  dies: number // seconds until it is 60 decibels under
  loud: number
}

/** Always the same numbers for the same seed: a point sounds the same twice, and no two hits sound alike. */
export function dice(seed: number): () => number {
  let s = (Math.imul(seed + 1, 2654435761) >>> 0) || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

/** The push of the ball: it grows faster than it lets go. It always adds one, whatever it lasts. */
function push(rate: number, lasts: number): Float64Array {
  const n = Math.max(2, Math.round(lasts * rate))
  const all = Float64Array.from({ length: n }, (_, i) => Math.sin(Math.PI * ((i + 0.5) / n) ** 0.72))
  const sum = all.reduce((a, b) => a + b, 0)
  return all.map((v) => v / sum)
}

/** Every mode is a pendulum with friction, moved by the same push. */
function ring(out: Float64Array, modes: Mode[], blow: Float64Array, rate: number, from = 0): void {
  for (const { f, dies, loud } of modes) {
    if (f > rate * 0.42) continue
    const w = (2 * Math.PI * f) / rate
    const r = 10 ** (-3 / (dies * rate))
    const [b1, b2] = [2 * r * Math.cos(w), -r * r]
    const gain = loud * Math.sin(w)
    let y1 = 0
    let y2 = 0
    const last = Math.min(out.length, from + blow.length + Math.ceil(dies * rate))
    for (let i = from; i < last; i++) {
      const k = i - from
      const y = b1 * y1 + b2 * y2 + (k < blow.length ? gain * blow[k]! : 0)
      y2 = y1
      y1 = y
      out[i]! += y
    }
  }
}

/** Air and grains: noise between two frequencies, with a way in and a way out. */
function hiss(out: Float64Array, rate: number, chance: () => number, o: { low: number; high: number; rises: number; dies: number; loud: number; from?: number }): void {
  const from = Math.round((o.from ?? 0) * rate)
  const last = Math.min(out.length, from + Math.ceil((o.rises + o.dies) * rate))
  const [a, b] = [1 - Math.exp((-2 * Math.PI * o.high) / rate), 1 - Math.exp((-2 * Math.PI * o.low) / rate)]
  let [h1, h2, l1, l2] = [0, 0, 0, 0]
  for (let i = from; i < last; i++) {
    const t = (i - from) / rate
    h1 += a * (chance() * 2 - 1 - h1)
    h2 += a * (h1 - h2)
    l1 += b * (h2 - l1)
    l2 += b * (h2 - l1 - l2)
    const shape = Math.min(1, t / o.rises) * 10 ** ((-3 * Math.max(0, t - o.rises)) / o.dies)
    out[i]! += (h2 - l1 - l2) * shape * o.loud
  }
}

/* ---------- glass ---------- */

/** Toughened glass of 12 millimetres, which is what back walls have. */
const GLASS = { young: 70e9, poisson: 0.23, dense: 2500, thick: 0.012 }
const STIFF = Math.sqrt((GLASS.young * GLASS.thick ** 2) / (12 * (1 - GLASS.poisson ** 2) * GLASS.dense))

/** The pane that the ball hits: its size, and the place of the blow measured from a corner. */
export function pane([x, y, z]: Vec): { wide: number; high: number; along: number; up: number } {
  const back = Math.abs(z) > 9.8
  const place = back ? x + 5 : Math.abs(z)
  const wide = 2
  // Posts every two metres: at the back from the corner, on the sides from the end.
  const along = ((place % wide) + wide) % wide
  return { wide, high: back || Math.abs(z) > 8 ? 3 : 2, along, up: y }
}

/** The modes of a plate held by its four sides, as strong as they move where the ball touches. */
export function panes(at: Vec, most = 1500): Mode[] {
  const { wide, high, along, up } = pane(at)
  const [x, y] = [Math.min(wide - 0.12, Math.max(0.12, along)), Math.min(high - 0.15, Math.max(0.15, up))]
  const modes: Mode[] = []
  for (let m = 1; m < 40; m++)
    for (let n = 1; n < 60; n++) {
      const f = (Math.PI / 2) * STIFF * ((m / wide) ** 2 + (n / high) ** 2)
      if (f > most) break
      if (f < 38) continue // nobody hears these from a pane
      // The rubber of the frame takes the ringing out: 4% of the energy in each turn, and more at the border.
      const dies = 6.9 / (Math.PI * f * 0.043 + 16)
      // A pane moves little air under a kilohertz, where bending waves are slower than sound.
      const air = Math.min(1, f / 1000) ** 0.95
      modes.push({ f, dies, loud: Math.sin((m * Math.PI * x) / wide) * Math.sin((n * Math.PI * y) / high) * air })
    }
  return modes
}

/* ---------- every thing ---------- */

/** Seconds that each sound needs. */
const LONG: Record<Matter, number> = { racket: 0.16, glass: 0.42, mesh: 0.6, floor: 0.16, net: 0.3 }
/** Under this speed the ball only rests. */
const REST = 0.7
/** A strong blow of each kind, in metres per second. A ball comes to the glass much slower than it leaves a racket. */
const STRONG: Record<Matter, number> = { racket: 20, glass: 11, mesh: 11, floor: 10, net: 14 }

export function strike({ matter, speed, at, smash = false, seed = 0 }: Blow, rate: number): Float32Array<ArrayBuffer> {
  const chance = dice(seed * 7 + matter.length)
  const some = (part: number) => 1 + (chance() * 2 - 1) * part
  const out = new Float64Array(Math.ceil(LONG[matter] * rate))
  /** 1 for a strong blow. */
  const force = Math.max(0, speed - REST) / (STRONG[matter] - REST)
  if (matter === 'racket') {
    // A face of fibre on foam, with holes: it answers around 800 or 1000 hertz and is over in 30 milliseconds.
    const hard = Math.min(1, force / 1.6)
    const tune = some(0.035)
    const bright = 0.55 + 0.9 * hard + (smash ? 0.35 : 0)
    const modes = ([
      [205, 0.05, 0.16], [455, 0.046, 0.42], [805, 0.042, 1], [1010, 0.037, 1.05 * bright],
      [1490, 0.026, 0.95 * bright], [2280, 0.017, 0.9 * bright ** 1.5], [3350, 0.011, 0.7 * bright ** 2],
    ] as const).map(([f, dies, loud]) => ({ f: f * tune * some(0.012), dies: dies * some(0.1), loud: loud * some(0.12) }))
    ring(out, modes, push(rate, 0.0009 - 0.0004 * hard), rate)
    hiss(out, rate, chance, { low: 1300, high: 5200, rises: 0.0002, dies: 0.012, loud: 0.7 * bright })
  } else if (matter === 'glass') {
    ring(out, panes(at), push(rate, 0.0026 - 0.0009 * Math.min(1, force)), rate)
    // Felt on glass: a dry tick at the first touch.
    const dry = Math.min(1.3, 0.35 + 0.75 * force)
    ring(out, [{ f: 1180 * some(0.05), dies: 0.014, loud: 0.6 * dry }, { f: 2650 * some(0.05), dies: 0.008, loud: 0.8 * dry }], push(rate, 0.0005), rate)
    hiss(out, rate, chance, { low: 1600, high: 5000, rises: 0.0002, dies: 0.008, loud: 1.6 * dry })
    // The pane shakes its frame: a few small knocks of steel that come late and leave soon.
    const steel = [1430, 2210, 3170, 4120].map((f) => f * some(0.06))
    for (let t = 0.013 + chance() * 0.012, left = 1; t < 0.17; t += 0.011 + chance() * 0.027, left *= 0.68)
      ring(out, steel.map((f) => ({ f, dies: 0.035 + chance() * 0.03, loud: 0.16 * force ** 0.5 * left * chance() })), push(rate, 0.0004), rate, Math.round(t * rate))
  } else if (matter === 'mesh') {
    // Welded wire in a frame of tubes: nothing is in tune with anything, and everything touches its neighbour.
    const wires = Array.from({ length: 34 }, () => {
      const f = 700 * 8 ** chance()
      return { f, dies: 0.06 + chance() * 0.16, loud: 0.13 * (0.4 + chance()) * (f / 1000) ** 0.6 }
    })
    const tubes = [{ f: 236, dies: 0.16, loud: 0.1 }, { f: 394, dies: 0.13, loud: 0.12 }]
    ring(out, [...tubes, ...wires], push(rate, 0.0005), rate)
    for (let t = 0.008 + chance() * 0.01, left = 0.8; t < 0.34; t += 0.009 + chance() * 0.03, left *= 0.8)
      ring(out, wires.filter(() => chance() < 0.4).map((w) => ({ ...w, dies: w.dies * 0.6, loud: w.loud * left * 1.4 })), push(rate, 0.0005), rate, Math.round(t * rate))
  } else if (matter === 'floor') {
    // Carpet with sand over concrete: the ball says more than the floor.
    ring(out, [{ f: 112 * some(0.05), dies: 0.075, loud: 0.3 }, { f: 205 * some(0.05), dies: 0.06, loud: 0.7 }, { f: 415 * some(0.05), dies: 0.045, loud: 1.3 }], push(rate, 0.0019), rate)
    hiss(out, rate, chance, { low: 1700, high: 5600, rises: 0.003, dies: 0.075, loud: 0.42 })
  } else {
    // Cord and a white band: cloth, and a cable that hardly moves.
    ring(out, [{ f: 96, dies: 0.2, loud: 0.12 }, { f: 151, dies: 0.15, loud: 0.12 }], push(rate, 0.006), rate)
    hiss(out, rate, chance, { low: 260, high: 1500, rises: 0.007, dies: 0.13, loud: 1.6 })
  }
  return level(out, matter, force * some(0.1), smash, rate)
}

/** The loudest 30 milliseconds of a strong blow, in decibels under the most that a speaker can say. */
const LEVEL: Record<Matter, number> = { racket: -20, glass: -19, mesh: -23, floor: -28, net: -30 }

function level(raw: Float64Array, matter: Matter, force: number, smash: boolean, rate: number): Float32Array<ArrayBuffer> {
  const wide = Math.round(0.03 * rate)
  let [sum, most] = [0, 1e-12]
  raw.forEach((v, i) => (most = Math.max(most, (sum += v * v - (i < wide ? 0 : raw[i - wide]! ** 2)))))
  // Twice the speed is not twice as loud here: on a phone the soft touches have to be there too.
  const wanted = 10 ** (LEVEL[matter] / 20) * force ** 0.66 * (smash ? 1.2 : 1)
  const gain = wanted / Math.sqrt(most / wide)
  const fade = Math.ceil(raw.length * 0.12)
  // The highest peaks bend instead of breaking.
  return Float32Array.from(raw, (v, i) => Math.tanh(v * gain) * Math.min(1, (raw.length - i) / fade))
}

/* ---------- people ---------- */

/** Hands that start together and stop one by one. */
export function applause(rate: number, long: number, seed: number): Float32Array<ArrayBuffer> {
  const chance = dice(seed)
  const out = new Float64Array(Math.ceil(long * rate))
  const people = Array.from({ length: 60 }, () => ({
    from: 0.12 + 0.5 * chance() ** 1.5,
    until: long * (0.35 + 0.55 * chance()),
    pace: 0.17 + 0.09 * chance(),
    f: 700 * 2.6 ** chance(),
    far: 0.25 + 0.75 * chance() ** 2,
  }))
  const blow = push(rate, 0.0008)
  for (const p of people)
    for (let t = p.from; t < Math.min(p.until, long - 0.12); t += p.pace * (0.93 + 0.14 * chance())) {
      const tired = Math.min(1, (p.until - t) / 0.7)
      const loud = p.far * tired * (0.7 + 0.6 * chance())
      ring(out, [{ f: p.f * (0.96 + 0.08 * chance()), dies: 0.02, loud }, { f: p.f * 2.3, dies: 0.011, loud: loud * 0.45 }], blow, rate, Math.round(t * rate))
      hiss(out, rate, chance, { from: t, low: 900, high: 4200, rises: 0.0004, dies: 0.014, loud: loud * 0.5 })
    }
  return even(out, 0.9)
}

/** People talking low, too many to understand anyone. It can go round without a seam. */
export function murmur(rate: number, long: number, seed: number): Float32Array<ArrayBuffer> {
  const chance = dice(seed)
  const n = Math.ceil(long * rate)
  const out = new Float64Array(n)
  for (let voice = 0; voice < 14; voice++) {
    const f = 260 * 3.4 ** chance()
    const pole = Math.exp((-Math.PI * f * 0.5) / rate)
    const [b1, b2] = [2 * pole * Math.cos((2 * Math.PI * f) / rate), -pole * pole]
    // Whole turns in the loop: syllables, and sentences that begin and end.
    const [talks, rests] = [Math.round((2.6 + 2.6 * chance()) * long), Math.round((0.15 + 0.3 * chance()) * long) || 1]
    const [p, q] = [chance() * 7, chance() * 7]
    let [y1, y2] = [0, 0]
    for (let i = -2000; i < n; i++) {
      const y = b1 * y1 + b2 * y2 + (chance() * 2 - 1)
      y2 = y1
      y1 = y
      if (i < 0) continue
      const turn = (2 * Math.PI * i) / n
      out[i]! += y * (0.35 + 0.65 * Math.max(0, Math.sin(turn * talks + p))) * Math.max(0, 0.35 + 0.65 * Math.sin(turn * rests + q)) * (1 - pole)
    }
  }
  // The two ends are one over the other.
  const seam = Math.round(rate * 0.4)
  const loop = out.slice(0, n - seam)
  for (let i = 0; i < seam; i++) {
    const k = i / seam
    loop[i] = loop[i]! * Math.sqrt(k) + out[n - seam + i]! * Math.sqrt(1 - k)
  }
  return even(loop, 0.5)
}

const even = (raw: Float64Array, peak: number): Float32Array<ArrayBuffer> => {
  const most = raw.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9)
  return Float32Array.from(raw, (v) => (v / most) * peak)
}

/** An open court with glass around: four early walls and a tail that is gone in half a second. */
export function hall(rate: number, seed: number): Float32Array<ArrayBuffer> {
  const chance = dice(seed)
  const out = new Float64Array(Math.ceil(0.62 * rate))
  let low = 0
  for (let i = Math.round(0.012 * rate); i < out.length; i++) {
    const t = i / rate
    low += 0.33 * (chance() * 2 - 1 - low)
    out[i] = low * 0.16 * 10 ** ((-3 * t) / 0.52)
  }
  for (const [t, loud] of [[0.0137, 0.5], [0.0211, 0.42], [0.0318, 0.34], [0.0463, 0.24]] as const)
    for (let k = 0; k < 8; k++) out[Math.round((t * (0.97 + 0.06 * chance())) * rate) + k]! += loud * (1 - k / 8) * 0.25
  return Float32Array.from(out)
}
