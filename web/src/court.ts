/** The court with its official sizes: 20 by 10 metres, service lines at 6.95, glass of 3 and mesh up to 4. */
import {
  BoxGeometry, CanvasTexture, CatmullRomCurve3, ExtrudeGeometry, Group, InstancedMesh, type Material, Matrix4, Mesh, type PerspectiveCamera,
  PlaneGeometry, RepeatWrapping, Shape, SRGBColorSpace, TubeGeometry, Vector3,
} from 'three'
import { INK, lit, mix, plain, see } from './colour.ts'

const SERVICE = 6.95
const WIDE = 0.05 // the lines
/** The board of the title, outside the glass, where matches have theirs. */
export const BOARD = { wide: 10.5, high: 1.12 }
/** As close to the court as it can be without hiding any of it from who looks from there. */
export const boardAt = ({ y, z }: { y: number; z: number }): number => {
  const k = BOARD.high / (y - BOARD.high)
  return (10.4 + k * z) / (1 + k)
}

export interface Court {
  whole: Group
  /** The back wall next to the camera: it would be in the way of the stand, so it rises on the way in. */
  near: Group
  /** Where the title is. It turns to face the stand. */
  board: Mesh
  title(text: string): void
  /** What the board says when the point is won, and how much of it covers the title: 0 to 1. */
  point(text: string): void
  won(share: number): void
  /** Before each picture: the service lines, seen from a player's height, are thinner than a pixel. */
  draw(camera: PerspectiveCamera, tall: number): void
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
  flat(400, 400, lit(INK.ground), -0.05)
  flat(14.4, 27, lit(mix(INK.ground, INK.far, 0.6)), -0.035)
  put(whole, new Mesh(new BoxGeometry(10.5, 0.06, 20.5), lit(INK.frame)), 0, -0.032, 0, 'r')
  flat(10, 20, lit(INK.turf), 0.002)
  const paint = lit(INK.line)
  const across = [SERVICE, -SERVICE].map((z) => flat(10, WIDE, lit(INK.line, { transparent: true }), 0.008, 0, z))
  flat(WIDE, (SERVICE + 0.2) * 2, paint, 0.008) // it goes 20 centimetres beyond, as the rules ask

  // Two sheets: the title, and over it, from left to right, who won the point.
  const [title, point] = [INK.frame, INK.ball].map((ground, i) => sign(ground, i ? INK.frame : INK.line, sharp)) as [Sign, Sign]
  const shape = new PlaneGeometry(BOARD.wide, BOARD.high).translate(0, BOARD.high / 2, 0)
  const board = put(whole, new Mesh(shape, plain('#ffffff', { map: title.letters, fog: false })), 0, 0, 13)
  const over = new Mesh(shape, plain('#ffffff', { map: point.letters, fog: false }))
  over.position.z = 0.02
  over.visible = false
  board.add(over)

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
    for (const material of wired ? [wire(w, h, 0.1, 0.5)] : [pane, glare]) {
      const sheet = put(parent, new Mesh(new PlaneGeometry(w, h), material), x, y, z)
      if (along === 'z') sheet.rotation.y = Math.PI / 2
      sheet.renderOrder = 2
    }
    if (wired) return
    // The border of a pane is brighter than the pane: that is what makes glass look like glass.
    const rim = new Mesh(new BoxGeometry(along === 'x' ? w : 0.026, 0.026, along === 'x' ? 0.026 : w), edge)
    put(parent, rim, x, y + h / 2, z)
  }
  const post = (parent: Group, x: number, z: number, h: number) =>
    put(parent, new Mesh(new BoxGeometry(0.09, h, 0.09), steel), x, h / 2, z)
  const bar = (parent: Group, x: number, y: number, z: number, w: number, d: number) =>
    put(parent, new Mesh(new BoxGeometry(w, 0.06, d), steel), x, y, z)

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
      put(whole, new Mesh(new BoxGeometry(0.022, 3, 0.022), edge), x, 1.5, s * 9.93)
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
  for (const x of [-5, 5]) put(whole, new Mesh(new BoxGeometry(0.1, 1.05, 0.1), steel), x, 0.525, 0, 'c')

  return {
    whole,
    near,
    board,
    title: title.write,
    point: point.write,
    won(share) {
      over.visible = share > 0
      // The sheet grows and its letters stay where they are.
      over.scale.x = Math.max(0.001, share)
      over.position.x = (-BOARD.wide / 2) * (1 - share)
      point.letters.repeat.x = share
    },
    draw(camera, tall) {
      for (const line of across) {
        // A line cut in pieces by the screen is worse than a pale one: it is as wide as a pixel, and paler.
        const [far, high] = [Math.abs(camera.position.z - line.position.z), camera.position.y]
        const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.hypot(far, high)) / tall
        const thin = Math.max(1, (1.25 * pixel * Math.hypot(far, high)) / high / WIDE)
        line.scale.y = thin
        ;(line.material as Material).opacity = thin ** -0.45
      }
    },
  }
}

