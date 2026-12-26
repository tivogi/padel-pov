/**
 * What the camera saw of a player: twelve joints and a head, and nothing else. Drawn like a jointed paper
 * figure: five pieces, each with its edge, so that a person 30 pixels tall still reads. The pieces lie one on
 * top of the other in the order that they have in space.
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, type PerspectiveCamera, Vector3 } from 'three'
import { INK, mix, PAIR, plain } from './colour.ts'
import { L_ANK, L_ELB, L_HIP, L_KNE, L_SHO, L_WRI, R_ANK, R_ELB, R_HIP, R_KNE, R_SHO, R_WRI } from './point.ts'

/** Half the width of a limb at each joint, in metres, for a person of 1.75. */
const ARM = [0.056, 0.045, 0.04] as const
const LEG = [0.086, 0.06, 0.044] as const
const TRUNK = { shoulders: 0.06, hips: 0.07, least: 0.115 } // what flesh adds to the bones, and a trunk from its side
const HEAD = { half: 0.108, tall: 0.13, up: 0.025, neck: 0.046 }
const FOOT = 0.045 // metres that the leg goes on below the ankle
const THIN = 1.5 // pixels: no limb is thinner than twice this
const EDGE = 1.4 // pixels
const LAYER = 0.012 // metres between two pieces of paper
const ARC = 7 // steps of each round end
const LIMB = (ARC + 1) * 2
const ROUND = LIMB // a head has as many points as a limb, so that every shape is the same fan
const RIVET = 8
const SHAPES = 11 * 2 // limbs, trunk, neck and head: each one twice, for its edge
const POINTS = SHAPES * LIMB + 8 * RIVET

const fan = (first: number, count: number): number[] =>
  Array.from({ length: count - 2 }, (_, i) => [first, first + i + 1, first + i + 2]).flat()

export class Sketch {
  readonly mesh: Mesh
  private readonly at = new Float32Array(POINTS * 3)
  private readonly tones = new Float32Array(POINTS * 3)
  private n = 0
  private readonly side: 'far' | 'near'
  private readonly scale: number
  private fill = new Color()
  private edge = new Color()
  private readonly view = new Vector3()
  private readonly along = new Vector3()
  private readonly right = new Vector3()
  private lift = 0

  constructor(side: 'far' | 'near', height: number) {
    this.side = side
    this.scale = height / 1.75
    const shape = new BufferGeometry()
    shape.setAttribute('position', new BufferAttribute(this.at, 3).setUsage(DynamicDrawUsage))
    shape.setAttribute('color', new BufferAttribute(this.tones, 3).setUsage(DynamicDrawUsage))
    shape.setIndex([
      ...Array.from({ length: SHAPES }, (_, i) => fan(i * LIMB, LIMB)).flat(),
      ...Array.from({ length: 8 }, (_, i) => fan(SHAPES * LIMB + i * RIVET, RIVET)).flat(),
    ])
    this.mesh = new Mesh(shape, plain('#ffffff', { vertexColors: true, side: DoubleSide }))
    this.mesh.frustumCulled = false
    this.paint(false, true)
  }

