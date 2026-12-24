/** The bodies: a smooth figure moved by twelve joints, and the dots it comes from. */
import {
  Bone, BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, ExtrudeGeometry, Group, InstancedMesh, LineBasicMaterial,
  LineSegments, Matrix4, Mesh, type MeshBasicMaterial, type MeshToonMaterial, Path, Shape, Skeleton, SkinnedMesh, Vector3,
} from 'three'
import { INK, lit, plain } from './colour.ts'
import { clamp } from './gaze.ts'
import {
  JOINTS, L_ANK, L_ELB, L_HIP, L_KNE, L_SHO, L_WRI, LINKS, type Player, R_ANK, R_ELB, R_HIP, R_KNE, R_SHO, R_WRI, type Vec,
} from './point.ts'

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
  return shapes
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
const GRIP = 0.3 // metres from the wrist to the middle of the racket

export class Figure {
  readonly group = new Group()
  readonly j = Array.from({ length: JOINTS }, () => new Vector3())
  private readonly flat = Array.from({ length: JOINTS }, () => new Vector3())
  private readonly body = new Group()
  private readonly hidden: SkinnedMesh[]
  private readonly bones: Bone[]
  private readonly rest: { a: Vector3; long: number; inverse: Matrix4 }[]
  private readonly names: Map<string, number>
  private readonly dots: InstancedMesh
  private readonly thread: LineSegments
  private readonly racket: Group
  private readonly tall: number
  private readonly right: boolean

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
    const add = (part: string, color: string) => {
      const mesh = new SkinnedMesh(cloth.shapes[part]!, lit(color))
      mesh.bindMode = 'detached'
      mesh.bind(skeleton, new Matrix4())
      mesh.frustumCulled = false
      mesh.castShadow = mesh.receiveShadow = true
      this.body.add(mesh)
      return mesh
    }
    add('skin', look.skin)
    add('shoes', look.shoes)
    this.hidden = [add('shirt', look.shirt), add('shorts', look.shorts), add(look.head, look.hair)]
    if (look.head === 'cap') this.hidden.push(add('hair under', '#2a1c1a'))
    this.racket = racket(look.racket)
    this.body.add(this.racket)

