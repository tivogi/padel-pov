/** What is heard at each moment of a point, from the place where it happens. Off until someone asks for it. */
import type { PerspectiveCamera } from 'three'
import { applause, type Blow, hall, murmur, strike } from './impact.ts'
import { material, type Point, type Surface, type Vec } from './point.ts'

/** Something to hear: a blow, or the people when the point is won. */
export interface Cue extends Blow {
  time: number
  /** The player who hits. */
  player?: number
}

/** Metres per second a moment before something, counting what goes along the surface as a third. */
function arrives(point: Point, time: number, surface: Surface): number {
  const [a, b] = [point.ball(time - 0.06), point.ball(time - 0.01)]
  if (!a || !b) return 8
  const v = b.map((k, i) => (k - a[i]!) / 0.05)
  const across = surface === 'floor' ? 1 : surface === 'far' || surface === 'near' ? 2 : 0
  return Math.hypot(...v.map((k, i) => (i === across ? k : k * 0.35)))
}

/** Everything that sounds in a point, in order. */
export function score(point: Point): Cue[] {
  const { hits, bounces, ending } = point.file
  const cues: Cue[] = hits.map((h, i) => {
    const speed = point.speed(i) / 3.6
    return { time: h.time, matter: 'racket', speed: Number.isNaN(speed) ? 12 : speed, at: h.at, smash: h.stroke === 'Smash', player: h.player, seed: i }
  })
  bounces.forEach((b, i) => {
    cues.push({ time: b.time, matter: material(b.surface, b.at), speed: arrives(point, b.time, b.surface), at: b.at, seed: 100 + i })
  })
  const net = ending.how === 'net' && point.ball(point.decided)
  if (net) cues.push({ time: point.decided, matter: 'net', speed: 14, at: net, seed: 200 })
  return cues.sort((a, b) => a.time - b.time)
}

const NEAR = 3 // metres: closer than this nothing gets louder
const PEOPLE = { long: 3.4, loud: 0.18, low: 0.03 }

export class Sound {
  on = false
  private context: BaseAudioContext | null
  private out: AudioNode | null = null
  private room: AudioNode | null = null
  private low: GainNode | null = null
  private clap: AudioBuffer | null = null
  private clapping: GainNode | null = null
  private ears: Vec = [0, 6, 20]
  private cues: Cue[] = []
  private ready = new Map<Cue, AudioBuffer>()
  private work = 0
  private decided = Infinity

  /** A context of its own only for the script that writes a point to a file. */
  constructor(context: BaseAudioContext | null = null) {
    this.context = context
    if (!context) return
    this.on = true
    this.build(context)
  }

  /** Browsers only allow it as the answer to a press. */
  async toggle(): Promise<boolean> {
    this.on = !this.on
    if (this.on && !this.context) this.build((this.context = new AudioContext()))
    const live = this.context as AudioContext
    if (this.on) {
      this.hush()
      await live.resume()
      this.prepare()
    } else await live.suspend()
    return this.on
  }

  follow(point: Point): void {
    this.cues = score(point)
    this.decided = point.file.ending.won ? point.decided : Infinity
    this.ready.clear()
    this.hush()
    this.prepare()
  }

  /** A limiter for the ears, the air of the court, and people far away. */
  private build(c: BaseAudioContext): void {
    const limit = new DynamicsCompressorNode(c, { threshold: -9, knee: 6, ratio: 12, attack: 0.001, release: 0.12 })
    limit.connect(c.destination)
    this.out = limit
    const air = new ConvolverNode(c, { disableNormalization: true, buffer: this.keep(c.sampleRate, hall(c.sampleRate, 11), hall(c.sampleRate, 12)) })
    this.room = new GainNode(c, { gain: 0.5 })
    this.room.connect(air).connect(limit)
    this.low = new GainNode(c, { gain: 0 })
    this.low.connect(limit)
    const voices = this.keep(12000, murmur(12000, 5.5, 3))
    this.clap = this.keep(24000, applause(24000, PEOPLE.long, 9))
    for (const side of [-1, 1]) {
      const people = new AudioBufferSourceNode(c, { buffer: voices, loop: true })
      people.connect(new StereoPannerNode(c, { pan: side * 0.85 })).connect(this.low)
      people.start(0, side > 0 ? 2.3 : 0)
    }
  }

