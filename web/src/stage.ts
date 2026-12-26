/** The scene, the light, and the one movement of this page: from the stand to somebody's eyes. */
import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, NoToneMapping, PCFShadowMap, PerspectiveCamera, RingGeometry, Scene,
  ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer,
} from 'three'
import { Ball } from './ball.ts'
import { HAZE, INK, PAIR, see } from './colour.ts'
import { BOARD, boardAt, type Court, court, stands } from './court.ts'
import { type Aim, type Cloth, Figure, type Look } from './figure.ts'
import { clamp, type Gaze, gaze, look } from './gaze.ts'
import { JOINTS, L_ANK, type Point, R_ANK, type Vec } from './point.ts'

export const FLIGHT = 1.8 // seconds
export const WIPE = 0.35 // seconds that the board takes to say who won
const LOOKS: Look[] = [
  { skin: '#d59a75', shirt: PAIR.far.fill, shorts: '#d96f5b', shoes: '#f5f7f2', hair: '#3a2420', head: 'hair long', racket: '#d96f5b' },
  { skin: '#a5694c', shirt: PAIR.far.fill, shorts: '#d96f5b', shoes: '#f5f7f2', hair: '#f5f7f2', head: 'cap', racket: INK.glass },
  { skin: '#c98663', shirt: PAIR.near.fill, shorts: INK.glass, shoes: '#f5f7f2', hair: '#6b3f28', head: 'hair long', racket: INK.glass },
  { skin: '#e2ab87', shirt: PAIR.near.fill, shorts: INK.glass, shoes: '#f5f7f2', hair: '#201615', head: 'hair short', racket: '#d96f5b' },
]
/** What has to be in the picture from a place in the stand: the title, the turf and the top of the far wall. */
export const frame = (p: Vector3): Vector3[] =>
  [-1, 1].flatMap((s) => [new Vector3((s * BOARD.wide) / 2, 0, boardAt(p)), new Vector3(s * 5.1, 0, 10), new Vector3(s * 5.1, 4.1, -10)])
const CENTRE = new Vector3(0, 0, 0.4)
const HIGHEST = (52 * Math.PI) / 180 // a stand steeper than this is a map
const smooth = (k: number) => k * k * (3 - 2 * k)
const part = (k: number, from: number, to: number) => smooth(clamp((k - from) / (to - from), 0, 1))

/** Where the camera is, a place that it looks at, and its vertical angle. */
export interface Pose {
  p: Vector3
  l: Vector3
  fov: number
}

/**
 * The seat of the real camera. On a screen that is taller than what it saw, the same seat some rows higher, with a
 * longer lens: the court is longer than wide, so from there it fills the screen.
 */
export function standAt(seat: Vec, shape: number): Pose {
  const real = new Vector3(...seat).sub(CENTRE)
  const low = Math.atan2(real.y, real.z)
  const from = (angle: number) => {
    const far = real.length() * (1 + 0.4 * ((angle - low) / (HIGHEST - low)))
    return fit(new Vector3(real.x, Math.sin(angle) * far, Math.cos(angle) * far).add(CENTRE), shape)
  }
  let best = from(low)
  if (best.spare < 0.01) return best
  let [a, b] = [low, HIGHEST]
  for (let i = 0; i < 12; i++) {
    const middle = (a + b) / 2
    best = from(middle)
    if (best.spare > 0) a = middle
    else b = middle
  }
  return best
}

/** The narrowest view from `p` with everything in it, in the middle. `spare` is the empty part of the height. */
function fit(p: Vector3, shape: number): Pose & { spare: number } {
  const all = frame(p)
  let tilt = Math.atan2(-p.y, p.z)
  let [up, down, side] = [0, 0, 0]
  for (let i = 0; i < 4; i++) {
    const [c, s] = [Math.cos(tilt), Math.sin(tilt)]
    ;[up, down, side] = [-9, 9, 0]
    for (const f of all) {
      const [x, y, z] = [f.x - p.x, f.y - p.y, p.z - f.z]
      const deep = z * c + y * s
      const high = (y * c - z * s) / deep
      up = Math.max(up, high)
      down = Math.min(down, high)
      side = Math.max(side, Math.abs(x) / deep)
    }
    if (i < 3) tilt += Math.atan((up + down) / 2)
  }
  const half = Math.max((up - down) / 2, (side * 1.02) / shape)
  const l = new Vector3(p.x, p.y + Math.sin(tilt) * 20, p.z - Math.cos(tilt) * 20)
  return { p, l, fov: (Math.atan(half) * 360) / Math.PI, spare: 1 - (up - down) / 2 / half }
}

