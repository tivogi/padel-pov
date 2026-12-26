/** One point of padel, as `contracts/match.schema.json` says, and where everything is at any moment. */

export type Vec = [number, number, number]
export type Stroke = 'Serve' | 'Smash' | 'Forehand' | 'Backhand' | 'Other'
export type Surface = 'floor' | 'left' | 'right' | 'far' | 'near'
export interface Player {
  side: 'far' | 'near'
  height: number
  hand: 'left' | 'right'
  feet: ([number, number] | null)[]
  eyes: (Vec | null)[]
  joints: (Vec[] | null)[]
}
export interface Hit {
  time: number
  player: number
  stroke: Stroke
  sure: number
  at: Vec
}
export interface Bounce {
  time: number
  surface: Surface
  at: Vec
  /** The point was already won: from here on nobody marked anything, and the ball only obeys physics. */
  after?: boolean
}
/** What the ball did after the last hit, and the pair that wins by the rules. Nobody marked it: it comes from the flight. */
export interface Ending {
  /** Seconds: when it touches the net, or a wall before the floor, or after a good bounce the floor again. */
  at: number | null
  how: 'net' | 'in' | 'out' | 'unseen'
  won: 'far' | 'near' | null
}
export interface PointFile {
  version: 4
  source: { name: string; credit: string; licence: string; url: string; first_frame: number }
  fps: number
  frames: number
  court: { width: number; length: number; net: number; glass: number; fence: number }
  camera: { at: Vec; looks_at: Vec; vertical_fov: number }
  players: Player[]
  ball: {
    every: number
    path: (Vec | null)[]
    seen: boolean[]
    /** Out of what each stretch comes, one after the other: its marks before the serve, the solved flights, and only physics. */
    from: { until: number; by: 'marks' | 'flight' | 'physics' }[]
  }
  hits: Hit[]
  bounces: Bounce[]
  ending: Ending
}

/** What is in each place of a court: the mesh goes over the glass, and it is all there is at both sides of the net. */
export function material(surface: Surface, [, y, z]: Vec): 'floor' | 'glass' | 'mesh' {
  if (surface === 'floor') return 'floor'
  if (surface === 'far' || surface === 'near') return y > 3 ? 'mesh' : 'glass'
  const deep = Math.abs(z)
  return deep < 6 || y > (deep < 8 ? 2 : 3) ? 'mesh' : 'glass'
}

/** Shoulders, elbows, wrists, hips, knees and ankles; left first. */
export const JOINTS = 12
export const [L_SHO, R_SHO, L_ELB, R_ELB, L_WRI, R_WRI, L_HIP, R_HIP, L_KNE, R_KNE, L_ANK, R_ANK] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
] as const
/** The thread that joins the dots. */
export const LINKS = [
  [L_SHO, R_SHO], [L_SHO, L_ELB], [L_ELB, L_WRI], [R_SHO, R_ELB], [R_ELB, R_WRI], [L_SHO, L_HIP],
  [R_SHO, R_HIP], [L_HIP, R_HIP], [L_HIP, L_KNE], [L_KNE, L_ANK], [R_HIP, R_KNE], [R_KNE, R_ANK],
] as const

export class BrokenPoint extends Error {}

/** Refuses a file that would make the page draw nonsense. */
export function check(data: unknown): PointFile {
  const d = data as PointFile
  const fail = (why: string): never => {
    throw new BrokenPoint(why)
  }
  if (d?.version !== 4) fail('this page reads version 4')
  if (d.players?.length !== 4) fail('a point has four players')
  for (const p of d.players)
    for (const list of [p.feet, p.eyes, p.joints]) if (list.length !== d.frames) fail('one entry per frame')
  if (d.ball.path.length !== (d.frames - 1) * d.ball.every + 1) fail('the ball misses some moments')
  if (!d.hits.length || d.hits.some((h, i) => i && h.time <= d.hits[i - 1]!.time)) fail('hits are not in order')
  if (!['net', 'in', 'out', 'unseen'].includes(d.ending?.how)) fail('the point does not say how it ends')
  const { at, how } = d.ending
  if (how !== 'unseen' && !(at! > d.hits.at(-1)!.time && at! <= (d.frames - 1) / d.fps + 1e-6)) fail('the point is won after its last hit')
  if (!d.ball.from?.length) fail('the ball does not say where it comes from')
  return d
}

/** Four known values around a moment, and how far between the middle two. */
interface Around {
  a: number
  b: number
  before: number
  after: number
  share: number
}

export class Point {
  /** The first hit, the moment when the point is won, and the last picture. */
  readonly serve: number
  readonly decided: number
  readonly end: number
  readonly file: PointFile
  private readonly known: number[][]

