/** The bodies: a smooth figure moved by twelve joints, and the drawing of the joints that it comes from. */
import {
  Bone, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, Matrix4, Mesh, type MeshToonMaterial, Path, type PerspectiveCamera,
  Shape, Skeleton, SkinnedMesh, SphereGeometry, Vector3,
} from 'three'
import { close, INK, lit } from './colour.ts'
import { clamp } from './gaze.ts'
import {
  JOINTS, L_ANK, L_ELB, L_HIP, L_KNE, L_SHO, L_WRI, type Player, R_ANK, R_ELB, R_HIP, R_KNE, R_SHO, R_WRI, type Vec,
} from './point.ts'
import { Sketch } from './sketch.ts'

interface Model {
  bones: { name: string; from: Vec; to: Vec }[]
  parts: Record<string, { points: number; faces: number; at: number[] }>
}
export interface Cloth {
  model: Model
  shapes: Record<string, BufferGeometry>
}

export async function loadCloth(): Promise<Cloth> {
  const get = async (name: string) => {
    const answer = await fetch(new URL(name, document.baseURI))
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`)
    return answer
  }
  const [model, raw] = await Promise.all([
    get('figure.json').then((r) => r.json() as Promise<Model>),
    get('figure.bin').then((r) => r.arrayBuffer()),
  ])
  return { model, shapes: shapesOf(model, raw) }
}

export function shapesOf(model: Model, raw: ArrayBuffer): Cloth['shapes'] {
  const shapes: Record<string, BufferGeometry> = {}
  for (const [name, { points, faces, at }] of Object.entries(model.parts)) {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(raw, at[0], points * 3), 3))
    g.setAttribute('normal', new BufferAttribute(new Int8Array(raw, at[1], points * 3), 3, true))
    g.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(raw, at[2], points * 4), 4))
    g.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(raw, at[3], points * 4), 4, true))
    g.setIndex(new BufferAttribute(new Uint16Array(raw, at[4], faces * 3), 1))
    shapes[name] = g
  }
  const share = shareAlong(model)
  const skin = shapes.skin!
  // What the clothes cover is left out: as soon as a body bends, a hidden skin shows through them.
  const covered = (p: Vector3) =>
    ['left', 'right'].some((s) => share(`${s} upper arm`, p) < 0.5 || share(`${s} thigh`, p) < 0.48) ||
    (Math.abs(p.x) < 0.13 && p.y > 0.5 && p.y < 0.8)
  // What a player sees of the own body: the forearm and the hand of the racket. It appears little by little after the elbow.
  for (const side of ['left', 'right']) {
    const low = (p: Vector3) => {
      const t = share(`${side} forearm`, p)
      return t < Infinity ? t : -1
    }
    const arm = only(skin, (p) => (side === 'left' ? p.x : -p.x) > 0.12 && p.y > 0.5 && low(p) > -0.02)
    const at = arm.attributes.position!
    const p = new Vector3()
    const color = Array.from({ length: at.count }, (_, i) => [1, 1, 1, clamp(low(p.fromBufferAttribute(at, i)) / 0.5, 0, 1) ** 1.5])
    shapes[`${side} arm`] = arm.setAttribute('color', new BufferAttribute(new Float32Array(color.flat()), 4))
  }
  shapes.skin = only(skin, (p) => !covered(p))
  return shapes
}

/** How far along a bone of the resting body a point is: 0 where it starts, 1 where it ends, Infinity if it is not close to it. */
function shareAlong(model: Model): (name: string, p: Vector3) => number {
  const bones = new Map(model.bones.map((b) => [b.name, { a: new Vector3(...b.from), way: new Vector3(...b.to).sub(new Vector3(...b.from)) }]))
  const d = new Vector3()
  return (name, p) => {
    const { a, way } = bones.get(name)!
    const t = d.copy(p).sub(a).dot(way) / way.lengthSq()
    return t > -0.4 && t < 3 && d.addScaledVector(way, -t).length() < 0.075 ? t : Infinity
  }
}

/** The same points with fewer triangles: those whose three corners pass. */
function only(shape: BufferGeometry, pass: (p: Vector3) => boolean): BufferGeometry {
  const at = shape.attributes.position!
  const p = new Vector3()
  const kept = Array.from({ length: at.count }, (_, i) => pass(p.fromBufferAttribute(at, i)))
  const index = shape.index!.array
  const out: number[] = []
  for (let i = 0; i < index.length; i += 3)
    if (kept[index[i]!] && kept[index[i + 1]!] && kept[index[i + 2]!]) out.push(index[i]!, index[i + 1]!, index[i + 2]!)
  const less = new BufferGeometry()
  for (const [name, attribute] of Object.entries(shape.attributes)) less.setAttribute(name, attribute)
  return less.setIndex(new BufferAttribute(new Uint16Array(out), 1))
}

export interface Look {
  skin: string
  shirt: string
  shorts: string
  shoes: string
  hair: string
  head: 'hair short' | 'hair long' | 'cap'
  racket: string
}

const UP = new Vector3(0, 1, 0)
const GRIP = 0.27 // metres from the fist to the middle of the racket
const FIST = 0.045 // of the height, from the wrist
const ANKLE = 0.045 // of the height, over the ground
const LENS = [0.24, 0.46] as const // metres from the eyes: one's own arm is gone in the first, and whole in the second
const STRETCH = 0.4 // metres that a wrist can be corrected so that the racket meets the ball

export class Figure {
  readonly group = new Group()
  /** Where the joints are drawn: on a flat sheet from the stand, in their place from inside. */
  readonly j = Array.from({ length: JOINTS }, () => new Vector3())
  /** Between the eyes, drawn in the same way. */
  readonly head = new Vector3()
  private readonly real = Array.from({ length: JOINTS }, () => new Vector3())
  private readonly body = new Group()
  private readonly arm = new Group()
  private readonly bones: Bone[]
  private readonly rest: { a: Vector3; long: number; inverse: Matrix4 }[]
  private readonly names: Map<string, number>
  private readonly sketch: Sketch
  private readonly racket: Group
  /** On the wrist that plays: the hand turns under it. */
  private readonly band = new Mesh(new CylinderGeometry(0.0184, 0.0195, 0.03, 24), lit(INK.line, { transparent: true }))
  private readonly elbow: Mesh
  private readonly whole = { value: 0 }
  private readonly tall: number
  private readonly right: boolean
  private chosen = false
  private lit = false
  private seen = true
  private own = false

  constructor(cloth: Cloth, look: Look, player: Player) {
    this.tall = player.height
    this.right = player.hand === 'right'
    this.bones = cloth.model.bones.map(() => {
      const bone = new Bone()
      bone.matrixAutoUpdate = false
      return bone
    })
    this.names = new Map(cloth.model.bones.map((b, i) => [b.name, i]))
    this.rest = cloth.model.bones.map((b) => {
      const a = new Vector3(...b.from)
      const along = new Vector3(...b.to).sub(a)
      const long = along.length()
      return { a, long, inverse: frame(along.normalize(), new Vector3(0, 0, 1), new Matrix4()).invert() }
    })
    const skeleton = new Skeleton(this.bones, this.bones.map(() => new Matrix4()))
    const add = (to: Group, part: string, material: MeshToonMaterial) => {
      const mesh = new SkinnedMesh(cloth.shapes[part]!, material)
      mesh.bindMode = 'detached'
      mesh.bind(skeleton, new Matrix4())
      mesh.frustumCulled = false
      mesh.castShadow = to === this.body
      mesh.receiveShadow = to === this.body
      to.add(mesh)
    }
    const parts: [string, string][] = [
      ['skin', look.skin], ['shoes', look.shoes], ['shirt', look.shirt], ['shorts', look.shorts], [look.head, look.hair],
    ]
    if (look.head === 'cap') parts.push(['hair under', '#2a1c1a'])
    for (const [part, color] of parts) add(this.body, part, lit(color))
    const hand = this.right ? 'right' : 'left'
    add(this.arm, `${hand} arm`, apart(look.skin, this.whole, 'mix(diffuseColor.a, 1.0, whole)'))
    this.elbow = new Mesh(new SphereGeometry(1, 24, 16), apart(look.skin, this.whole, 'whole'))
    this.arm.add(this.elbow)
    // The wristband is drawn after the arm, or it would show through the part that fades.
    for (const part of this.arm.children) part.renderOrder = 1
    this.band.renderOrder = 2
    this.racket = racket(look.racket)
    this.band.matrixAutoUpdate = false
    this.sketch = new Sketch(player.side, player.height)
    this.group.add(this.body, this.arm, this.racket, this.band, this.sketch.mesh)
  }

  /**
   * `depth` 0 leaves every joint on a flat sheet through the feet, seen from `seat`, as a camera gives them; 1
   * puts it in its place. `flesh` 0 is a drawing of the joints, whose shadow is already the one of a person; 1 is a body.
   */
  pose(joints: Float64Array, depth: number, flesh: number, seat: Vector3, eye: Vector3, target: Vector3, aim: Aim): void {
    this.real.forEach((v, i) => this.j[i]!.copy(v.set(joints[i * 3]!, joints[i * 3 + 1]!, joints[i * 3 + 2]!)))
    this.head.copy(eye)
    if (depth < 1) {
      const z = (this.j[L_ANK]!.z + this.j[R_ANK]!.z) / 2
      const sheet = new Vector3()
      for (const v of [...this.j, this.head]) {
        sheet.copy(v).sub(seat)
        sheet.multiplyScalar((z - seat.z) / sheet.z).add(seat)
        v.lerpVectors(sheet, v, depth)
      }
    }
    this.dress(0.6 + 0.4 * clamp(flesh, 0, 1), eye, target, aim)
    this.show(this.body, flesh > 0.02 && !this.own)
    this.show(this.racket, flesh > 0.02)
    this.band.visible = flesh > 0.5
    this.arm.visible = this.own
  }

  /** The drawing shrinks into the body, so it needs to know who looks. */
  draw(flesh: number, camera: PerspectiveCamera, tall: number): void {
    if (this.own) {
      // Along one's own forearm, an arm that fades would be an open tube: there it is whole, and ends in an elbow.
      const [elbow, wrist] = this.right ? [this.real[R_ELB]!, this.real[R_WRI]!] : [this.real[L_ELB]!, this.real[L_WRI]!]
      const along = wrist.clone().sub(elbow).normalize().dot(elbow.clone().sub(camera.position).normalize())
      this.whole.value = clamp((along - 0.87) / 0.07, 0, 1)
      this.elbow.position.copy(elbow)
      this.elbow.scale.setScalar(0.0236 * this.tall)
    }
    this.sketch.draw(this.real, this.j, this.head, 1 - flesh, camera, tall)
  }

  /** Without colour a mesh is not seen, but it still has a shadow. */
  private show(group: Group, on: boolean): void {
    group.traverse((o) => {
      if (o instanceof Mesh) o.material.colorWrite = o.material.depthWrite = on
    })
  }

  private dress(flesh: number, eye: Vector3, target: Vector3, aim: Aim): void {
    const j = this.real
    const h = this.tall
    // A shoe has a sole: an ankle that the machine put lower than that would sink it.
    for (const k of [L_ANK, R_ANK]) j[k]!.y = Math.max(j[k]!.y, ANKLE * h)
    const hips = j[L_HIP]!.clone().add(j[R_HIP]!).multiplyScalar(0.5)
    const neck = j[L_SHO]!.clone().add(j[R_SHO]!).multiplyScalar(0.5)
    const spine = neck.clone().sub(hips)
    const back = spine.clone().normalize()
    const front = (left: Vector3, right: Vector3) => left.clone().sub(right).cross(back).normalize()
    const low = front(j[L_HIP]!, j[R_HIP]!)
    const high = front(j[L_SHO]!, j[R_SHO]!)
    // The spine at rest goes from the hips (0.53) to the shoulders (0.818).
    const stretch = spine.length() / (0.288 * h)
    this.set('pelvis', hips, back, low, stretch, flesh)
    this.set('chest', hips.clone().addScaledVector(spine, 0.382), back, high, stretch, flesh)
    const face = target.clone().sub(eye).normalize()
    // The head turns towards the ball, as far as a neck allows.
    if (face.dot(high) < 0.35) face.addScaledVector(high, 0.35 - face.dot(high) + 0.2).normalize()
    face.y = clamp(face.y, -0.45, 0.45)
    const upright = UP.clone().addScaledVector(back, 0.7).addScaledVector(face, 0)
    upright.addScaledVector(face, -upright.dot(face)).normalize()
    this.set('head', neck.clone().addScaledVector(back, 0.017 * h), upright, face, 1, flesh)
    const swing = this.swing(high, aim)
    for (const [side, sho, elb, wri, hip, kne, ank] of [
      ['left', L_SHO, L_ELB, L_WRI, L_HIP, L_KNE, L_ANK],
      ['right', R_SHO, R_ELB, R_WRI, R_HIP, R_KNE, R_ANK],
    ] as const) {
      this.limb(`${side} upper arm`, j[sho]!, j[elb]!, high, flesh)
      const arm = this.limb(`${side} forearm`, j[elb]!, j[wri]!, high, flesh)
      const plays = (side === 'right') === this.right
      this.set(`${side} hand`, j[wri]!, plays ? swing.fist : arm, high, 1, flesh)
      this.limb(`${side} thigh`, j[hip]!, j[kne]!, low, flesh)
      this.limb(`${side} shin`, j[kne]!, j[ank]!, low, flesh)
      const toe = low.clone().setY(0).normalize().multiplyScalar(0.1 * h)
      toe.y = clamp(0.02 * h - j[ank]!.y, -0.12 * h, 0)
      this.set(`${side} foot`, j[ank]!, toe.normalize(), UP, 1, flesh)
    }
  }

  private limb(name: string, a: Vector3, b: Vector3, ahead: Vector3, flesh: number): Vector3 {
    const along = b.clone().sub(a)
    const long = along.length()
    along.normalize()
    this.set(name, a, along, ahead, long / (this.rest[this.names.get(name)!]!.long * this.tall), flesh)
    return along
  }

  /** Puts a bone at `a`, along `way`, with its front towards `ahead`. */
  private set(name: string, a: Vector3, way: Vector3, ahead: Vector3, stretch: number, flesh: number): void {
    const i = this.names.get(name)!
    const rest = this.rest[i]!
    const m = this.bones[i]!.matrixWorld
    frame(way, ahead, m)
    const thick = this.tall * flesh
    m.scale(new Vector3(thick, this.tall * stretch, thick))
    m.multiply(rest.inverse)
    m.multiply(new Matrix4().makeTranslation(-rest.a.x, -rest.a.y, -rest.a.z))
    m.premultiply(new Matrix4().makeTranslation(a.x, a.y, a.z))
  }

  /**
   * Around a hit the racket goes to meet the ball; the rest of the time it is held up in front. The camera gives
   * a wrist a few centimetres wrong, enough to miss: the arm is corrected, with the shoulder in its place.
   */
  private swing(ahead: Vector3, aim: Aim): { fist: Vector3 } {
    const [shoulder, elbow, wrist] = (this.right ? [R_SHO, R_ELB, R_WRI] : [L_SHO, L_ELB, L_WRI]).map((k) => this.real[k]!) as [Vector3, Vector3, Vector3]
    const reach = FIST * this.tall
    const arm = wrist.clone().sub(elbow).normalize()
    const way = arm.clone().multiplyScalar(0.75).addScaledVector(UP, 0.65).addScaledVector(ahead, 0.25).normalize()
    let face = ahead.clone()
    if (aim.ball && aim.near > 0) {
      // The ball is on the face of the racket, not inside it.
      const to = aim.ball.clone().addScaledVector(aim.leaves, -0.05).sub(wrist)
      const far = to.length()
      if (far < 1.6) {
        to.normalize()
        way.lerp(to, aim.near).normalize()
        const miss = clamp(far - (GRIP + reach * 0.95), -STRETCH, STRETCH) * aim.near
        bend(shoulder, elbow, wrist, wrist.clone().addScaledVector(to, miss))
        arm.copy(wrist).sub(elbow).normalize()
      }
      face = face.lerp(aim.leaves, aim.near)
    }
    face.addScaledVector(way, -face.dot(way))
    if (face.lengthSq() < 1e-4) face.set(way.z, 0, -way.x)
    // The fist closes around the grip, half way between the forearm and the racket.
    const fist = arm.add(way).normalize()
    if (fist.lengthSq() < 0.5) fist.copy(way)
    frame(way, face.normalize(), this.racket.matrix).setPosition(wrist.clone().addScaledVector(fist, reach))
    this.racket.matrixAutoUpdate = false
    this.racket.matrixWorldNeedsUpdate = true
    const cuff = wrist.clone().sub(elbow).normalize()
    frame(cuff, ahead, this.band.matrix).setPosition(wrist.clone().addScaledVector(cuff, -0.02))
    this.band.matrix.scale(new Vector3(this.tall, this.tall, this.tall))
    this.band.matrixWorldNeedsUpdate = true
    return { fist }
  }

  /** The middle of the racket. */
  sweet(): Vector3 {
    return new Vector3(0, GRIP, 0).applyMatrix4(this.racket.matrix)
  }

  /** From inside, one's own body would cover the view: the arm of the racket stays, and the whole shadow. */
  wear(all: boolean): void {
    this.own = !all
  }

  /** Yellow while somebody is about to choose this player. */
  point(on: boolean): void {
    this.chosen = on
    this.sketch.paint(on || this.lit, this.seen)
  }

  /** And when the moment is theirs: the serve, or the point. */
  shine(on: boolean): void {
    if (on === this.lit) return
    this.lit = on
    this.sketch.paint(this.chosen || on, this.seen)
  }

  /** The camera loses a player for a moment: what is drawn then is where it was last, and it shows. */
  fade(seen: boolean): void {
    if (seen === this.seen) return
    this.seen = seen
    this.sketch.paint(this.chosen || this.lit, seen)
    this.group.traverse((o) => {
      if (!(o instanceof Mesh) || o === this.sketch.mesh || o.parent === this.arm) return
      o.material.transparent = !seen || o === this.band
      o.material.opacity = seen ? 1 : 0.35
    })
  }
}

/** The skin of one's own arm: it comes out of nothing after the elbow, and it is never against the lens. */
function apart(color: string, whole: { value: number }, alpha: string): MeshToonMaterial {
  const material = close(color, { vertexColors: alpha !== 'whole', transparent: true, side: DoubleSide })
  material.customProgramCacheKey = () => `apart ${alpha}`
  material.onBeforeCompile = (shader) => {
    shader.uniforms.whole = whole
    shader.fragmentShader = `uniform float whole;\n${shader.fragmentShader}`
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>\n  diffuseColor.a = ${alpha} * smoothstep(${LENS[0]}, ${LENS[1]}, length(vViewPosition));\n  if (diffuseColor.a < 0.01) discard;`,
    )
  }
  return material
}

