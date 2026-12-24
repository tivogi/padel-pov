import '@fontsource-variable/saira/wdth.css'
import './styles.css'
import evidence from '../../docs/evaluation.json'
import { COPY, type Language } from './copy.ts'
import { type Cloth, loadCloth } from './figure.ts'
import { load, type Point } from './point.ts'
import { fitting, row, zigzag } from './rally.ts'
import { Sound } from './sound.ts'
import { Stage } from './stage.ts'

const POINTS = ['women-1', 'men-1', 'women-2', 'men-2']
const SLOW = 0.3
const HIT_STOP = 0.07 // seconds that everything holds when your own racket meets the ball
const PLAY = 'M7 4.5v15l12-7.5z'
const PAUSE = 'M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z'
const AGAIN = 'M12 5a7 7 0 1 0 7 7h-2.6a4.4 4.4 0 1 1-4.4-4.4V11l5.5-4.5L12 2z'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const asked = new URLSearchParams(location.search)
const less = matchMedia('(prefers-reduced-motion: reduce)')
const still = asked.has('still') // for tests and pictures: nothing moves alone
const page = document.body
const sound = new Sound()

let language: Language = asked.get('l') === 'en' || (!asked.has('l') && !navigator.language.startsWith('es')) ? 'en' : 'es'
let stage: Stage
let cloth: Cloth
let point: Point
let name = POINTS.includes(asked.get('point') ?? '') ? asked.get('point')! : POINTS[0]!
let time = 0
let running = false
let slow = false
let held = 0
let stale = true
let marked = -1
const copy = () => COPY[language]
const women = () => name.startsWith('women')
const catalogue: Record<string, number> = {}

/* ---------- words ---------- */

function speak(): void {
  const t = copy()
  document.documentElement.lang = language
  document.title = `Padel POV: ${t.title}`
  for (const e of document.querySelectorAll<HTMLElement>('[data-t]')) e.textContent = t[e.dataset.t as 'title']
  for (const b of document.querySelectorAll<HTMLElement>('[data-l]')) b.ariaPressed = String(b.dataset.l === language)
  $('time').ariaLabel = t.time
  $('tags').ariaLabel = t.choose
  $('eyes').ariaLabel = t.eyes
  $('back').textContent = t.back
  $<HTMLSelectElement>('points').replaceChildren(
    ...POINTS.map((p) => new Option(t.point(p.startsWith('women'), catalogue[p] ?? 0, innerWidth < 380), p, false, p === name)),
  )
  const men = evidence.men
  $('panel').innerHTML = `<form method="dialog"><button class="close">${t.close}</button></form>${t.panel({
    f1: men.hits.f1,
    low: men.hits.interval[0]!,
    high: men.hits.interval[1]!,
    hits: men.hits.marked,
    simple: men.simple_rule_and_rules.f1,
    named: men.found_and_named,
    ball_cm: evidence.ball.simulated.error_m.chain.median * 100,
    blind_cm: evidence.ball.simulated.error_m.chain_blind.median * 100,
  })}`
  if (!point) return
  stage?.title(t.title)
  tags.forEach((tag, i) => {
    tag.querySelector('b')!.innerHTML = `<span>${t.player(women())}</span> ${i + 1}`
    tag.querySelector('.unseen')!.textContent = `: ${t.enter}`
  })
  eyes.forEach((b, i) => (b.ariaLabel = t.see(i + 1, women())))
  names()
  sign()
  told = ''
  stale = true
}

function setLanguage(next: Language): void {
  language = next
  const url = new URL(location.href)
  url.searchParams.set('l', next)
  history.replaceState(null, '', url)
  speak()
}

/* ---------- the line of time ---------- */

const slider = $<HTMLInputElement>('time')
let hitMarks: HTMLElement[] = []

function drawLine(): void {
  const svg = $('zigzag')
  svg.setAttribute('viewBox', '0 0 100 100')
  svg.innerHTML = `<path class="net" d="M0 50H100" vector-effect="non-scaling-stroke"/><polyline class="way" points="${zigzag(point)}" vector-effect="non-scaling-stroke"/>`
  slider.max = point.end.toFixed(2)
  hitMarks = point.file.hits.map((h) => {
    const mark = document.createElement('span')
    mark.style.left = `${(100 * h.time) / point.end}%`
    mark.style.top = `${row(h.at[2])}%`
    mark.className = h.at[2] < 0 ? 'far' : 'near'
    mark.innerHTML = '<i></i><em></em>'
    return mark
  })
  $('hits').replaceChildren(...hitMarks)
  names()
}