  /** `size` goes to 0 when the drawing becomes a body. `real` is where the joints are, `j` where they are drawn. */
  draw(real: Vector3[], placed: Vector3[], eyes: Vector3, size: number, camera: PerspectiveCamera, tall: number): void {
    this.mesh.visible = size > 0.01
    if (!this.mesh.visible) return
    // Everything on one page, through the hips and facing who looks: each point stays where it is in the picture.
    const middle = placed[L_HIP]!.clone().add(placed[R_HIP]!).multiplyScalar(0.5)
    this.view.copy(camera.position).sub(middle).normalize()
    const away = middle.distanceTo(camera.position)
    const page = (v: Vector3) => {
      const ray = v.clone().sub(camera.position)
      return ray.multiplyScalar(-away / ray.dot(this.view)).add(camera.position)
    }
    const j = placed.map(page)
    const head = page(eyes)
    const hips = j[L_HIP]!.clone().add(j[R_HIP]!).multiplyScalar(0.5)
    const neck = j[L_SHO]!.clone().add(j[R_SHO]!).multiplyScalar(0.5)
    const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360) * away) / tall
    this.n = 0
    const wide = (m: number) => Math.max(THIN * pixel, m * this.scale) * size
    const more = EDGE * pixel * size

    const limb = (joints: readonly [number, number, number], widths: readonly [number, number, number]) => {
      const [a, b, c] = joints.map((k) => j[k]!.clone()) as [Vector3, Vector3, Vector3]
      if (widths === LEG) {
        c.add(this.along.copy(c).sub(b).setLength(FOOT * this.scale * size))
        c.y = Math.max(c.y, 0.045)
      }
      const [ra, rb, rc] = widths.map(wide) as [number, number, number]
      return () => {
        for (const [w, tone] of [[more, this.edge], [0, this.fill]] as const) {
          this.taper(a, b, ra + w, rb + w, tone)
          this.taper(b, c, rb + w, rc + w, tone)
          this.lift += LAYER / 2
        }
      }
    }
    const trunk = () => {
      const top = head.clone()
      top.y += HEAD.up * this.scale
      const k = Math.max(this.scale, (3 * pixel) / HEAD.half) * size
      this.axes(new Vector3().subVectors(neck, hips))
      const across = (l: number, r: number) => (Math.abs(j[l]!.clone().sub(j[r]!).dot(this.right)) / 2) * size
      const [high, low] = [across(L_SHO, R_SHO) + TRUNK.shoulders * this.scale * size, across(L_HIP, R_HIP) + TRUNK.hips * this.scale * size]
      const least = TRUNK.least * this.scale * size
      const from = neck.clone().lerp(hips, 0.06)
      const [chest, waist] = [Math.max(high, least), Math.max(least * 0.9, Math.min(low, Math.max(high, least) * 0.86))]
      for (const [w, tone] of [[more, this.edge], [0, this.fill]] as const) {
        this.taper(neck, top, wide(HEAD.neck) + w, wide(HEAD.neck) + w, tone)
        this.taper(from, hips, chest + w, waist + w, tone, 0.06 * this.scale * size + w)
        this.axes(new Vector3(0, 1, 0))
        for (let i = 0; i < ROUND; i++) this.spot(top, (i / ROUND) * Math.PI * 2, HEAD.half * k + w, HEAD.tall * k + w, tone)
        this.lift += LAYER / 2
      }
    }
    const depth = (...of: number[]) => of.reduce((sum, k) => sum + real[k]!.distanceTo(camera.position), 0) / of.length
    const pieces = [
      { far: depth(L_SHO, R_SHO, L_HIP, R_HIP), draw: trunk },
      { far: depth(L_SHO, L_ELB, L_WRI), draw: limb([L_SHO, L_ELB, L_WRI], ARM) },
      { far: depth(R_SHO, R_ELB, R_WRI), draw: limb([R_SHO, R_ELB, R_WRI], ARM) },
      // The trunk goes over the legs: a hip is under the shirt.
      { far: 0.12 + depth(L_HIP, L_KNE), draw: limb([L_HIP, L_KNE, L_ANK], LEG) },
      { far: 0.12 + depth(R_HIP, R_KNE), draw: limb([R_HIP, R_KNE, R_ANK], LEG) },
    ].sort((a, b) => b.far - a.far)
    this.lift = -2.5 * LAYER
    for (const { draw } of pieces) draw()

    // The rivets: the joints that the machine marked.
    const r = 0.017 * this.scale * size
    this.axes(new Vector3(0, 1, 0))
    for (const k of [L_SHO, R_SHO, L_ELB, R_ELB, L_HIP, R_HIP, L_KNE, R_KNE])
      for (let i = 0; i < RIVET; i++) this.spot(j[k]!, (i / RIVET) * Math.PI * 2, r > 0.8 * pixel ? r : 0, r > 0.8 * pixel ? r : 0, this.edge)
    this.mesh.geometry.attributes.position!.needsUpdate = true
    this.mesh.geometry.attributes.color!.needsUpdate = true
  }

  /** `along` on the page and `right` across it, both facing who looks. */
  private axes(way: Vector3): void {
    this.along.copy(way).addScaledVector(this.view, -way.dot(this.view))
    if (this.along.lengthSq() < 1e-8) this.along.set(0, 1, 0).addScaledVector(this.view, -this.view.y)
    this.along.normalize()
    this.right.copy(this.along).cross(this.view)
  }

  private spot(c: Vector3, angle: number, across: number, up: number, tone: Color): void {
    const [x, y] = [Math.cos(angle) * across, Math.sin(angle) * up]
    const { right, along, view, lift } = this
    this.tones.set([tone.r, tone.g, tone.b], this.n)
    this.at[this.n++] = c.x + right.x * x + along.x * y + view.x * lift
    this.at[this.n++] = c.y + right.y * x + along.y * y + view.y * lift
    this.at[this.n++] = c.z + right.z * x + along.z * y + view.z * lift
  }

  /** From a to b with a width at each end; `flat` makes the ends less round. */
  private taper(a: Vector3, b: Vector3, ra: number, rb: number, tone: Color, flat = 0): void {
    this.axes(new Vector3().subVectors(b, a))
    for (let i = 0; i <= ARC; i++) this.spot(b, (i / ARC) * Math.PI, rb, flat || rb, tone)
    for (let i = 0; i <= ARC; i++) this.spot(a, Math.PI + (i / ARC) * Math.PI, ra, flat || ra, tone)
  }

  /** Yellow while it is `chosen`; half gone while the camera does not see it, and less so if it is the one to look at. */
  paint(chosen: boolean, seen: boolean): void {
    const { fill, edge } = PAIR[this.side]
    const gone = (color: string) => (seen ? color : mix(color, INK.turf, chosen ? 0.36 : 0.62))
    this.fill.set(gone(chosen ? INK.ball : fill))
    this.edge.set(gone(chosen ? INK.frame : edge))
  }
}
