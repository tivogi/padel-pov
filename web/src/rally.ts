/** The line of time drawn as the rally itself: the ball goes up to the far side and back to the near one. */
import type { Point } from './point.ts'

const NET = 50
/** Percent of the height for a place along the court: far on top, like in the picture. */
export const row = (z: number) => NET + Math.max(-11, Math.min(11, z)) * 2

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
/**
 * Where each name starts, under or over its mark and inside the line. Null for those that would touch another.
 * `first` is the one of this moment: it always has its place, and the ones around it wait.
 */
export function fitting(names: Name[], wide: number, first = -1, gap = 8): (number | null)[] {
  const place = ({ at, width }: Name) => Math.max(4, Math.min(wide - width - 4, at - width / 2))
  const now = names[first]
  const last = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  return names.map((name, i) => {
    const start = place(name)
    const near = now && i !== first && now.above === name.above && start < place(now) + now.width + gap && place(now) < start + name.width + gap
    if (near || (i !== first && start < last[+name.above]! + gap)) return null
    last[+name.above] = start + name.width
    return start
  })
}