  constructor(file: PointFile) {
    this.file = file
    this.end = (file.frames - 1) / file.fps
    this.serve = file.hits[0]!.time
    this.decided = file.ending.at ?? this.end
    this.known = file.players.map((p) => p.joints.flatMap((j, i) => (j ? [i] : [])))
  }

  /** Whether the camera had this player at that moment. */
  sees(player: number, time: number): boolean {
    return !!this.file.players[player]!.joints[this.frame(time)]
  }

  /** Whether the ball was visible, or only the physics says it was there. */
  seesBall(time: number): boolean {
    return this.file.ball.seen[this.frame(time)]!
  }

  private frame(time: number): number {
    return Math.min(this.file.frames - 1, Math.max(0, Math.round(time * this.file.fps)))
  }

  /** The closest frames where this player is known: short holes are crossed, long ones wait. */
  private around(player: number, time: number): Around {
    const known = this.known[player]!
    const f = Math.min(this.file.frames - 1, Math.max(0, time * this.file.fps))
    let low = 0
    let high = known.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (known[middle]! <= f) low = middle
      else high = middle - 1
    }
    const a = known[low] ?? 0
    const b = known[Math.min(low + 1, known.length - 1)] ?? 0
    const gap = b - a
    const share = gap > 0 && gap < 12 ? Math.min(1, Math.max(0, (f - a) / gap)) : f > a + gap / 2 ? 1 : 0
    return { a, b, before: known[Math.max(0, low - 1)] ?? 0, after: known[Math.min(low + 2, known.length - 1)] ?? 0, share }
  }

  /** Twelve joints, one after the other, into `out`. */
  joints(player: number, time: number, out: Float64Array): void {
    const { a, b, before, after, share } = this.around(player, time)
    const rows = this.file.players[player]!.joints
    const [p0, p1, p2, p3] = [rows[before]!, rows[a]!, rows[b]!, rows[after]!]
    for (let j = 0; j < JOINTS; j++)
      for (let k = 0; k < 3; k++) out[j * 3 + k] = curve(p0[j]![k]!, p1[j]![k]!, p2[j]![k]!, p3[j]![k]!, share)
  }

  eyes(player: number, time: number): Vec {
    const { a, b, before, after, share } = this.around(player, time)
    const rows = this.file.players[player]!.eyes
    const at = (k: 0 | 1 | 2) => curve(rows[before]![k], rows[a]![k], rows[b]![k], rows[after]![k], share)
    return [at(0), at(1), at(2)]
  }

  ball(time: number): Vec | null {
    const { path, every } = this.file.ball
    const f = Math.min(path.length - 1, Math.max(0, time * this.file.fps * every))
    const a = path[Math.floor(f)]
    const b = path[Math.ceil(f)]
    if (!a || !b) return a ?? b ?? null
    const k = f - Math.floor(f)
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
  }

  /** The hit that sent the ball where it is now. */
  lastHit(time: number): number {
    const { hits } = this.file
    let last = -1
    for (let i = 0; i < hits.length && hits[i]!.time <= time + 1e-6; i++) last = i
    return last
  }

  /** The ball, or the first place where it is known: nobody marked it in the first pictures. */
  aim(time: number): Vec {
    return this.ball(time) ?? this.file.ball.path.find((p) => p) ?? this.file.hits[0]!.at
  }

  /** Out of what the place of the ball comes at that moment. */
  by(time: number): 'marks' | 'flight' | 'physics' {
    const { from } = this.file.ball
    return (from.find((f) => time <= f.until + 1e-6) ?? from.at(-1)!).by
  }

  /** Kilometres per hour just after a hit. An estimate, like everything about the ball in space. */
  speed(hit: number): number {
    const start = this.file.hits[hit]!.time
    const next = this.file.hits[hit + 1]?.time ?? this.end
    const bounce = this.file.bounces.find((b) => b.time > start)?.time ?? this.end
    const stop = Math.min(start + 0.16, next, bounce)
    const [a, b] = [this.ball(start), this.ball(stop)]
    if (!a || !b || stop - start < 0.04) return Number.NaN
    return (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (stop - start)) * 3.6
  }
}

/** Catmull-Rom: goes through the frames without the corners that a straight line would leave. */
function curve(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return (
    p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
  )
}

export async function load(name: string): Promise<Point> {
  const answer = await fetch(new URL(`points/${name}.json`, document.baseURI))
  if (!answer.ok) throw new BrokenPoint(`${name}: ${answer.status}`)
  return new Point(check(await answer.json()))
}
