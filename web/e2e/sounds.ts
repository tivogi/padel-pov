/**
 * The sounds in files, to listen to them and to measure them: node e2e/sounds.ts <folder> [<point> <player>]
 * Four blows as they are made, and a whole point as a player hears it, mixed by the same code as in the page.
 */
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { type Blow, strike } from '../src/impact.ts'
import { type Heard, hear, wav } from './wav.ts'

const RATE = 48000
const [folder, name = 'men-1', player = '3'] = process.argv.slice(2) as [string, string?, string?]
const BLOWS: Record<string, Blow> = {
  glass: { matter: 'glass', speed: 9, at: [1.3, 0.8, 9.97], seed: 3 },
  racket: { matter: 'racket', speed: 20, at: [0, 1, 6], seed: 2 },
  smash: { matter: 'racket', speed: 34, at: [0, 2.6, 3], smash: true, seed: 4 },
  floor: { matter: 'floor', speed: 7, at: [1, 0.03, 5], seed: 5 },
  mesh: { matter: 'mesh', speed: 8, at: [4.97, 1.2, 3], seed: 6 },
  net: { matter: 'net', speed: 14, at: [1, 0.6, 0], seed: 7 },
}
const n = (v: number) => v.toFixed(v > 99 ? 0 : 1).padStart(8)
const say = (what: string, h: Heard) => console.log(what.padEnd(10), n(h.centre), `${n(h.half[0])}-${h.half[1].toFixed(0)}`.padEnd(14), n(h.gone), n(h.tail), n(h.level), n(h.peak))
console.log('            centre  half of energy  -20 dB   -40 dB    level     peak\n                Hz              Hz      ms       ms       dB       dB')
for (const [what, blow] of Object.entries(BLOWS)) {
  const sound = strike(blow, RATE)
  say(what, hear(sound, RATE))
  // A breath of silence before it: some players eat the first milliseconds of a file.
  const file = new Float32Array(sound.length + RATE * 0.25)
  file.set(sound, RATE * 0.1)
  wav(`${folder}/${what}.wav`, [file], RATE)
}

const server = await createServer({ server: { port: Number(process.env.PORT ?? 5207), strictPort: true }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  const home = `http://localhost:${server.config.server.port}/`
  await page.route('**/empty', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>.</title>' }))
  await page.goto(`${home}empty`)
  const both = await page.evaluate(async ([name, player, rate]) => {
    const from = (file: string) => import(/* @vite-ignore */ `/src/${file}.ts`)
    const [{ Sound }, { load }, { gaze, look }] = await Promise.all([from('sound'), from('point'), from('gaze')])
    const point = await load(name)
    const context = new OfflineAudioContext(2, Math.ceil((point.end + 1.2) * rate), rate)
    const sound = new Sound(context)
    sound.follow(point)
    sound.people(true, 0)
    const eyes = gaze(point, player)
    const step = 1 / 60
    for (let t = step; t < point.end + step; t += step) {
      const { eye: [x, y, z], way } = look(eyes, t, 16 / 9)
      const elements = [0, 0, 0, 0, 0, 0, 0, 0, ...way.map((v: number) => -v)]
      sound.listen({ position: { x, y, z }, matrixWorld: { elements } }, t)
      sound.play(t - step, t, 1, player, t)
    }
    sound.people(false, point.end)
    const made = await context.startRendering()
    return [0, 1].map((k) => {
      const bytes = new Uint8Array(made.getChannelData(k).buffer)
      let out = ''
      for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return btoa(out)
    })
  }, [name, Number(player) - 1, RATE] as const)
  const channels = both.map((b) => new Float32Array(new Uint8Array(Buffer.from(b, 'base64')).buffer))
  wav(`${folder}/rally.wav`, channels, RATE)
  channels.forEach((c, k) => say(k ? 'rally, R' : 'rally, L', hear(c, RATE)))
} finally {
  await browser.close()
  await server.close()
}