/** Names of the strokes, only the ones that fit. */
function names(): void {
  const { hits } = point.file
  hitMarks.forEach((m, i) => (m.querySelector('em')!.textContent = copy().stroke[hits[i]!.stroke]))
  const wide = $('hits').clientWidth
  const places = hitMarks.map((m, i) => ({
    at: (hits[i]!.time / point.end) * wide,
    width: m.querySelector('em')!.offsetWidth,
    above: hits[i]!.at[2] < 0,
  }))
  fitting(places, wide).forEach((start, i) => {
    hitMarks[i]!.classList.toggle('named', start !== null)
    if (start !== null) hitMarks[i]!.querySelector('em')!.style.left = `${start - places[i]!.at}px`
  })
}

/* ---------- playing ---------- */

function sign(): void {
  const over = time >= point.end - 1e-3
  document.getElementById('sign')!.setAttribute('d', running ? PAUSE : over ? AGAIN : PLAY)
  $('play').ariaLabel = running ? copy().pause : over ? copy().again : copy().play
}
function run(on: boolean): void {
  if (on && time >= point.end - 1e-3) time = 0
  running = on
  stale = true
  sign()
}
function seek(to: number): void {
  time = Math.min(point.end, Math.max(0, to))
  held = 0
  stale = true
  sign()
}
/** To the hit before or after this moment. */
function hop(way: 1 | -1): void {
  const all = point.file.hits.map((h) => h.time)
  const next = way > 0 ? all.find((t) => t > time + 0.02) : all.findLast((t) => t < time - 0.02)
  run(false)
  seek(next ?? (way > 0 ? point.end : 0))
}

/* ---------- whose eyes ---------- */

const tags = [0, 1, 2, 3].map((i) => {
  const tag = document.createElement('button')
  tag.type = 'button'
  tag.className = 'tag'
  // The distance changes all the time: it is for the eyes, not for a voice.
  tag.innerHTML = '<span class="flag"><b></b> <small aria-hidden="true"></small></span><span class="unseen"></span>'
  tag.addEventListener('click', () => look(i))
  for (const [kind, on] of [['pointerenter', true], ['focus', true], ['pointerleave', false], ['blur', false]] as const)
    tag.addEventListener(kind, () => {
      stage?.figures[i]?.point(on)
      stale = true
    })
  return tag
})
const eyes = [0, 1, 2, 3].map((i) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = String(i + 1)
  b.addEventListener('click', () => look(i))
  return b
})
$('tags').append(...tags)
$('eyes').append(...eyes)

function look(player: number, now = still || less.matches): void {
  const before = stage.view
  if (player === before) return
  for (const f of stage.figures) f.point(false)
  stage.go(player, now)
  page.classList.toggle('flying', stage.flying)
  page.dataset.view = player < 0 ? 'stand' : 'eyes'
  eyes.forEach((b, i) => (b.ariaPressed = String(i === player)))
  if (now && !still) {
    // Instead of flying: a blink.
    const cut = $('cut')
    cut.classList.remove('blink')
    void cut.offsetWidth
    cut.classList.add('blink')
  }
  if (time >= point.end - 1e-3 && player >= 0) seek(0)
  // The keyboard goes where the person went: to the way back, and then to the same player.
  if (player >= 0 && before < 0) $('back').focus({ preventScroll: true })
  if (player < 0) waiting = before
  names()
  told = ''
  stale = true
}

/* ---------- facts, said without hurry ---------- */

let told = ''
let heard = 0
function facts(now: number): void {
  if (running && now - heard < 220 && told) return
  heard = now
  const t = copy()
  const hit = point.lastHit(time)
  const h = point.file.hits[hit]
  const words = [h ? t.hit(h.stroke, h.player + 1, women(), point.speed(hit)) : '']
  if (time >= point.end - 1e-3) words.push(t.over)
  else if (stage.view >= 0 && !point.sees(stage.view, time)) words.push(t.lost(women()))
  else if (!point.seesBall(time)) words.push(t.hidden)
  const all = words.filter(Boolean)
  const who = stage.view < 0 ? t.stand : t.through(stage.view + 1, women())
  const line = `${who}|${all.join('|')}`
  if (line === told) return
  told = line
  $('who').textContent = who
  $('fact').replaceChildren(...all.map((w) => Object.assign(document.createElement('span'), { textContent: w })))
}

