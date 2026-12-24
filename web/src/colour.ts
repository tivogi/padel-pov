import { Color, DataTexture, DoubleSide, LinearFilter, MeshBasicMaterial, MeshToonMaterial, NearestFilter, RedFormat } from 'three'

/** The six colours of the design, and the ones that light makes of them. */
export const INK = {
  turf: '#2456bf',
  line: '#f5f7f2',
  ball: '#d6f24b',
  glass: '#a9d3d8',
  frame: '#1b2a3a',
  dusk: '#f0a07f',
  ground: '#dd8a69',
  far: '#c9745a',
} as const

/** Each pair is the negative of the other, in the drawing and in the shirts. */
export const PAIR = {
  far: { fill: INK.line, edge: INK.frame },
  near: { fill: INK.frame, edge: INK.line },
} as const
/** The air at the end of the view: the ground, the last stand and the sky meet in it. */
export const HAZE = '#f8c09c'

/** Two planes of light and nothing in between, like a printed poster. */
const steps = new DataTexture(new Uint8Array([118, 196, 255, 255]), 4, 1, RedFormat)
steps.minFilter = steps.magFilter = NearestFilter
steps.needsUpdate = true
/** The same two planes with a soft border, for what is so close that a hard one would show its corners. */
const soft = new DataTexture(new Uint8Array(Array.from({ length: 64 }, (_, i) => 118 + 137 * Math.min(1, Math.max(0, (i - 20) / 16)))), 64, 1, RedFormat)
soft.minFilter = soft.magFilter = LinearFilter
soft.needsUpdate = true

export const lit = (color: string, extra: object = {}) => new MeshToonMaterial({ color, gradientMap: steps, ...extra })
export const close = (color: string, extra: object = {}) => new MeshToonMaterial({ color, gradientMap: soft, ...extra })
export const plain = (color: string, extra: object = {}) => new MeshBasicMaterial({ color, ...extra })
export const see = (color: string, opacity: number, extra: object = {}) =>
  plain(color, { transparent: true, opacity, side: DoubleSide, depthWrite: false, ...extra })
export const mix = (a: string, b: string, k: number) => `#${new Color(a).lerp(new Color(b), k).getHexString()}`
