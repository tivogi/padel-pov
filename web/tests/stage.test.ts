import { readdirSync, readFileSync } from 'node:fs'
import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { gaze } from '../src/gaze.ts'
import { check, Point } from '../src/point.ts'
import { frame, path, standAt } from '../src/stage.ts'

const folder = new URL('../public/points/', import.meta.url)
const points = readdirSync(folder)
  .filter((f) => f.endsWith('.json'))
  .map((f) => new Point(check(JSON.parse(readFileSync(new URL(f, folder), 'utf8')))))
const seat = points[0]!.file.camera.at

describe('the stand', () => {
  const look = (shape: number) => {
    const { p, l, fov } = standAt(seat, shape)
    const camera = new PerspectiveCamera(fov, shape, 0.05, 260)
    camera.position.copy(p)
    camera.lookAt(l)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()
    return { camera, spots: frame(p).map((v) => v.clone().project(camera)) }
  }

  it.each([[1440, 680], [1024, 440], [768, 780], [390, 560], [360, 380], [844, 260], [320, 290]])('shows the whole court on %i by %i, and fills it', (w, h) => {
    const { spots } = look(w / h)
    const [x, y] = [spots.map((s) => Math.abs(s.x)), spots.map((s) => s.y)]
    expect(Math.max(...x)).toBeLessThanOrEqual(1)
    expect(Math.max(...y.map(Math.abs))).toBeLessThanOrEqual(1.001)
    // It touches two opposite sides, and on a tall screen, all four.
    expect(Math.max(...y) - Math.min(...y)).toBeGreaterThan(1.97)
    if (w / h < 1.4) expect(Math.max(...x)).toBeGreaterThan(0.95)
  })

  it('is the seat of the real camera on a wide screen', () => {
    expect(look(16 / 9).camera.position.distanceTo(new Vector3(...seat))).toBeLessThan(1e-3)
  })
})

describe('the way to the eyes and back', () => {
  it('goes over the glass, for every player at any moment', () => {
    for (const shape of [2.1, 0.7])
      for (const point of points)
        point.file.players.forEach((_, i) => {
          const { eyes } = gaze(point, i)
          const stand = standAt(seat, shape).p
          for (let k = 0; k < eyes.length; k += 45) {
            const eye = new Vector3(...eyes[k]!)
            for (const [a, b] of [[stand, eye], [eye, stand]] as const) {
              let last = path(a, b, 0)
              expect(last.distanceTo(a)).toBeLessThan(1e-6)
              for (let s = 0.01; s <= 1.0001; s += 0.01) {
                const p = path(a, b, Math.min(1, s))
                if ((last.z - 10) * (p.z - 10) <= 0) expect(p.y).toBeGreaterThan(4)
                last = p
              }
              expect(last.distanceTo(b)).toBeLessThan(1e-6)
            }
          }
        })
  })
})