function placeTags(now: number): void {
  if (stage.view >= 0 || stage.flying) return
  const flags = point.file.players.map((p, i) => {
    const b = stage.box(i)
    const pad = 6
    const width = Math.max(44, b.right - b.left + pad * 2)
    const x = Math.max(0, Math.min(stage.width - width, (b.left + b.right) / 2 - width / 2))
    const height = Math.max(44, b.bottom - b.top + pad * 2)
    tags[i]!.style.cssText = `transform:translate(${x.toFixed(1)}px,${(b.top - pad).toFixed(1)}px);width:${width.toFixed(1)}px;height:${height.toFixed(1)}px`
    if (now - moved > 260) {
      const z = p.feet[Math.min(point.file.frames - 1, Math.round(time * point.file.fps))]?.[1]
      if (z !== undefined) tags[i]!.querySelector('small')!.textContent = copy().net(Math.abs(z))
    }
    return { x: x + width / 2, y: b.top - pad, near: p.side === 'near' }
  })
  if (now - moved > 260) moved = now
  // Two flags of the same pair never share a place: the one behind goes up a floor.
  for (const side of [false, true]) {
    const [a, b] = flags.flatMap((f, i) => (f.near === side ? [{ ...f, i }] : []))
    if (!a || !b) continue
    const wide = Math.max(...[a, b].map((f) => tags[f.i]!.firstElementChild!.clientWidth)) + 8
    const crowded = Math.abs(a.x - b.x) < wide && Math.abs(a.y - b.y) < 46
    const lower = a.y > b.y ? a : b
    for (const f of [a, b]) tags[f.i]!.classList.toggle('under', (crowded && f === lower) || covered(f))
  }
}
/** The words on top of the court also need their place. */
const covered = (flag: { x: number; y: number }): boolean => flag.y - 40 < corner.bottom && flag.x + 24 > corner.left
let corner = new DOMRect()
let moved = -1e9
let waiting = -1 // the player that gets the keyboard back when the camera arrives

/* ---------- every frame ---------- */

let last = 0
let slowFrames = 0
let sharp = Math.min(2, devicePixelRatio)
function frame(now: number): void {
  requestAnimationFrame(frame)
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  const flying = stage.flying
  if (running && !flying) {
    if (held > 0) held -= dt
    else {
      const before = time
      time = Math.min(point.end, time + dt * (slow ? SLOW : 1))
      events(before, time)
      if (time >= point.end - 1e-3) run(false)
    }
  }
  if (!running && !flying && !stale) return
  stale = false
  if (running && !still) adapt(dt)
  stage.draw(time, dt)
  sound.listen(stage.camera)
  if (flying && !stage.flying) stale = true
  page.classList.toggle('flying', stage.flying)
  if (waiting >= 0 && !stage.flying) {
    tags[waiting]!.focus({ preventScroll: true })
    waiting = -1
  }
  slider.value = String(time)
  slider.style.setProperty('--at', String(time / point.end))
  const hit = point.lastHit(time)
  if (hit !== marked) {
    marked = hit
    hitMarks.forEach((m, i) => m.classList.toggle('now', i === hit))
    slider.ariaValueText = `${copy().seconds(time)}. ${$('fact').textContent}`
  }
  facts(now)
  placeTags(now)
}

/** Sounds and the hold of your own hit. */
function events(from: number, to: number): void {
  for (const h of point.file.hits)
    if (h.time > from && h.time <= to) {
      sound.play('hit', h.at, slow ? SLOW : 1)
      if (h.player === stage.view && !less.matches) held = HIT_STOP
    }
  for (const b of point.file.bounces)
    if (b.time > from && b.time <= to) sound.play(b.surface === 'floor' ? 'floor' : 'glass', b.at, slow ? SLOW : 1)
}

/** A modest graphics card gets fewer pixels instead of fewer frames. */
function adapt(dt: number): void {
  slowFrames = dt > 0.024 ? slowFrames + 1 : Math.max(0, slowFrames - 0.5)
  if (slowFrames < 24 || sharp <= 0.8) return
  sharp = Math.max(0.8, sharp * 0.8)
  slowFrames = 0
  resize()
}

