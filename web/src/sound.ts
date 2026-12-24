/** Three short sounds made on the spot, coming from where they happen. Off until someone asks for them. */
import type { PerspectiveCamera } from 'three'
import type { Vec } from './point.ts'

export type Noise = 'hit' | 'floor' | 'glass'
const SHAPES: Record<Noise, { tone: number; drop: number; long: number; hiss: number; loud: number }> = {
  hit: { tone: 210, drop: 0.45, long: 0.085, hiss: 1100, loud: 0.9 },
  floor: { tone: 120, drop: 0.6, long: 0.06, hiss: 420, loud: 0.4 },
  glass: { tone: 520, drop: 0.8, long: 0.13, hiss: 2300, loud: 0.6 },
}

export class Sound {
  on = false
  private context: AudioContext | null = null
  private hiss: AudioBuffer | null = null

  /** Browsers only allow it as the answer to a press. */
  async toggle(): Promise<boolean> {
    this.on = !this.on
    if (this.on) {
      this.context ??= new AudioContext()
      await this.context.resume()
      this.hiss ??= this.noise(this.context)
    }
    return this.on
  }

  listen(camera: PerspectiveCamera): void {
    if (!this.on || !this.context) return
    const { listener, currentTime } = this.context
    const e = camera.matrixWorld.elements
    const p = camera.position
    listener.positionX?.setValueAtTime(p.x, currentTime)
    listener.positionY?.setValueAtTime(p.y, currentTime)
    listener.positionZ?.setValueAtTime(p.z, currentTime)
    listener.forwardX?.setValueAtTime(-e[8]!, currentTime)
    listener.forwardY?.setValueAtTime(-e[9]!, currentTime)
    listener.forwardZ?.setValueAtTime(-e[10]!, currentTime)
  }

  play(kind: Noise, at: Vec, slow: number): void {
    const c = this.context
    if (!this.on || !c || !this.hiss) return
    const s = SHAPES[kind]
    const now = c.currentTime
    const long = s.long / Math.max(0.5, slow)
    const place = new PannerNode(c, {
      panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 3, rolloffFactor: 0.7,
      positionX: at[0], positionY: at[1], positionZ: at[2],
    })
    place.connect(c.destination)
    const fade = (peak: number, time: number) => {
      const gain = c.createGain()
      gain.gain.setValueAtTime(peak * s.loud, now)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + time)
      gain.connect(place)
      return gain
    }
    const tone = c.createOscillator()
    tone.frequency.setValueAtTime(s.tone, now)
    tone.frequency.exponentialRampToValueAtTime(s.tone * s.drop, now + long)
    tone.connect(fade(0.7, long))
    tone.start(now)
    tone.stop(now + long)
    const hiss = c.createBufferSource()
    hiss.buffer = this.hiss
    const band = c.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = s.hiss
    band.Q.value = 1.4
    hiss.connect(band).connect(fade(0.8, long * 0.6))
    hiss.start(now)
    hiss.stop(now + long)
  }

  private noise(c: AudioContext): AudioBuffer {
    const buffer = c.createBuffer(1, c.sampleRate * 0.4, c.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    return buffer
  }
}
