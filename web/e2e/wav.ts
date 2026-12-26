/** Numbers for ears that cannot listen: where the energy of a sound is, how fast it goes and how loud it is. */
import { writeFileSync } from 'node:fs'

export interface Heard {
  peak: number // full scale, decibels
  level: number // mean of the loudest 30 milliseconds, decibels
  centre: number // hertz: the middle of the energy
  half: [number, number] // hertz: a quarter of the energy is under the first and a quarter over the second
  gone: number // milliseconds until 20 decibels less than the loudest 5
  tail: number // milliseconds until 40 less
}

/** In place, for lengths that are a power of two. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [re[i], re[j], im[i], im[j]] = [re[j]!, re[i]!, im[j]!, im[i]!]
  }
  for (let size = 2; size <= n; size <<= 1)
    for (let from = 0; from < n; from += size)
      for (let k = 0; k < size / 2; k++) {
        const [c, s] = [Math.cos((2 * Math.PI * k) / size), -Math.sin((2 * Math.PI * k) / size)]
        const [a, b] = [from + k, from + k + size / 2]
        const [x, y] = [re[b]! * c - im[b]! * s, re[b]! * s + im[b]! * c]
        ;[re[b], im[b], re[a], im[a]] = [re[a]! - x, im[a]! - y, re[a]! + x, im[a]! + y]
      }
}

export function hear(sound: Float32Array, rate: number): Heard {
  const dB = (power: number) => 10 * Math.log10(power + 1e-12)
  const size = 2 ** Math.ceil(Math.log2(sound.length * 2))
  const re = new Float64Array(size)
  re.set(sound)
  const im = new Float64Array(size)
  fft(re, im)
  let [all, sum] = [0, 0]
  const power = Array.from({ length: size / 2 }, (_, i) => re[i]! ** 2 + im[i]! ** 2)
  power.forEach((p, i) => ((all += p), (sum += p * i)))
  const until = (part: number) => {
    let s = 0
    return (power.findIndex((p) => (s += p) >= all * part) * rate) / size
  }
  const mean = (from: number, long: number) => {
    let s = 0
    for (let i = from; i < from + long && i < sound.length; i++) s += sound[i]! ** 2
    return s / long
  }
  const step = Math.round(rate * 0.005)
  const steps = Array.from({ length: Math.floor(sound.length / step) }, (_, i) => dB(mean(i * step, step)))
  const top = Math.max(...steps)
  const last = (less: number) => (steps.findLastIndex((v) => v > top - less) - steps.indexOf(top) + 1) * 5
  const wide = Math.round(rate * 0.03)
  let level = 0
  for (let i = 0; i < sound.length; i += step) level = Math.max(level, mean(i, wide))
  return {
    peak: 2 * dB(sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0)),
    level: dB(level), centre: (sum / all / size) * rate, half: [until(0.25), until(0.75)], gone: last(20), tail: last(40),
  }
}

/** 16 bits, one channel or two. */
export function wav(path: string, channels: Float32Array[], rate: number): void {
  const n = channels[0]!.length
  const wide = channels.length * 2
  const b = Buffer.alloc(44 + n * wide)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * wide, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(channels.length, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * wide, 28)
  b.writeUInt16LE(wide, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * wide, 40)
  for (let i = 0; i < n; i++)
    channels.forEach((c, k) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, c[i]!)) * 32767), 44 + i * wide + k * 2))
  writeFileSync(path, b)
}
