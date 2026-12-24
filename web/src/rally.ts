/** The line of time drawn as the rally itself: the ball goes up to the far side and back to the near one. */
import type { Point } from './point.ts'

const NET = 50
/** Percent of the height for a place along the court: far on top, like in the picture. */
export const row = (z: number) => NET + Math.max(-11, Math.min(11, z)) * 2.2

export function zigzag(point: Point, samples = 260): string {
  const steps: string[] = []
  for (let i = 0; i <= samples; i++) {
    const ball = point.ball((point.end * i) / samples)
    if (ball) steps.push(`${((100 * i) / samples).toFixed(2)},${row(ball[2]).toFixed(1)}`)
  }
  return steps.join(' ')
}

export interface Name {
  at: number // pixels of its mark
  width: number
  above: boolean
}
/** Where each name starts, under or over its mark and inside the line. Null for those that would touch another. */
export function fitting(names: Name[], wide: number, gap = 8): (number | null)[] {
  const last = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  return names.map(({ at, width, above }) => {
    const start = Math.max(4, Math.min(wide - width - 4, at - width / 2))
    if (start < last[+above]! + gap) return null
    last[+above] = start + width
    return start
  })
}
