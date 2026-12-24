/** The court with its official sizes: 20 by 10 metres, service lines at 6.95, glass of 3 and mesh up to 4. */
import {
  BoxGeometry, type BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Group, InstancedMesh, type Material, Matrix4, Mesh, PlaneGeometry,
  RepeatWrapping, SphereGeometry, SRGBColorSpace, TubeGeometry, Vector3,
} from 'three'
import { INK, lit, plain, see } from './colour.ts'

const SERVICE = 6.95
const TALL = 2.3

export interface Court {
  whole: Group
  /** The back wall next to the camera: it would be in the way of the stand, so it rises on the way in. */
  near: Group
  title(text: string): void
}

export function court(sharp: number): Court {
  const whole = new Group()
  const near = new Group()
  whole.add(near)
  const put = (parent: Group, mesh: Mesh, x: number, y: number, z: number, shadows = '') => {
    mesh.position.set(x, y, z)
    mesh.castShadow = shadows.includes('c')
    mesh.receiveShadow = shadows.includes('r')
    parent.add(mesh)
    return mesh
  }
  const flat = (w: number, h: number, material: Material, y: number, x = 0, z = 0) => {
    const mesh = put(whole, new Mesh(new PlaneGeometry(w, h), material), x, y, z, 'r')
    mesh.rotation.x = -Math.PI / 2
    return mesh
  }
  flat(400, 400, lit(INK.ground), -0.03)
  put(whole, new Mesh(new BoxGeometry(10.5, 0.06, 20.5), lit(INK.frame)), 0, -0.032, 0, 'r')
  flat(10, 20, lit(INK.turf), 0.002)
  const paint = lit(INK.line)
  flat(10, 0.05, paint, 0.008, 0, SERVICE)
  flat(10, 0.05, paint, 0.008, 0, -SERVICE)
  flat(0.05, SERVICE * 2, paint, 0.008)

  // The title is painted on the turf, where courts carry their lettering. And like there, it is painted
  // tall, so that from the stand it looks right.
  const board = document.createElement('canvas')
  board.width = 2048
  board.height = 610
  const letters = new CanvasTexture(board)
  letters.colorSpace = SRGBColorSpace
  letters.anisotropy = sharp
  flat(9.4, 2.8, lit('#ffffff', { map: letters, transparent: true }), 0.01, 0, 8.47)

  const mesh = document.createElement('canvas')
  mesh.width = mesh.height = 64
  const g = mesh.getContext('2d')!
  g.strokeStyle = INK.frame
  g.lineWidth = 5
  g.strokeRect(0, 0, 64, 64)
  const wire = (w: number, h: number, size: number, opacity: number) => {
    const map = new CanvasTexture(mesh)
    map.wrapS = map.wrapT = RepeatWrapping
    map.anisotropy = sharp
    map.repeat.set(w / size, h / size)
    return see('#ffffff', opacity, { map })
  }
  const shine = new CanvasTexture(streaks())
  shine.colorSpace = SRGBColorSpace
  const pane = see(INK.glass, 0.13)
  const glare = see('#ffffff', 0.2, { map: shine })
  const steel = lit(INK.frame)
  const edge = see(INK.glass, 0.85)

  const wall = (parent: Group, w: number, h: number, x: number, y: number, z: number, along: 'x' | 'z', wired = false) => {
    for (const material of wired ? [wire(w, h, 0.2, 0.62)] : [pane, glare]) {
      const sheet = put(parent, new Mesh(new PlaneGeometry(w, h), material), x, y, z)
      if (along === 'z') sheet.rotation.y = Math.PI / 2
      sheet.renderOrder = 2
    }
    if (wired) return
    // The seams between panes, brighter than the panes: that is what makes glass look like glass.
    for (let s = -w / 2; s <= w / 2 + 0.01; s += 2) {
      const seam = put(parent, new Mesh(new BoxGeometry(0.022, h, 0.022), edge), x, y, z)
      seam.position[along] += s
    }
    const rim = new Mesh(new BoxGeometry(along === 'x' ? w : 0.026, 0.026, along === 'x' ? 0.026 : w), edge)
    put(parent, rim, x, y + h / 2, z)
  }
  const post = (parent: Group, x: number, z: number, h: number) =>
    put(parent, new Mesh(new BoxGeometry(0.09, h, 0.09), steel), x, h / 2, z, 'c')
  const bar = (parent: Group, x: number, y: number, z: number, w: number, d: number) =>
    put(parent, new Mesh(new BoxGeometry(w, 0.06, d), steel), x, y, z, 'c')

  for (const s of [-1, 1]) {
    const back = s > 0 ? near : whole
    const z = s * 10
    wall(back, 10, 3, 0, 1.5, z, 'x')
    wall(back, 10, 1, 0, 3.5, z, 'x', true)
    bar(back, 0, 3, z, 10, 0.06)
    bar(back, 0, 4, z, 10, 0.06)
    for (const x of [-5, -3, -1, 1, 3, 5]) post(back, x, z, 4)
    for (const e of [-1, 1]) {
      const x = e * 5
      wall(whole, 2, 3, x, 1.5, s * 9, 'z')
      wall(whole, 2, 2, x, 1, s * 7, 'z')
      wall(whole, 2, 1, x, 3.5, s * 9, 'z', true)
      wall(whole, 2, 1, x, 2.5, s * 7, 'z', true)
      wall(whole, 4.7, 3, x, 1.5, s * 3.65, 'z', true)
      bar(whole, x, 3, s * 9, 0.06, 2)
      bar(whole, x, 2, s * 7, 0.06, 2)
      bar(whole, x, 3, s * 3.65, 0.06, 4.7)
      bar(whole, x, 3, s * 7, 0.06, 2)
      bar(whole, x, 4, s * 9, 0.06, 2)
      for (const q of [8, 6, 3.6, 1.3]) post(whole, x, s * q, q === 8 ? 4 : 3)
    }
  }

  // The net: 88 centimetres in the middle, 92 at the posts.
  const top = (x: number) => 0.88 + 0.04 * (x / 5) ** 2
  const sheet = new PlaneGeometry(10, 0.9, 40, 1)
  const spots = sheet.attributes.position!
  for (let i = 0; i < spots.count; i++) spots.setY(i, spots.getY(i) > 0 ? top(spots.getX(i)) : 0.02)
  put(whole, new Mesh(sheet, wire(10, 0.9, 0.08, 0.85)), 0, 0, 0).renderOrder = 1
  const tape = new CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => new Vector3(-5 + i * 1.25, top(-5 + i * 1.25), 0)))
  put(whole, new Mesh(new TubeGeometry(tape, 40, 0.035, 8), lit(INK.line)), 0, 0, 0, 'c')
  put(whole, new Mesh(new BoxGeometry(0.05, 0.86, 0.012), lit(INK.line)), 0, 0.44, 0, 'c')

  return {
    whole,
    near,
    title(text) {
      const pen = board.getContext('2d')!
      pen.clearRect(0, 0, board.width, board.height)
      pen.fillStyle = INK.line
      pen.textAlign = 'center'
      let size = 400
      pen.fontStretch = 'condensed'
      pen.save()
      pen.scale(1, TALL)
      do {
        size -= 4
        pen.font = `800 ${size}px "Saira Variable", Saira, sans-serif`
      } while (pen.measureText(text).width > 1990)
      pen.fillText(text, 1024, (board.height / 2 / TALL) + size * 0.3)
      pen.restore()
      letters.needsUpdate = true
    },
  }
}

