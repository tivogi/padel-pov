import { Color, DataTexture, DoubleSide, MeshBasicMaterial, MeshToonMaterial, NearestFilter, RedFormat } from 'three'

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

/** Two planes of light and nothing in between, like a printed poster. */
const steps = new DataTexture(new Uint8Array([118, 196, 255, 255]), 4, 1, RedFormat)
steps.minFilter = steps.magFilter = NearestFilter
steps.needsUpdate = true

export const lit = (color: string, extra: object = {}) => new MeshToonMaterial({ color, gradientMap: steps, ...extra })
export const plain = (color: string, extra: object = {}) => new MeshBasicMaterial({ color, ...extra })
export const see = (color: string, opacity: number, extra: object = {}) =>
  plain(color, { transparent: true, opacity, side: DoubleSide, depthWrite: false, ...extra })
export const mix = (a: string, b: string, k: number) => `#${new Color(a).lerp(new Color(b), k).getHexString()}`
