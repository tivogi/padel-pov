import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { type Aim, type Cloth, Figure, type Look, shapesOf } from '../src/figure.ts'
import { check, Point } from '../src/point.ts'

const file = (name: string) => readFileSync(new URL(`../public/${name}`, import.meta.url))
const model = JSON.parse(file('figure.json').toString())
const bytes = file('figure.bin')
const raw = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
const cloth: Cloth = { model, shapes: shapesOf(model, raw) }
const look: Look = { skin: '#a5694c', shirt: '#fff', shorts: '#d96f5b', shoes: '#fff', hair: '#222', head: 'cap', racket: '#fff' }
const aim: Aim = { near: 0, ball: null, leaves: new Vector3(0, 0, 1) }
const point = new Point(check(JSON.parse(file('points/men-1.json').toString())))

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