  private keep(rate: number, ...ears: Float32Array<ArrayBuffer>[]): AudioBuffer {
    const buffer = new AudioBuffer({ length: ears[0]!.length, sampleRate: rate, numberOfChannels: ears.length })
    ears.forEach((data, i) => buffer.copyToChannel(data, i))
    return buffer
  }

  private made(cue: Cue): AudioBuffer {
    let buffer = this.ready.get(cue)
    if (!buffer) this.ready.set(cue, (buffer = this.keep(this.context!.sampleRate, strike(cue, this.context!.sampleRate))))
    return buffer
  }

  /** One sound at a time between frames, so that nothing has to be worked out when the ball arrives. */
  private prepare(): void {
    clearTimeout(this.work)
    const next = this.on && this.context ? this.cues.find((q) => !this.ready.has(q)) : undefined
    if (!next) return
    this.work = setTimeout(() => {
      this.made(next)
      this.prepare()
    }, 12) as unknown as number
  }

  listen(camera: PerspectiveCamera, when = this.context?.currentTime ?? 0): void {
    const p = camera.position
    this.ears = [p.x, p.y, p.z]
    if (!this.on || !this.context) return
    const { listener } = this.context
    const e = camera.matrixWorld.elements
    listener.positionX?.setValueAtTime(p.x, when)
    listener.positionY?.setValueAtTime(p.y, when)
    listener.positionZ?.setValueAtTime(p.z, when)
    listener.forwardX?.setValueAtTime(-e[8]!, when)
    listener.forwardY?.setValueAtTime(-e[9]!, when)
    listener.forwardZ?.setValueAtTime(-e[10]!, when)
  }

  /** Everything between two moments of the point. `mine` is the player whose ears these are. */
  play(from: number, to: number, slow: number, mine: number, when = this.context?.currentTime ?? 0): void {
    if (!this.on || !this.context) return
    for (const cue of this.cues) if (cue.time > from && cue.time <= to) this.sound(cue, slow, cue.player === mine, when)
    if (this.decided > from && this.decided <= to) this.cheer(when)
  }

  private sound(cue: Cue, slow: number, own: boolean, when: number): void {
    const c = this.context!
    const source = new AudioBufferSourceNode(c, { buffer: this.made(cue), playbackRate: slow < 1 ? 0.68 : 1 })
    const [x, y, z] = cue.at
    const far = Math.hypot(x - this.ears[0], y - this.ears[1], z - this.ears[2])
    // Softer with the distance, but less than in the open: whoever sits in the stand came to hear it.
    const loud = NEAR / (NEAR + 0.2 * Math.max(0, far - NEAR))
    const place = new PannerNode(c, { panningModel: 'HRTF', rolloffFactor: 0, positionX: x, positionY: y, positionZ: z })
    const gain = new GainNode(c, { gain: loud * (own ? 1.45 : 1) })
    if (own) source.connect(new BiquadFilterNode(c, { type: 'lowshelf', frequency: 420, gain: 5 })).connect(gain)
    else source.connect(gain)
    gain.connect(place).connect(this.out!)
    // The walls answer almost the same wherever one is: what is far has more air in it.
    source.connect(new GainNode(c, { gain: Math.sqrt(loud) * 0.6 })).connect(this.room!)
    source.start(when)
  }

  /** People talk low while there is something to wait for. */
  people(there: boolean, when = this.context?.currentTime ?? 0): void {
    this.low?.gain.setTargetAtTime(there ? PEOPLE.low : 0, when, there ? 0.9 : 0.25)
  }

  private cheer(when: number): void {
    const c = this.context!
    this.hush()
    this.clapping = new GainNode(c, { gain: PEOPLE.loud })
    this.clapping.connect(this.out!)
    for (const side of [-1, 1]) {
      const hands = new AudioBufferSourceNode(c, { buffer: this.clap!, playbackRate: side > 0 ? 1 : 0.94 })
      hands.connect(new StereoPannerNode(c, { pan: side * 0.7 })).connect(this.clapping)
      hands.start(when + 0.18 + (side > 0 ? 0.09 : 0))
    }
  }

  /** Somebody goes to another moment: the applause was for the one before. */
  hush(): void {
    this.clapping?.gain.setTargetAtTime(0, this.context!.currentTime, 0.08)
    this.clapping = null
  }
}