    this.dots = new InstancedMesh(new CircleGeometry(1, 20), plain(INK.line), JOINTS + 1)
    this.dots.frustumCulled = false
    const lines = new BufferGeometry()
    lines.setAttribute('position', new BufferAttribute(new Float32Array(LINKS.length * 6), 3))
    this.thread = new LineSegments(lines, new LineBasicMaterial({ color: INK.line, transparent: true, opacity: 0.55 }))
    this.thread.frustumCulled = false
    this.group.add(this.body, this.dots, this.thread)
  }

  /**
   * `depth` 0 leaves every joint on a flat sheet through the feet, as the camera gives them; 1 puts it in its
   * place. `flesh` 0 is a set of dots; 1 is a body.
   */
  pose(joints: Float64Array, depth: number, flesh: number, seat: Vector3, eye: Vector3, target: Vector3, aim: Aim): void {
    for (let i = 0; i < JOINTS; i++) this.j[i]!.set(joints[i * 3]!, joints[i * 3 + 1]!, joints[i * 3 + 2]!)
    if (depth < 1) {
      const z = (this.j[L_ANK]!.z + this.j[R_ANK]!.z) / 2
      for (let i = 0; i < JOINTS; i++) {
        const joint = this.j[i]!
        const sheet = this.flat[i]!.copy(joint).sub(seat)
        sheet.multiplyScalar((z - seat.z) / sheet.z).add(seat)
        joint.lerpVectors(sheet, joint, depth)
      }
    }
    this.body.visible = flesh > 0.02
    this.dots.visible = this.thread.visible = flesh < 0.98
    if (this.body.visible) this.dress(clamp(flesh, 0.1, 1), eye, target, aim)
    if (this.dots.visible) this.draw(1 - flesh, seat, eye)
  }

  private draw(size: number, seat: Vector3, eye: Vector3): void {
    const m = new Matrix4()
    const at = new Vector3()
    for (let i = 0; i <= JOINTS; i++) {
      at.copy(i < JOINTS ? this.j[i]! : eye)
      m.lookAt(seat, at, UP).setPosition(at)
      const r = (i < JOINTS ? 0.052 : 0.085) * size
      m.scale(new Vector3(r, r, r))
      this.dots.setMatrixAt(i, m)
    }
    this.dots.instanceMatrix.needsUpdate = true
    const line = this.thread.geometry.attributes.position as BufferAttribute
    LINKS.forEach(([a, b], i) => {
      line.setXYZ(i * 2, ...this.j[a]!.toArray())
      line.setXYZ(i * 2 + 1, ...this.j[b]!.toArray())
    })
    line.needsUpdate = true
    ;(this.thread.material as LineBasicMaterial).opacity = 0.55 * size
  }

  private dress(flesh: number, eye: Vector3, target: Vector3, aim: Aim): void {
    const j = this.j
    const hips = j[L_HIP]!.clone().add(j[R_HIP]!).multiplyScalar(0.5)
    const neck = j[L_SHO]!.clone().add(j[R_SHO]!).multiplyScalar(0.5)
    const spine = neck.clone().sub(hips)
    const back = spine.clone().normalize()
    const front = (left: Vector3, right: Vector3) => left.clone().sub(right).cross(back).normalize()
    const low = front(j[L_HIP]!, j[R_HIP]!)
    const high = front(j[L_SHO]!, j[R_SHO]!)
    const h = this.tall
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
    for (const [side, sho, elb, wri, hip, kne, ank] of [
      ['left', L_SHO, L_ELB, L_WRI, L_HIP, L_KNE, L_ANK],
      ['right', R_SHO, R_ELB, R_WRI, R_HIP, R_KNE, R_ANK],
    ] as const) {
      this.limb(`${side} upper arm`, j[sho]!, j[elb]!, high, flesh)
      const arm = this.limb(`${side} forearm`, j[elb]!, j[wri]!, high, flesh)
      this.set(`${side} hand`, j[wri]!, arm, high, 1, flesh)
      this.limb(`${side} thigh`, j[hip]!, j[kne]!, low, flesh)
      this.limb(`${side} shin`, j[kne]!, j[ank]!, low, flesh)
      const toe = low.clone().setY(0).normalize().multiplyScalar(0.1 * h)
      toe.y = clamp(0.02 * h - j[ank]!.y, -0.12 * h, 0)
      this.set(`${side} foot`, j[ank]!, toe.normalize(), UP, 1, flesh)
    }
    this.swing(j[this.right ? R_WRI : L_WRI]!, j[this.right ? R_ELB : L_ELB]!, high, flesh, aim)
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

  /** Around a hit the racket points at the ball. The rest of the time it is held up in front. */
  private swing(wrist: Vector3, elbow: Vector3, ahead: Vector3, flesh: number, aim: Aim): void {
    const way = wrist.clone().sub(elbow).normalize().multiplyScalar(0.75).addScaledVector(UP, 0.65).addScaledVector(ahead, 0.25)
    way.normalize()
    let face = ahead.clone()
    if (aim.ball && aim.near > 0) {
      const to = aim.ball.clone().sub(wrist)
      if (to.length() < 1.6) way.lerp(to.normalize(), aim.near).normalize()
      face = face.lerp(aim.leaves, aim.near)
    }
    face.addScaledVector(way, -face.dot(way))
    if (face.lengthSq() < 1e-4) face.set(way.z, 0, -way.x)
    frame(way, face.normalize(), this.racket.matrix).setPosition(wrist)
    this.racket.matrix.scale(new Vector3(flesh, flesh, flesh))
    this.racket.matrixAutoUpdate = false
    this.racket.matrixWorldNeedsUpdate = true
  }

  /** From inside, one's own head and clothes would cover the view. Arms, racket and the whole shadow stay. */
  wear(all: boolean): void {
    for (const mesh of this.hidden) {
      const cloth = mesh.material as MeshToonMaterial
      cloth.colorWrite = cloth.depthWrite = all
    }
  }

  /** Yellow while somebody is about to choose this player. */
  point(on: boolean): void {
    const color = on ? INK.ball : INK.line
    ;(this.dots.material as MeshBasicMaterial).color.set(color)
    ;(this.thread.material as LineBasicMaterial).color.set(color)
  }

  fade(opacity: number): void {
    this.body.traverse((o) => {
      if (o instanceof Mesh) {
        o.material.transparent = opacity < 1
        o.material.opacity = opacity
      }
    })
  }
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
