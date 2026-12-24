/**
 * A place for the four labels at once: never over each other, over the ball or over the menu, and as close to
 * their player as that allows. There are few places to choose from, so all the combinations are tried.
 */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
export interface Wanted {
  body: Box
  width: number
  height: number
  /** The far pair keeps its labels over the heads: under them is the net, and the other pair. */
  far: boolean
}
export interface Spot {
  box: Box
  under: boolean
  /** Pixels between the label and its player. None when it stands beside the head. */
  stem: number
  /** Pixels that the label moved to a side. */
  shift: number
}

const STEM = 9
const AIR = 4 // pixels between two labels
const FLOORS = [0, 1, 2]
const SIDES = [0, -1, 1]

/** Pixels that two boxes share, counting some air around them. */
export const shared = (a: Box, b: Box, air = 0): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left) + air) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) + air)

/** To touch is already bad; to cover is worse. */
const covers = (a: Box, b: Box, air = 0): number => {
  const pixels = shared(a, b, air)
  return pixels && 2 + Math.sqrt(pixels)
}

function places({ body, width, height, far }: Wanted, wide: number, taken: { box: Box }[]): Spot[] {
  const middle = (body.left + body.right) / 2
  const all: Spot[] = []
  for (const under of far ? [false] : [false, true]) {
    // Next to the player, or just past what is in the way there.
    const past = taken
      .filter(({ box }) => box.right > middle - width && box.left < middle + width)
      .map(({ box }) => 1 + (under ? box.bottom - body.bottom : body.top - box.top))
      .filter((stem) => stem > STEM && stem < STEM + 3 * height)
    const stems = [STEM, ...past].flatMap((stem) => FLOORS.map((floor) => stem + floor * (height + AIR)))
    for (const stem of stems)
      for (const side of SIDES) {
        const left = Math.min(wide - width, Math.max(0, middle - width / 2 + side * width * 0.42))
        const top = under ? body.bottom + stem : body.top - stem - height
        all.push({ box: { left, right: left + width, top, bottom: top + height }, under, stem, shift: left + width / 2 - middle })
      }
  }
  // When the menu is over the head: beside it.
  for (const left of [body.left - width - AIR, body.right + AIR])
    if (left >= 0 && left + width <= wide)
      all.push({ box: { left, right: left + width, top: body.top, bottom: body.top + height }, under: false, stem: 0, shift: left + width / 2 - middle })
  return all
}

/**
 * `taken` has what cannot be covered (the ball, the menu) and how much it matters. `before` is where the labels were:
 * a label does not jump for a small gain.
 */
export function settle(wanted: Wanted[], taken: { box: Box; weight: number }[], wide: number, tall: number, before: (Spot | undefined)[] = []): Spot[] {
  const options = wanted.map((w, i) => {
    const old = before[i]
    return places(w, wide, taken)
      .map((spot) => {
        const { box, under, stem, shift } = spot
        let cost = stem ? (stem - STEM) * 1.2 + Math.abs(shift) * 0.35 + (under ? 6 : 0) : 90
        const out = Math.max(0, -box.top) + Math.max(0, box.bottom - tall)
        cost += out * 400
        for (const t of taken) cost += covers(box, t.box) * t.weight
        wanted.forEach((other, k) => k !== i && (cost += covers(box, other.body) * 1.5))
        if (old && (old.under !== under || Math.abs(old.stem - stem) > 1 || Math.abs(old.shift - shift) > w.width * 0.2)) cost += 30
        return { spot, cost }
      })
      .sort((a, b) => a.cost - b.cost)
  })
  let best = Number.POSITIVE_INFINITY
  let chosen: Spot[] = options.map((o) => o[0]!.spot)
  const now: Spot[] = []
  const walk = (i: number, cost: number): void => {
    if (i === options.length) {
      best = cost
      chosen = [...now]
      return
    }
    for (const o of options[i]!) {
      if (cost + o.cost >= best) return // the rest of the list costs more
      let more = o.cost
      for (let k = 0; k < i; k++) more += covers(now[k]!.box, o.spot.box, AIR) * 60
      if (cost + more >= best) continue
      now[i] = o.spot
      walk(i + 1, cost + more)
    }
  }
  walk(0, 0)
  return chosen
}
