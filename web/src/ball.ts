/** The ball, its trail, and what it leaves where it touches something. */
import {
  BackSide, BufferAttribute, BufferGeometry, CircleGeometry, Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh,
  type MeshBasicMaterial, type PerspectiveCamera, PlaneGeometry, RingGeometry, SphereGeometry, Vector3,
} from 'three'
import { INK, plain, see } from './colour.ts'
import type { Point, Surface, Vec } from './point.ts'

const RADIUS = 0.0325
const LEAST = 13 // pixels: the ball must never get lost
const TRAIL = 30
const DOTS = 26

export class Ball {
  readonly group = new Group()
  private readonly ball = new Mesh(new SphereGeometry(1, 28, 20), plain(INK.ball))
  private readonly rim = new Mesh(new SphereGeometry(1, 28, 20), plain(INK.frame, { side: BackSide }))
  private readonly shadow = new Mesh(new CircleGeometry(1, 28), see(INK.frame, 0.4))
  private readonly trail: Mesh
  private readonly ribbon = new Float32Array(TRAIL * 6)
  private readonly dots = new InstancedMesh(new CircleGeometry(1, 14), plain(INK.ball), DOTS)
  private readonly marks: Mark[] = []
  /** Where the point ends for the ball: the net can stop it before the last picture. */
  private last = { time: Infinity, at: [0, 0, 0] as Vec }

