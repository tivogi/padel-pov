/** The scene, the light, and the one movement of this page: from the stand to somebody's eyes. */
import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, NoToneMapping, PCFShadowMap, PerspectiveCamera, Scene,
  ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer,
} from 'three'
import { Ball } from './ball.ts'
import { INK, mix } from './colour.ts'
import { type Court, court, stands } from './court.ts'
import { type Aim, type Cloth, Figure, type Look } from './figure.ts'
import { at, clamp, type Gaze, gaze, RATE } from './gaze.ts'
import { JOINTS, type Point } from './point.ts'

export const FLIGHT = 1.8 // seconds
const LOOKS: Look[] = [
  { skin: '#d59a75', shirt: INK.line, shorts: '#d96f5b', shoes: '#f5f7f2', hair: '#3a2420', head: 'hair long', racket: '#d96f5b' },
  { skin: '#a5694c', shirt: INK.line, shorts: '#d96f5b', shoes: '#f5f7f2', hair: '#f5f7f2', head: 'cap', racket: INK.line },
  { skin: '#c98663', shirt: INK.frame, shorts: INK.glass, shoes: '#f5f7f2', hair: '#6b3f28', head: 'hair long', racket: INK.glass },
  { skin: '#e2ab87', shirt: INK.frame, shorts: INK.glass, shoes: '#f5f7f2', hair: '#201615', head: 'hair short', racket: '#f0a07f' },
]
const smooth = (k: number) => k * k * (3 - 2 * k)
const part = (k: number, from: number, to: number) => smooth(clamp((k - from) / (to - from), 0, 1))

interface Pose {
  p: Vector3
  l: Vector3
  fov: number
}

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
  private readonly seat = new Vector3()
  private point!: Point
  private gazes: Gaze[] = []
  private from: Pose | null = null
  private flown = 1
  private flesh = 0

  constructor(canvas: HTMLCanvasElement, cloth: Cloth, keep = false) {
    this.cloth = cloth
    this.renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: keep, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.toneMapping = NoToneMapping
    this.scene.background = new Color(INK.dusk)
    this.scene.fog = new Fog(mix(INK.dusk, INK.line, 0.12), 30, 120)
    this.scene.add(sky(), new HemisphereLight('#ffe3d2', '#7c8fd0', 1.55))
    const sun = new DirectionalLight('#ffe0bd', 2.5)
    sun.position.set(-17, 10.5, 7)
    sun.castShadow = true
    sun.shadow.mapSize.set(4096, 4096)
    Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 15, bottom: -15, near: 1, far: 52 })
    sun.shadow.bias = -0.0005
    sun.shadow.normalBias = 0.02
    sun.shadow.radius = 2.5
    this.scene.add(sun)
    this.court = court(this.renderer.capabilities.getMaxAnisotropy())
    const { all, behind } = stands()
    this.behind = behind
    this.scene.add(this.court.whole, all, this.ball.group)
  }

  title(text: string): void {
    this.court.title(text)
  }

  play(point: Point, still: boolean): void {
    this.point = point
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
    this.seat.set(...point.file.camera.at)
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

  /** The seat of the real camera. What it saw always fits, whatever the shape of the screen. */
  private stand(): Pose {
    const { at: seat, looks_at, vertical_fov } = this.point.file.camera
    const wide = (Math.tan((vertical_fov * Math.PI) / 360) * 16) / 9
    const shape = this.width / this.height
    const half = Math.max(Math.tan((vertical_fov * Math.PI) / 360), (wide * 0.97) / shape)
    const look = new Vector3(...looks_at)
    return { p: new Vector3(...seat), l: look, fov: (Math.atan(half) * 360) / Math.PI }
  }

  private inside(time: number): Pose {
    const g = this.gazes[this.view]!
    const i = clamp(Math.round(time * RATE), 0, g.eyes.length - 1)
    const e = g.eyes[i]!
    const next = g.eyes[Math.min(i + 1, g.eyes.length - 1)]!
    const k = clamp(time * RATE - i, 0, 1)
    const away = this.point.file.players[this.view]!.side === 'far' ? 1 : -1
    const yaw = (at(g.yaw, time) * Math.PI) / 180
    const pitch = (at(g.pitch, time) * Math.PI) / 180
    const way = new Vector3(Math.sin(yaw) * -away * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * away * Math.cos(pitch))
    const p = new Vector3(e[0] + (next[0] - e[0]) * k, e[1] + (next[1] - e[1]) * k, e[2] + (next[2] - e[2]) * k)
    p.addScaledVector(new Vector3(way.x, 0, way.z).normalize(), 0.07)
    // 62 degrees up and down, unless a wide screen would show more than 92 from side to side and bend the edges.
    const half = Math.min(Math.tan((31 * Math.PI) / 180), Math.tan((46 * Math.PI) / 180) / (this.width / this.height))
    return { p, l: way.multiplyScalar(8).add(p), fov: (Math.atan(half) * 360) / Math.PI }
  }

  size(width: number, height: number, sharp: number): void {
    this.width = width
    this.height = height
    this.renderer.setPixelRatio(sharp)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
  }

  draw(time: number, dt: number): void {
    const to = this.view >= 0 ? this.inside(time) : this.stand()
    let k = 1
    if (this.from) {
      this.flown = Math.min(1, this.flown + dt / FLIGHT)
      k = smooth(this.flown)
      const { p, l, fov } = this.from
      to.p.lerpVectors(p, to.p, k)
      // Over the glass, not through the posts.
      to.p.y += Math.sin(k * Math.PI) * 1.5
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

    const target = new Vector3(...(this.point.ball(time) ?? [0, 1, 0]))
    this.figures.forEach((figure, i) => {
      this.point.joints(i, time, this.joints)
      const eye = new Vector3(...this.point.eyes(i, time))
      figure.pose(this.joints, depth, this.flesh, this.seat, eye, target, this.aim(i, time))
      figure.wear(!(i === this.view && real > 0.8))
      figure.fade(this.point.sees(i, time) ? 1 : 0.35)
    })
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
    add(f.j[0]!, 0.36)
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
    uniforms: { low: c('#ffd9b5'), middle: c(INK.dusk), high: c('#8d8fc4') },
    vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 low, middle, high; varying float h;
      void main(){ gl_FragColor = vec4(mix(mix(low, middle, smoothstep(0.0, 0.16, h)), high, smoothstep(0.14, 0.62, h)), 1.0); }`,
  })
  const dome = new Mesh(new SphereGeometry(200, 32, 16), material)
  dome.renderOrder = -1
  return dome
}