/** Moves a wrist to `goal`, as far as the arm is long, and puts the elbow where it has to be. */
function bend(shoulder: Vector3, elbow: Vector3, wrist: Vector3, goal: Vector3): void {
  const [upper, lower] = [elbow.distanceTo(shoulder), wrist.distanceTo(elbow)]
  const way = goal.clone().sub(shoulder)
  const far = clamp(way.length(), Math.abs(upper - lower) + 0.02, (upper + lower) * 0.995)
  way.normalize()
  const out = elbow.clone().sub(shoulder)
  out.addScaledVector(way, -out.dot(way))
  if (out.lengthSq() < 1e-5) out.copy(UP).multiplyScalar(-1).addScaledVector(way, way.y)
  const along = (upper ** 2 - lower ** 2 + far ** 2) / (2 * far)
  elbow.copy(shoulder).addScaledVector(way, along).addScaledVector(out.normalize(), Math.sqrt(Math.max(0, upper ** 2 - along ** 2)))
  wrist.copy(shoulder).addScaledVector(way, far)
}

/** What the racket needs to know about the closest hit of this player. */
export interface Aim {
  near: number // 1 at the hit, 0 far from it
  ball: Vector3 | null
  leaves: Vector3
}

/** A frame with y along `way` and z as close as possible to `ahead`. */
function frame(way: Vector3, ahead: Vector3, out: Matrix4): Matrix4 {
  const z = ahead.clone().addScaledVector(way, -ahead.dot(way))
  if (z.lengthSq() < 1e-5) z.set(way.y, way.z, way.x).addScaledVector(way, -(way.y * way.x + way.z * way.y + way.x * way.z))
  z.normalize()
  return out.makeBasis(way.clone().cross(z), way, z)
}