interface Sign {
  letters: CanvasTexture
  write(text: string): void
}
/** A sheet of the board, with its words as large as they fit. */
function sign(ground: string, ink: string, sharp: number): Sign {
  const paper = document.createElement('canvas')
  paper.width = 2048
  paper.height = Math.round((2048 * BOARD.high) / BOARD.wide)
  const letters = new CanvasTexture(paper)
  letters.colorSpace = SRGBColorSpace
  letters.anisotropy = sharp
  return {
    letters,
    write(text) {
      const pen = paper.getContext('2d')!
      pen.fillStyle = ground
      pen.fillRect(0, 0, paper.width, paper.height)
      pen.fillStyle = ink
      pen.textAlign = 'center'
      pen.fontStretch = 'condensed'
      let size = 250
      let box: TextMetrics
      do {
        size -= 2
        pen.font = `800 ${size}px "Saira Variable", Saira, sans-serif`
        box = pen.measureText(text)
        // The same air over the capitals as under the tails.
      } while (box.width > paper.width * 0.9 || box.actualBoundingBoxAscent + box.actualBoundingBoxDescent > paper.height * 0.8)
      const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = box
      pen.fillText(text, paper.width / 2, (paper.height + up - down) / 2)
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

function silhouette(): Shape {
  const s = new Shape()
  s.moveTo(-0.25, 0)
  s.lineTo(-0.26, 0.34)
  s.bezierCurveTo(-0.26, 0.5, -0.13, 0.51, -0.065, 0.55)
  s.lineTo(-0.06, 0.6)
  s.absarc(0, 0.7, 0.117, Math.PI * 1.32, Math.PI * 1.68, true)
  s.lineTo(0.065, 0.55)
  s.bezierCurveTo(0.13, 0.51, 0.26, 0.5, 0.26, 0.34)
  s.lineTo(0.25, 0)
  return s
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
  const tones = [0.1, 0.17, 0.24].map((k) => mix(INK.far, INK.frame, k))
  const seats: { x: number; y: number; z: number; tone: string; turn: number; group: Group }[] = []
  for (const [side, length] of [['far', 26], ['near', 26], ['left', 24], ['right', 24]] as const) {
    const group = side === 'near' ? behind : all
    const turn = { far: 0, near: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[side]
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const start = side === 'far' || side === 'near' ? 14.5 : 9.5
    const place = (along: number, away: number) => [along * c - away * s, -along * s - away * c] as const
    for (let r = 0; r < rows; r++) {
      const high = 0.7 + (r + 1) * step.high
      const box = new Mesh(new BoxGeometry(length, high, step.deep), plain(mix(INK.far, INK.dusk, r % 2 ? 0.16 : 0.3)))
      const [x, z] = place(0, start + r * step.deep)
      box.position.set(x, high / 2 - 0.03, z)
      box.rotation.y = turn
      group.add(box)
      for (let i = -length / 2 + 0.5; i < length / 2; i += 0.62) {
        if (chance() < 0.16) continue
        const [px, pz] = place(i + chance() * 0.16, start + r * step.deep)
        seats.push({ x: px, y: high, z: pz, tone: tones[Math.floor(chance() * tones.length)]!, turn, group })
      }
    }
  }
  // Shoulders and a head cut out of one sheet: a crowd in the last light is only its outline.
  const bust = new ExtrudeGeometry(silhouette(), { depth: 0.14, bevelEnabled: false, curveSegments: 7 }).translate(0, 0, -0.07)
  const people = (group: Group) => {
    const here = seats.filter((s) => s.group === group)
    const mesh = new InstancedMesh(bust, plain('#ffffff'), here.length)
    const m = new Matrix4()
    here.forEach((s, i) => {
      const size = 0.92 + 0.16 * chance()
      m.makeRotationY(s.turn + (chance() - 0.5) * 0.5).scale(new Vector3(size, size, size)).setPosition(s.x, s.y - 0.06 * chance(), s.z)
      mesh.setMatrixAt(i, m)
      mesh.setColorAt(i, plain(s.tone).color)
    })
    group.add(mesh)
  }
  people(all)
  people(behind)
  for (const [x, z] of [[-7.4, -12.6], [7.4, -12.6], [-7.4, 12.6], [7.4, 12.6]] as const) {
    const pole = new Mesh(new BoxGeometry(0.16, 9, 0.16), lit(INK.frame))
    pole.position.set(x, 4.5, z)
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