/** One moment of the way from a place to another: over the walls, never through the glass. */
export function path(from: Vector3, to: Vector3, k: number): Vector3 {
  const down = to.y < from.y
  // Going down the camera advances first and drops later; going up it is the other way around.
  const at = (share: number, first: number) => {
    const early = smooth(clamp(share * (1 + first), 0, 1))
    const late = smooth(clamp(share * (1 + first) - first, 0, 1))
    const [flat, high] = down ? [early, late] : [late, early]
    const p = new Vector3().lerpVectors(from, to, flat)
    p.y = from.y + (to.y - from.y) * high + Math.sin(((flat + high) / 2) * Math.PI) * 1.5
    return p
  }
  let first = 0
  if (Math.max(from.z, to.z) > WALL.z)
    for (; first < 0.9; first += 0.05) {
      let clear = true
      for (let i = 0; i <= 60 && clear; i++) {
        const p = at(i / 60, first)
        clear = Math.abs(p.z - WALL.z) > 0.6 || p.y > WALL.high
      }
      if (clear) break
    }
  return at(k, first)
}
const WALL = { z: 10, high: 4.4 }

export class Stage {
  readonly camera = new PerspectiveCamera(22, 1, 0.05, 260)
  readonly figures: Figure[] = []
  view = -1 // whose eyes; -1 is the stand
  width = 1
  height = 1
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly court: Court
  private readonly behind
  private readonly ball = new Ball()
  private readonly joints = new Float64Array(JOINTS * 3)
  private readonly cloth: Cloth
  private seat!: Pose
  private point!: Point
  private gazes: Gaze[] = []
  private from: Pose | null = null
  private flown = 1
  private flesh = 0
  private time = 0
  /** Around the feet of who serves, and of the two that win. */
  private readonly rings = [0, 1].map(() => new Mesh(new RingGeometry(0.86, 1, 56), see(INK.ball, 1)))
  private still = false
  /** How much of the first picture's wait has gone by, 0 to 1. */
  settled = 1