/** Two slanted reflections. */
function streaks(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 256
  const g = c.getContext('2d')!
  for (let pane = 0; pane < 5; pane++) {
    const x = pane * 205 + 40 + ((pane * 67) % 50)
    for (const [shift, width, alpha] of [[0, 46, 0.55], [62, 14, 0.4]] as const) {
      g.fillStyle = `rgba(255,255,255,${alpha})`
      g.beginPath()
      g.moveTo(x + shift + 90, 0)
      g.lineTo(x + shift + 90 + width, 0)
      g.lineTo(x + shift + width, 256)
      g.lineTo(x + shift, 256)
      g.fill()
    }
  }
  return c
}

/** Four stands with people in them. Shapes, not faces. */
export function stands(): { all: Group; behind: Group } {
  const all = new Group()
  const behind = new Group()
  all.add(behind)
  const rows = 8
  const step = { deep: 0.95, high: 0.5 }
  let seed = 7
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  // Quieter than anything on the court: this is a crowd, not the subject.
  const tones = ['#a65a4c', '#b9654f', '#c87558', '#d98b69', '#e6a07c', '#94504a', '#7d4a50']
  const seats: { x: number; y: number; z: number; tone: string; turn: number; group: Group }[] = []
  for (const [side, length] of [['far', 26], ['near', 26], ['left', 24], ['right', 24]] as const) {
    const group = side === 'near' ? behind : all
    const turn = { far: 0, near: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[side]
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const start = side === 'far' || side === 'near' ? 14.5 : 9.5
    const place = (along: number, away: number) => [along * c - away * s, -along * s - away * c] as const
    for (let r = 0; r < rows; r++) {
      const high = 0.7 + (r + 1) * step.high
      const box = new Mesh(new BoxGeometry(length, high, step.deep), lit(r % 2 ? INK.far : INK.dusk))
      const [x, z] = place(0, start + r * step.deep)
      box.position.set(x, high / 2 - 0.03, z)
      box.rotation.y = turn
      box.castShadow = r === rows - 1
      box.receiveShadow = true
      group.add(box)
      for (let i = -length / 2 + 0.5; i < length / 2; i += 0.62) {
        if (chance() < 0.24) continue
        const [px, pz] = place(i + chance() * 0.16, start + r * step.deep)
        seats.push({ x: px, y: high, z: pz, tone: tones[Math.floor(chance() * tones.length)]!, turn, group })
      }
    }
  }
  const people = (group: Group) => {
    const here = seats.filter((s) => s.group === group)
    const make = (shape: BufferGeometry, up: number, tone: (s: (typeof here)[number]) => string) => {
      const mesh = new InstancedMesh(shape, lit('#ffffff'), here.length)
      const m = new Matrix4()
      here.forEach((s, i) => {
        m.makeRotationY(s.turn).setPosition(s.x, s.y + up, s.z)
        mesh.setMatrixAt(i, m)
        mesh.setColorAt(i, plain(tone(s)).color)
      })
      group.add(mesh)
    }
    make(new CapsuleGeometry(0.19, 0.34, 3, 9).scale(1.1, 1, 0.75), 0.32, (s) => s.tone)
    make(new SphereGeometry(0.115, 10, 8).scale(0.92, 1.15, 1), 0.82, (s) => ['#b8745a', '#8a5344', '#c98a6b'][Math.abs(Math.round(s.x * 7 + s.y * 3)) % 3]!)
  }
  people(all)
  people(behind)
  for (const [x, z] of [[-7.4, -12.6], [7.4, -12.6], [-7.4, 12.6], [7.4, 12.6]] as const) {
    const pole = new Mesh(new BoxGeometry(0.16, 9, 0.16), lit(INK.frame))
    pole.position.set(x, 4.5, z)
    pole.castShadow = true
    const lamp = new Mesh(new BoxGeometry(1.7, 0.7, 0.14), lit(INK.frame))
    lamp.position.set(x * 0.97, 9, z * 0.98)
    lamp.lookAt(0, 0, 0)
    const light = new Mesh(new PlaneGeometry(1.5, 0.5), plain('#fff1d2'))
    light.position.copy(lamp.position).lerp(new Vector3(0, 0, 0), 0.006)
    light.lookAt(0, 0, 0)
    ;(z > 0 ? behind : all).add(pole, lamp, light)
  }
  return { all, behind }
}