  constructor() {
    const shape = new BufferGeometry()
    const index: number[] = []
    for (let i = 0; i < TRAIL - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    shape.setIndex(index)
    shape.setAttribute('position', new BufferAttribute(this.ribbon, 3).setUsage(DynamicDrawUsage))
    // It fades towards its tail: what the eye keeps of a fast ball, not a band that hangs in the air.
    const color = new Color(INK.ball)
    const tones = Array.from({ length: TRAIL * 2 }, (_, i) => [color.r, color.g, color.b, 0.55 * (1 - Math.floor(i / 2) / (TRAIL - 1)) ** 1.6]).flat()
    shape.setAttribute('color', new BufferAttribute(new Float32Array(tones), 4))
    this.trail = new Mesh(shape, see('#ffffff', 1, { vertexColors: true }))
    this.trail.renderOrder = 3
    this.trail.frustumCulled = this.dots.frustumCulled = false
    this.ball.castShadow = true
    this.shadow.rotation.x = -Math.PI / 2
    this.shadow.position.y = 0.012
    this.shadow.renderOrder = 1
    this.group.add(this.ball, this.rim, this.shadow, this.trail, this.dots)
  }

  /** The marks of a point are known beforehand: each one lives for a moment after its time. */
  follow(point: Point): void {
    for (const m of this.marks) this.group.remove(m.mesh)
    this.marks.length = 0
    for (const b of point.file.bounces) this.marks.push(...touch(b.surface, new Vector3(...b.at), b.time))
    for (const h of point.file.hits) this.marks.push(contact(new Vector3(...h.at), h.time))
    const { path, every } = point.file.ball
    const end = path.findLastIndex((p) => p)
    this.last = { time: end / every / point.file.fps, at: path[end]! }
    if (point.file.ending.how === 'net') {
      // It stays on the side of who hit it.
      const side = Math.sign(point.file.hits.at(-1)!.at[2])
      this.last.at = [this.last.at[0], this.last.at[1], side * Math.max(RADIUS + 0.01, side * this.last.at[2])]
      this.marks.push(stopped(new Vector3(...this.last.at), this.last.time))
    }
    for (const m of this.marks) this.group.add(m.mesh)
  }

  draw(point: Point, time: number, camera: PerspectiveCamera, tall: number, flesh: number): void {
    const here = time >= this.last.time ? this.last.at : point.ball(time)
    this.group.visible = !!here
    if (!here) return
    const at = new Vector3(...here)
    const pixel = (p: Vector3) =>
      (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(0.3, p.distanceTo(camera.position))) / tall
    const r = Math.max(RADIUS * 1.15, (LEAST / 2) * pixel(at))
    this.ball.position.copy(at)
    this.ball.scale.setScalar(r)
    // From the stand nobody hides it: a ball behind a head is still the thing to look at.
    for (const [mesh, order] of [[this.rim, 8], [this.ball, 9]] as const) {
      ;(mesh.material as MeshBasicMaterial).depthTest = flesh > 0.5
      mesh.renderOrder = flesh > 0.5 ? 0 : order
    }
    this.rim.position.copy(at)
    this.rim.scale.setScalar(r + 1.6 * pixel(at))
    this.shadow.position.x = at.x
    this.shadow.position.z = at.z
    const spread = 0.055 + Math.min(0.09, at.y * 0.028)
    this.shadow.scale.set(spread, spread, 1)
    ;(this.shadow.material as MeshBasicMaterial).opacity = 0.5 / (1 + at.y * 0.5)

    // Seen from the stand by the machine: one dot for each frame. From inside: a smear, like the eye sees it.
    this.dots.visible = flesh < 0.5
    this.trail.visible = !this.dots.visible
    if (this.dots.visible) {
      const m = new Matrix4()
      const last = Math.floor(time * point.file.fps)
      for (let i = 0; i < DOTS; i++) {
        const p = point.ball((last - i) / point.file.fps)
        const spot = p && last - i >= 0 ? new Vector3(...p) : at
        const size = p && last - i >= 0 ? pixel(spot) * 3.1 * (1 - i / DOTS) : 0
        m.lookAt(camera.position, spot, camera.up).scale(new Vector3(size, size, size)).setPosition(spot)
        this.dots.setMatrixAt(i, m)
      }
      this.dots.instanceMatrix.needsUpdate = true
    } else {
      const side = new Vector3()
      const to = new Vector3()
      for (let i = 0; i < TRAIL; i++) {
        const t = Math.max(0, time - i * 0.0075)
        const a = new Vector3(...(point.ball(t) ?? here))
        const ahead = new Vector3(...(point.ball(Math.min(time, t + 0.02)) ?? here))
        const b = new Vector3(...(point.ball(Math.max(0, t - 0.02)) ?? here))
        side.copy(ahead).sub(b).cross(to.copy(camera.position).sub(a))
        const width = Math.min(0.03, RADIUS * 0.5 + pixel(a) * 1.2) * (1 - 0.75 * (i / TRAIL)) * Math.min(1, a.distanceTo(camera.position) / 1.5)
        if (side.lengthSq() > 1e-9) side.normalize().multiplyScalar(width)
        else side.set(0, 0, 0)
        this.ribbon.set([a.x + side.x, a.y + side.y, a.z + side.z, a.x - side.x, a.y - side.y, a.z - side.z], i * 6)
      }
      this.trail.geometry.attributes.position!.needsUpdate = true
    }
    for (const m of this.marks) {
      const age = (time - m.time) / m.lasts
      m.mesh.visible = time >= m.time && age < 1 && flesh > 0.5
      if (!m.mesh.visible) continue
      m.grow(age, camera)
      // A mark on the glass next to one's face would be a wall.
      ;(m.mesh.material as MeshBasicMaterial).opacity *= Math.min(1, Math.max(0, m.mesh.position.distanceTo(camera.position) - 0.7))
    }
  }
}

interface Mark {
  mesh: Mesh
  time: number
  lasts: number
  grow(age: number, camera: PerspectiveCamera): void
}
const out = (k: number) => 1 - (1 - k) ** 3

function ring(at: Vector3, time: number, turn: (m: Mesh, c: PerspectiveCamera) => void, size: number, lasts: number, color: string): Mark {
  const mesh = new Mesh(new RingGeometry(0.72, 1, 40), see(color, 1, { depthTest: true }))
  mesh.position.copy(at)
  mesh.renderOrder = 4
  return {
    mesh,
    time,
    lasts,
    grow(age, camera) {
      turn(mesh, camera)
      mesh.scale.setScalar(0.04 + size * out(age))
      ;(mesh.material as MeshBasicMaterial).opacity = (1 - age) * 0.9
    },
  }
}

/** A ring on the turf; on the glass, a ring and a line of light that runs along the pane. */
function touch(surface: Surface, at: Vector3, time: number): Mark[] {
  if (surface === 'floor') {
    const spot = at.clone().setY(0.014)
    return [ring(spot, time, (m) => m.rotation.set(-Math.PI / 2, 0, 0), 0.34, 0.6, INK.line)]
  }
  const sideways = surface === 'left' || surface === 'right'
  const turn = sideways ? Math.PI / 2 : 0
  const spot = at.clone()
  if (sideways) spot.x = Math.sign(at.x) * 4.985
  else spot.z = Math.sign(at.z) * 9.985
  const streak = new Mesh(new PlaneGeometry(1, 0.03), see(INK.line, 1))
  streak.position.copy(spot)
  streak.rotation.y = turn
  streak.renderOrder = 4
  return [
    ring(spot, time, (m) => m.rotation.set(0, turn, 0), 0.5, 0.55, INK.line),
    ring(spot, time + 0.07, (m) => m.rotation.set(0, turn, 0), 0.8, 0.6, INK.glass),
    {
      mesh: streak,
      time,
      lasts: 0.35,
      grow(age) {
        streak.scale.x = 0.2 + 2.6 * out(age)
        ;(streak.material as MeshBasicMaterial).opacity = (1 - age) ** 2
      },
    },
  ]
}

/** The net keeps the ball: a ring that does not go away, because nothing comes after it. */
function stopped(at: Vector3, time: number): Mark {
  const mark = ring(at, time, (m) => m.rotation.set(0, 0, 0), 0.26, Infinity, INK.line)
  return { ...mark, grow: () => {
    mark.mesh.scale.setScalar(0.2)
    ;(mark.mesh.material as MeshBasicMaterial).opacity = 0.9
  } }
}

const contact = (at: Vector3, time: number) =>
  ring(at, time, (m, camera) => m.quaternion.copy(camera.quaternion), 0.24, 0.28, INK.line)