function resize(): void {
  // The court takes what the desk leaves. On a tall screen it needs less, and the desk takes the rest.
  page.style.setProperty('--court', 'auto')
  const court = Math.max(160, Math.min(innerHeight - $('desk').offsetHeight, Math.max(innerWidth, innerHeight * 0.46)))
  page.style.setProperty('--court', `${court}px`)
  stage.size(innerWidth, court, sharp)
  corner = document.querySelector('.corner')!.getBoundingClientRect()
  if (point) names()
  stale = true
}

/* ---------- start ---------- */

async function open(next: string): Promise<void> {
  name = next
  const fresh = await load(next)
  point = fresh
  stage.play(point, less.matches)
  time = 0
  marked = -1
  drawLine()
  speak()
  page.dataset.cast = women() ? 'women' : 'men'
}

function trouble(kind: 'broken' | 'no3d'): void {
  page.dataset.state = kind
  const notice = $('notice')
  notice.textContent = copy()[kind]
  if (kind === 'broken') {
    const retry = Object.assign(document.createElement('button'), { type: 'button', textContent: copy().retry })
    retry.addEventListener('click', () => location.reload())
    notice.append(' ', retry)
  }
}

async function start(): Promise<void> {
  speak()
  $('notice').textContent = copy().loading
  if (!document.createElement('canvas').getContext('webgl2')) return trouble('no3d')
  try {
    const counts = Promise.all(POINTS.map(async (p) => (catalogue[p] = (await load(p)).file.hits.length)))
    ;[cloth] = await Promise.all([loadCloth(), counts, document.fonts.load('800 100px "Saira Variable"')])
    stage = new Stage($('court') as unknown as HTMLCanvasElement, cloth, still)
    await open(name)
  } catch (error) {
    console.warn(error)
    return trouble('broken')
  }
  page.dataset.state = 'ready'
  $('notice').textContent = ''
  resize()
  time = Math.min(point.end, Number(asked.get('t') ?? 0) || 0)
  const player = Number(asked.get('eyes')) - 1
  if (player >= 0 && player < 4) look(player, true)
  addEventListener('resize', resize)
  requestAnimationFrame((now) => {
    last = now
    if (!still && !less.matches) run(true)
    sign()
    frame(now)
  })
}

for (const b of document.querySelectorAll<HTMLElement>('[data-l]')) b.addEventListener('click', () => setLanguage(b.dataset.l as Language))
$('play').addEventListener('click', () => run(!running))
$('back').addEventListener('click', () => look(-1))
$('slow').addEventListener('click', () => {
  slow = !slow
  $('slow').ariaPressed = String(slow)
})
$('sound').addEventListener('click', async () => {
  $('sound').ariaPressed = String(await sound.toggle())
})
$('how').addEventListener('click', () => {
  run(false)
  ;($('panel') as unknown as HTMLDialogElement).showModal()
})
$('panel').addEventListener('click', (e) => {
  if (e.target === $('panel')) ($('panel') as unknown as HTMLDialogElement).close()
})
slider.addEventListener('input', () => {
  if (running) run(false)
  seek(Number(slider.value))
})
$('points').addEventListener('change', async (e) => {
  const view = stage.view
  stage.go(-1, true)
  await open((e.target as HTMLSelectElement).value)
  if (view >= 0) stage.go(view, true)
  if (!less.matches && !still) run(true)
  else seek(0)
})
addEventListener('keydown', (e) => {
  if (page.dataset.state !== 'ready' || e.ctrlKey || e.metaKey || e.altKey) return
  if (($('panel') as unknown as HTMLDialogElement).open) return
  const on = e.target as HTMLElement
  if (on.tagName === 'SELECT') return
  const act: Record<string, () => void> = {
    ArrowLeft: () => hop(-1),
    ArrowRight: () => hop(1),
    ',': () => (run(false), seek(time - 0.04)),
    '.': () => (run(false), seek(time + 0.04)),
    '0': () => look(-1),
    Escape: () => look(-1),
  }
  if (e.key === ' ') {
    // On a button, the space bar presses it.
    if (on.tagName === 'BUTTON') return
    act[' '] = () => run(!running)
  }
  if (/^[1-4]$/.test(e.key)) act[e.key] = () => look(Number(e.key) - 1)
  const what = act[e.key]
  if (!what) return
  e.preventDefault()
  what()
})
addEventListener('visibilitychange', () => {
  if (document.hidden && running) run(false)
})

void start()
