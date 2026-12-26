import { readdirSync, readFileSync } from 'node:fs'
import { type Mesh, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Ball } from '../src/ball.ts'
import { type Aim, type Cloth, Figure, type Look, shapesOf } from '../src/figure.ts'
import { check, Point } from '../src/point.ts'

const file = (name: string) => readFileSync(new URL(`../public/${name}`, import.meta.url))
const model = JSON.parse(file('figure.json').toString())
const bytes = file('figure.bin')
const raw = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
const cloth: Cloth = { model, shapes: shapesOf(model, raw) }
const look: Look = { skin: '#a5694c', shirt: '#fff', shorts: '#d96f5b', shoes: '#fff', hair: '#222', head: 'cap', racket: '#fff' }
const aim: Aim = { near: 0, ball: null, leaves: new Vector3(0, 0, 1) }
const points = readdirSync(new URL('../public/points/', import.meta.url)).map((f) => new Point(check(JSON.parse(file(`points/${f}`).toString()))))
const point = points[0]!

describe('the body', () => {
  it('has weights that add up to exactly one, or the points would drift', () => {
    for (const shape of Object.values(cloth.shapes)) {
      const w = shape.attributes.skinWeight!.array
      for (let i = 0; i < w.length; i += 4) expect(w[i]! + w[i + 1]! + w[i + 2]! + w[i + 3]!).toBe(255)
    }
  })

  it('follows the joints at every hit: hands where the wrists are, no point far from the body', () => {
    const joints = new Float64Array(36)
    const spot = new Vector3()
    for (const hit of point.file.hits) {
      const player = point.file.players[hit.player]!
      const figure = new Figure(cloth, look, player)
      point.joints(hit.player, hit.time, joints)
      const eye = new Vector3(...point.eyes(hit.player, hit.time))
      figure.pose(joints, 1, 1, new Vector3(0, 8, 27), eye, new Vector3(...hit.at), aim)
      const all = figure.j
      figure.group.traverse((o) => {
        if (!('isSkinnedMesh' in o)) return
        const mesh = o as unknown as { geometry: Cloth['shapes'][string]; applyBoneTransform(i: number, v: Vector3): Vector3 }
        const places = mesh.geometry.attributes.position!
        for (let i = 0; i < places.count; i += 37) {
          mesh.applyBoneTransform(i, spot.fromBufferAttribute(places, i))
          const near = Math.min(...all.map((j) => j.distanceTo(spot)), eye.distanceTo(spot))
          expect(near).toBeLessThan(0.36)
        }
      })
    }
  })

  it('meets the ball with the racket at every hit, or comes as close as the arm allows', () => {
    const joints = new Float64Array(36)
    const gaps: number[] = []
    for (const p of points)
      for (const hit of p.file.hits) {
        const figure = new Figure(cloth, look, p.file.players[hit.player]!)
        p.joints(hit.player, hit.time, joints)
        const ball = new Vector3(...hit.at)
        figure.pose(joints, 1, 1, new Vector3(), new Vector3(...p.eyes(hit.player, hit.time)), ball, { near: 1, ball, leaves: new Vector3(0, 0, 1) })
        gaps.push(figure.sweet().distanceTo(ball))
      }
    gaps.sort((a, b) => a - b)
    expect(gaps[Math.floor(gaps.length / 2)]).toBeLessThan(0.12)
    expect(gaps[Math.floor(gaps.length * 0.9)]).toBeLessThan(0.3)
  })

  it('stands on the turf: no shoe goes under it', () => {
    const joints = new Float64Array(36)
    const spot = new Vector3()
    for (const p of points)
      p.file.players.forEach((player, i) => {
        const figure = new Figure(cloth, look, player)
        for (let t = 0; t < p.end; t += 0.7) {
          p.joints(i, t, joints)
          figure.pose(joints, 1, 1, new Vector3(), new Vector3(...p.eyes(i, t)), new Vector3(), aim)
          figure.group.traverse((o) => {
            const mesh = o as unknown as { geometry: Cloth['shapes'][string]; applyBoneTransform(i: number, v: Vector3): Vector3 }
            if (!('isSkinnedMesh' in o) || mesh.geometry !== cloth.shapes.shoes) return
            const places = mesh.geometry.attributes.position!
            for (let k = 0; k < places.count; k += 41) {
              mesh.applyBoneTransform(k, spot.fromBufferAttribute(places, k))
              expect(spot.y).toBeGreaterThan(-0.03)
            }
          })
        }
      })
  })

  it('is flat before it has depth: every dot on one sheet, in the same place of the picture', () => {
    const joints = new Float64Array(36)
    const seat = new Vector3(...point.file.camera.at)
    const figure = new Figure(cloth, look, point.file.players[0]!)
    point.joints(0, 2, joints)
    figure.pose(joints, 0, 0, seat, new Vector3(...point.eyes(0, 2)), new Vector3(), aim)
    const sheet = figure.j[0]!.z
    figure.j.forEach((flat, i) => {
      expect(flat.z).toBeCloseTo(sheet, 6)
      const real = new Vector3(joints[i * 3], joints[i * 3 + 1], joints[i * 3 + 2])
      expect(flat.clone().sub(seat).angleTo(real.sub(seat))).toBeLessThan(1e-6)
    })
  })
})

describe('the ball', () => {
  const camera = new PerspectiveCamera(22, 2, 0.05, 260)
  camera.position.set(0, 8, 27)

  it('falls on the side of who hit it when the net stops it, and does not go through', () => {
    const caught = points.filter((p) => p.file.ending.how === 'net')
    expect(caught.length).toBeGreaterThan(0)
    for (const p of caught) {
      const ball = new Ball()
      ball.follow(p)
      const { position } = ball.group.children[0] as Mesh
      const side = Math.sign(p.file.hits.at(-1)!.at[2])
      ball.draw(p, p.decided, camera, 700, 1)
      expect(Math.abs(position.z)).toBeLessThan(0.25)
      expect(position.y).toBeLessThan(1)
      ball.draw(p, p.end, camera, 700, 1)
      expect(ball.group.visible).toBe(true)
      expect(position.z * side).toBeGreaterThan(-0.05)
      expect(position.y).toBeLessThan(0.3)
    }
  })

  it('goes on after the point, and the scene settles', () => {
    for (const p of points) {
      expect(p.end - p.decided, p.file.source.name).toBeGreaterThan(1.9)
      expect(p.serve).toBeGreaterThan(0.3)
      const ball = new Ball()
      ball.follow(p)
      ball.draw(p, p.decided + 1.5, camera, 700, 1)
      expect(ball.group.visible).toBe(true)
    }
  })
})
