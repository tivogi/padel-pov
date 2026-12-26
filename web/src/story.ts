/** What happens in a point, read from its own strokes and its last flight. Nobody wrote it down. */
import type { Ending, PointFile } from './point.ts'

/** The points of the menu, from the shortest to the longest story. */
export const POINTS = ['men-1', 'women-4', 'men-2', 'women-2', 'women-1', 'women-3', 'men-3']

export type Story =
  | { kind: 'smash'; which: number; of: number } // the last hit is a smash that nobody gives back
  | { kind: 'answer' } // somebody gives a smash back, and that wins
  | { kind: 'winner' | 'net' | 'out' | 'unseen' }

export function story({ hits, ending }: { hits: PointFile['hits']; ending: Omit<Ending, 'at'> }): Story {
  if (ending.how !== 'in') return { kind: ending.how }
  const smashes = hits.filter((h) => h.stroke === 'Smash').length
  if (hits.at(-1)!.stroke === 'Smash') return { kind: 'smash', which: smashes, of: smashes }
  if (hits.at(-2)?.stroke === 'Smash') return { kind: 'answer' }
  return { kind: 'winner' }
}

/** The numbers of the two that win the point, or nothing when the flight does not say. */
export const winners = ({ players, ending }: { players: PointFile['players']; ending: Omit<Ending, 'at'> }): number[] =>
  players.flatMap((p, i) => (p.side === ending.won ? [i + 1] : []))