/** A padel racket: no strings, a thick face with holes. */
function racket(color: string): Group {
  const middle = GRIP
  const drop = (outline: Shape, w: number) => {
    const [side, top, low] = [0.13 + w, middle + 0.145 + w, middle - 0.165 - w]
    outline.moveTo(-0.022, low)
    outline.bezierCurveTo(-0.06, low + 0.035, -side, middle - 0.09, -side, middle + 0.02)
    outline.bezierCurveTo(-side, middle + 0.105, -0.07, top, 0, top)
    outline.bezierCurveTo(0.07, top, side, middle + 0.105, side, middle + 0.02)
    outline.bezierCurveTo(side, middle - 0.09, 0.06, low + 0.035, 0.022, low)
    return outline
  }
  const outline = drop(new Shape(), -0.012)
  for (let row = -3; row <= 3; row++)
    for (let col = -3; col <= 3; col++) {
      const x = (col + (row % 2 ? 0.5 : 0)) * 0.029
      const y = middle + 0.02 + row * 0.026
      if (Math.hypot(x, (y - middle - 0.02) * 0.95) > 0.088) continue
      outline.holes.push(new Path().absarc(x, y, 0.0062, 0, Math.PI * 2, true))
    }
  const face = new ExtrudeGeometry(outline, { depth: 0.03, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 14 })
  face.translate(0, 0, -0.015)
  const grip = new ExtrudeGeometry(new Shape().absellipse(0, 0, 0.0165, 0.0135, 0, Math.PI * 2), {
    depth: 0.2, bevelEnabled: false, curveSegments: 6,
  })
  grip.rotateX(-Math.PI / 2).translate(0, -0.06, 0)
  const frame = drop(new Shape(), 0)
  frame.holes.push(drop(new Shape(), -0.0125))
  const rim = new ExtrudeGeometry(frame, { depth: 0.036, bevelEnabled: false, curveSegments: 18 }).translate(0, 0, -0.018)
  const out = new Group()
  const dark = lit(INK.frame, { side: DoubleSide })
  out.add(new Mesh(face, lit(color, { side: DoubleSide })), new Mesh(rim, dark), new Mesh(grip, dark))
  out.traverse((o) => {
    o.castShadow = true
  })
  return out
}
