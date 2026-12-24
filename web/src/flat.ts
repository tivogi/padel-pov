/** What one camera gives: the same moment, flat, as dots and threads. Drawn from the point, never from the video. */
import { LINKS, type Point, type Vec } from './point.ts'

const WIDE = 160
const TALL = 90

/** From metres on the court to a picture of 160 by 90, through the camera of the match. */
export function lens({ at, looks_at, vertical_fov }: { at: Vec; looks_at: Vec; vertical_fov: number }): (p: Vec) => [number, number] | null {
  const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const one = (a: Vec): Vec => {
    const l = Math.hypot(...a)
    return [a[0] / l, a[1] / l, a[2] / l]
  }
  const ahead = one(minus(looks_at, at))
  const right = one(cross(ahead, [0, 1, 0]))
  const up = cross(right, ahead)
  const scale = TALL / 2 / Math.tan((vertical_fov * Math.PI) / 360)
  return (p) => {
    const d = minus(p, at)
    const far = dot(d, ahead)
    return far > 0.1 ? [WIDE / 2 + (dot(d, right) / far) * scale, TALL / 2 - (dot(d, up) / far) * scale] : null
  }
}

/** The inside of an <svg viewBox="0 0 160 90">. */
export function flat(point: Point, time: number): string {
  const { camera, court, players } = point.file
  const see = lens(camera)
  const line = (points: Vec[], kind: string) => {
    const seen = points.map(see)
    return seen.some((p) => !p) ? '' : `<path class="${kind}" d="M${seen.map((p) => p!.map((v) => v.toFixed(2)).join(' ')).join('L')}"/>`
  }
  const [x, z, serve] = [court.width / 2, court.length / 2, 6.95]
  const out = [
    line([[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [-x, 0, -z]], 'floor'),
    line([[-x, 0, -serve], [x, 0, -serve]], 'floor'),
    line([[-x, 0, serve], [x, 0, serve]], 'floor'),
    line([[0, 0, -serve], [0, 0, serve]], 'floor'),
    line([[-x, 0, 0], [-x, court.net, 0], [x, court.net, 0], [x, 0, 0]], 'floor'),
  ]
  const joints = new Float64Array(36)
  players.forEach((_, i) => {
    if (!point.sees(i, time)) return
    point.joints(i, time, joints)
    const at = (j: number): Vec => [joints[j * 3]!, joints[j * 3 + 1]!, joints[j * 3 + 2]!]
    for (const [a, b] of LINKS) out.push(line([at(a), at(b)], 'thread'))
    for (let j = 0; j < 12; j++) {
      const p = see(at(j))
      if (p) out.push(`<circle class="joint" cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r=".55"/>`)
    }
  })
  const ball = point.ball(time)
  const p = ball && see(ball)
  if (p) out.push(`<circle class="ball" cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r="1.1"/>`)
  return out.join('')
}

/** The moment that explains it best: a ball that comes to somebody, in front of them and not too far. */
export function example(point: Point): { player: number; moment: number } {
  const { hits, players } = point.file
  let best = { player: hits[0]!.player, moment: hits[0]!.time, cost: Number.POSITIVE_INFINITY }
  hits.slice(1).forEach(({ player, time }, i) => {
    const from = hits[i]!.time
    const ahead = players[player]!.side === 'far' ? 1 : -1
    for (let share = 0.4; share < 0.85; share += 0.05) {
      const moment = from + (time - from) * share
      const ball = point.ball(moment)
      if (!ball || !point.seesBall(moment) || !point.sees(player, moment)) continue
      const eyes = point.eyes(player, moment)
      const away = (ball[2] - eyes[2]) * ahead
      if (away < 2) continue
      const side = Math.abs(Math.atan2(ball[0] - eyes[0], away))
      const up = Math.abs(Math.atan2(ball[1] - eyes[1], away))
      // A ball close enough to see it come, and a rival who is not a dot at the end of the court.
      const rivals = players.flatMap((p, k) => (p.side === players[player]!.side || !point.sees(k, moment) ? [] : [Math.abs(point.eyes(k, moment)[2] - eyes[2])]))
      const cost = side * 2.5 + up * 2 + Math.abs(away - 4) * 0.25 + Math.min(20, ...rivals) * 0.15
      if (cost < best.cost) best = { player, moment, cost }
    }
  })
  return best
}