  constructor(canvas: HTMLCanvasElement, cloth: Cloth, keep = false) {
    this.cloth = cloth
    this.renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: keep, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.toneMapping = NoToneMapping
    this.scene.background = new Color(HAZE)
    this.scene.fog = new Fog(HAZE, 30, 130)
    this.scene.add(sky(), new HemisphereLight('#ffe3d2', '#7c8fd0', 1.55))
    const sun = new DirectionalLight('#ffe0bd', 2.5)
    sun.position.set(-17, 10.5, 7)
    sun.castShadow = true
    sun.shadow.mapSize.set(4096, 4096)
    Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 15, bottom: -15, near: 1, far: 52 })
    sun.shadow.bias = -0.0005
    sun.shadow.normalBias = 0.02
    sun.shadow.radius = 5
    sun.shadow.intensity = 0.62
    this.scene.add(sun)
    this.court = court(this.renderer.capabilities.getMaxAnisotropy())
    const { all, behind } = stands()
    this.behind = behind
    this.scene.add(this.court.whole, all, this.ball.group, ...this.rings)
    for (const r of this.rings) {
      r.rotation.x = -Math.PI / 2
      r.renderOrder = 1
    }
  }

  title(text: string, point: string): void {
    this.court.title(text)
    this.court.point(point)
  }

  /** How much of the news is out: 0 until the point is won, 1 a moment later. Only the moment decides it. */
  news(time: number): number {
    const { decided, file } = this.point
    if (!file.ending.won || time < decided - 1e-6) return 0
    return this.still ? 1 : smooth(clamp((time - decided) / WIPE, 0, 1))
  }

  play(point: Point, still: boolean): void {
    this.point = point
    this.still = still
    for (const f of this.figures) this.scene.remove(f.group)
    this.figures.length = 0
    const women = point.file.source.name.startsWith('Women')
    point.file.players.forEach((player, i) => {
      const look = LOOKS[i]!
      const head = look.head === 'hair long' && !women ? 'hair short' : look.head === 'hair short' && women ? 'hair long' : look.head
      const figure = new Figure(this.cloth, { ...look, head }, player)
      this.figures.push(figure)
      this.scene.add(figure.group)
    })
    this.gazes = point.file.players.map((_, i) => gaze(point, i, still))
    this.ball.follow(point)
    this.settle()
  }

  private settle(): void {
    this.seat = standAt(this.point.file.camera.at, this.width / this.height)
    // The board of the title lies back a little, towards whoever looks from above.
    const { board } = this.court
    board.position.z = boardAt(this.seat.p)
    board.rotation.x = -0.6 * Math.atan2(this.seat.p.y, this.seat.p.z - board.position.z)
  }

  /** `now` jumps there without flying, for people who asked for less movement. */
  go(view: number, now: boolean): void {
    if (view === this.view) return
    this.from = now ? null : { p: this.camera.position.clone(), l: this.ahead(), fov: this.camera.fov }
    this.flown = now ? 1 : 0
    this.view = view
  }

  get flying(): boolean {
    return this.from !== null
  }

  private ahead(): Vector3 {
    return this.camera.getWorldDirection(new Vector3()).multiplyScalar(8).add(this.camera.position)
  }

  private inside(time: number): Pose {
    const { eye, way, half } = look(this.gazes[this.view]!, time, this.width / this.height, this.still || time > 0 ? 1 : this.settled)
    const p = new Vector3(...eye)
    return { p, l: new Vector3(...way).multiplyScalar(8).add(p), fov: (Math.atan(half) * 360) / Math.PI }
  }

  /** Can be called as often as the page likes: the same size again does nothing, and a new one is drawn at once. */
  size(width: number, height: number, sharp: number): void {
    if (width < 1 || height < 1) return
    if (width === this.width && height === this.height && sharp === this.renderer.getPixelRatio()) return
    this.width = width
    this.height = height
    this.renderer.setPixelRatio(sharp)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    if (!this.point) return
    this.settle()
    this.draw(this.time, 0)
  }

  draw(time: number, dt: number): void {
    this.time = time
    const to = this.view >= 0 ? this.inside(time) : { ...this.seat, p: this.seat.p.clone(), l: this.seat.l.clone() }
    let k = 1
    if (this.from) {
      this.flown = Math.min(1, this.flown + dt / FLIGHT)
      k = smooth(this.flown)
      const { p, l, fov } = this.from
      to.p.copy(path(p, to.p, this.flown))
      to.l.lerpVectors(l, to.l, smooth(Math.min(1, k * 1.12)))
      to.fov = fov + (to.fov - fov) * k
      if (this.flown >= 1) this.from = null
    }
    const inside = this.view >= 0
    // Dots gain depth and flesh on the way in, and lose them on the way out.
    const real = inside ? k : 1 - k
    const depth = this.from ? part(real, 0.02, 0.4) : Number(inside)
    this.flesh = this.from ? part(real, 0.12, 0.62) : Number(inside)
    const { near } = this.court
    near.visible = this.behind.visible = real > 0.05
    near.scale.y = Math.max(0.001, part(real, 0.05, 0.6))
    this.behind.scale.y = near.scale.y
    this.camera.position.copy(to.p)
    this.camera.fov = to.fov
    this.camera.lookAt(to.l)
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()

    const target = new Vector3(...this.point.aim(time))
    const news = this.news(time)
    this.court.won(news)
    const serves = time < this.point.serve ? this.point.file.hits[0]!.player : -1
    let used = 0
    this.figures.forEach((figure, i) => {
      this.point.joints(i, time, this.joints)
      const eye = new Vector3(...this.point.eyes(i, time))
      figure.wear(!(i === this.view && real > 0.8))
      figure.fade(this.point.sees(i, time))
      const wins = news > 0 && this.point.file.players[i]!.side === this.point.file.ending.won
      figure.shine(wins || i === serves)
      if (wins || i === serves) {
        const [a, b] = [L_ANK * 3, R_ANK * 3]
        const ring = this.rings[used++]!
        ring.position.set((this.joints[a]! + this.joints[b]!) / 2, 0.016, (this.joints[a + 2]! + this.joints[b + 2]!) / 2)
        // It opens around who wins, and closes around who is going to serve.
        ring.scale.setScalar(wins ? 0.25 + 0.4 * news : 0.55 + (this.still ? 0 : 0.9 * (1 - smooth(this.settled))))
      }
      figure.pose(this.joints, depth, this.flesh, this.seat.p, eye, target, this.aim(i, time))
      figure.draw(this.flesh, this.camera, this.height)
    })
    this.rings.forEach((r, i) => (r.visible = i < used))
    this.court.draw(this.camera, this.height)
    this.ball.draw(this.point, time, this.camera, this.height, this.flesh)
    this.renderer.render(this.scene, this.camera)
  }

  private aim(player: number, time: number): Aim {
    let near = 0
    let ball: Vector3 | null = null
    const leaves = new Vector3(0, 0, 1)
    for (const h of this.point.file.hits) {
      if (h.player !== player || Math.abs(h.time - time) > 0.3) continue
      near = smooth(1 - Math.abs(h.time - time) / 0.3)
      ball = new Vector3(...h.at)
      const after = this.point.ball(h.time + 0.08)
      if (after) leaves.set(after[0] - h.at[0], after[1] - h.at[1], after[2] - h.at[2]).normalize()
    }
    return { near, ball, leaves }
  }

  /** Where a player is on the screen, in pixels. */
  box(player: number): { left: number; top: number; right: number; bottom: number } {
    const f = this.figures[player]!
    const v = new Vector3()
    const out = { left: 1e9, top: 1e9, right: -1e9, bottom: -1e9 }
    const add = (p: Vector3, lift: number) => {
      v.copy(p)
      v.y += lift
      v.project(this.camera)
      const [x, y] = [((v.x + 1) * this.width) / 2, ((1 - v.y) * this.height) / 2]
      out.left = Math.min(out.left, x)
      out.right = Math.max(out.right, x)
      out.top = Math.min(out.top, y)
      out.bottom = Math.max(out.bottom, y)
    }
    for (const j of f.j) add(j, 0)
    add(f.head, 0.17)
    return out
  }
}

/** Three bands of evening. */
function sky(): Mesh {
  const c = (hex: string) => ({ value: new Color(hex).convertLinearToSRGB() })
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { low: c(HAZE), middle: c(INK.dusk), high: c('#8d8fc4') },
    vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 low, middle, high; varying float h;
      void main(){ gl_FragColor = vec4(mix(mix(low, middle, smoothstep(0.02, 0.2, h)), high, smoothstep(0.16, 0.66, h)), 1.0); }`,
  })
  const dome = new Mesh(new SphereGeometry(200, 32, 16), material)
  dome.renderOrder = -1
  return dome
}
