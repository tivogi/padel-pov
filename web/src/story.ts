/** What happens in a point, read from its own strokes and its last flight. Nobody wrote it down. */
import type { PointFile } from './point.ts'

export type Story =
  | { kind: 'smash'; which: number; of: number } // the last hit is a smash that nobody gives back
  | { kind: 'answer' } // somebody gives a smash back, and that wins
  | { kind: 'winner' | 'net' | 'out' | 'unseen' }

export function story({ hits, ending }: Pick<PointFile, 'hits' | 'ending'>): Story {
  if (ending.how !== 'in') return { kind: ending.how }
  const smashes = hits.filter((h) => h.stroke === 'Smash').length
  if (hits.at(-1)!.stroke === 'Smash') return { kind: 'smash', which: smashes, of: smashes }
  if (hits.at(-2)?.stroke === 'Smash') return { kind: 'answer' }
  return { kind: 'winner' }
}

/** The numbers of the two that win the point, or nothing when the flight does not say. */
export const winners = ({ players, ending }: Pick<PointFile, 'players' | 'ending'>): number[] =>
  players.flatMap((p, i) => (p.side === ending.won ? [i + 1] : []))
