import '@fontsource-variable/saira/wdth.css'
import './styles.css'
import { Vector3 } from 'three'
import evidence from '../../docs/evaluation.json'
import { COPY, type Language } from './copy.ts'
import { loadCloth } from './figure.ts'
import { example, flat } from './flat.ts'
import { type Box, settle, type Spot } from './labels.ts'
import { load, type Point, type Vec } from './point.ts'
import { fitting, row, zigzag } from './rally.ts'
import { Sound } from './sound.ts'
import { Stage, WIPE } from './stage.ts'
import { POINTS, story, winners } from './story.ts'

const SLOW = 0.3
const PRESENT = 1.5 // seconds that the first picture waits: the videos begin a moment before the serve
const HIT_STOP = 0.07 // seconds that everything holds when your own racket meets the ball
const PLAY = 'M7 4.5v15l12-7.5z'
const PAUSE = 'M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z'
const AGAIN = 'M12 5a7 7 0 1 0 7 7h-2.6a4.4 4.4 0 1 1-4.4-4.4V11l5.5-4.5L12 2z'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const asked = new URLSearchParams(location.search)
const less = matchMedia('(prefers-reduced-motion: reduce)')
const still = asked.has('still') // for tests and pictures: nothing moves alone
const page = document.body
const scene = $('scene')
const menu = $<HTMLSelectElement>('points')
const panel = $<HTMLDialogElement>('panel')
const sound = new Sound()

let language: Language = (['es', 'en'] as const).find((l) => l === asked.get('l')) ?? (navigator.language.startsWith('es') ? 'es' : 'en')
let stage: Stage
let point: Point
let name = POINTS.includes(asked.get('point') ?? '') ? asked.get('point')! : POINTS[0]!
let time = 0
let running = false
let slow = false
let held = PRESENT
let stale = true
let marked = -2 // the last of `moments` that is behind; -1 before the serve
const copy = () => COPY[language]
const women = () => name.startsWith('women')
const known = new Map<string, Point>()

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
  menu.ariaLabel = t.points
  $('proof').innerHTML = t.panel(evidence)
  list()
  tell()
  if (!point) return
  const news = t.pointTo(winners(point.file), women())
  stage?.title(t.title, news)
  tags.forEach((tag, i) => {
    tag.querySelector('b')!.innerHTML = `<span>${t.player(women())}</span> ${i + 1}`
    tag.querySelector('.unseen')!.textContent = `: ${t.enter}`
  })
  eyes.forEach((b, i) => (b.ariaLabel = t.see(i + 1, women())))
  names()
  sign()
  told = ''
  read = ''
  measure = true
  stale = true
}

/** Each point by what happens in it, as soon as its file is here. */
function list(): void {
  const t = copy()
  const called = (p: string) => {
    const file = known.get(p)?.file
    return t.point(p.startsWith('women'), file?.hits.length ?? 0, file ? story(file) : null)
  }
  if (menu.options.length !== POINTS.length) menu.replaceChildren(...POINTS.map((p) => new Option('', p, false, p === name)))
  POINTS.forEach((p, i) => (menu.options[i]!.text = called(p)))
  $('picked').querySelector('.long')!.textContent = called(name)
  $('picked').querySelector('.short')!.textContent = t.brief(POINTS.indexOf(name) + 1, POINTS.length)
}

/* ---------- what the page has to say when something is missing ---------- */

type Missing = 'loading' | 'broken' | 'no3d' | 'unchanged'
let missing: { kind: Missing; again?: () => void } | null = { kind: 'loading' }
function tell(next = missing): void {
  missing = next
  const t = copy()
  const button = (words: string, act: () => void) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: words })
    b.addEventListener('click', act)
    return b
  }
  $('notice').replaceChildren(
    ...(next ? [Object.assign(document.createElement('span'), { textContent: t[next.kind] })] : []),
    ...(next?.again ? [button(t.retry, next.again)] : []),
    ...(next?.kind === 'unchanged' ? [button(t.close, () => (tell(null), menu.focus()))] : []),
  )
}

/* ---------- the address: whoever gets the link sees the same thing ---------- */

let later = 0
let settled = false
function remember(): void {
  if (!settled) return
  clearTimeout(later)
  later = window.setTimeout(() => {
    const url = new URL(location.href)
    const put = (key: string, value: string | null) => (value === null ? url.searchParams.delete(key) : url.searchParams.set(key, value))
    put('point', name)
    put('eyes', stage.view < 0 ? null : String(stage.view + 1))
    put('t', running || time <= 0 || time >= point.end - 1e-3 ? null : time.toFixed(2))
    history.replaceState(null, '', url)
  }, 200)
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
/** The hits, and at the end the moment when the point is won. */
let moments: { time: number; far: boolean; top: number }[] = []
let marks: HTMLElement[] = []

function drawLine(): void {
  const svg = $('zigzag')
  svg.setAttribute('viewBox', '0 0 100 100')
  svg.innerHTML = `<path class="net" d="M0 50H100" vector-effect="non-scaling-stroke"/><polyline class="way" points="${zigzag(point)}" vector-effect="non-scaling-stroke"/>`
  slider.max = point.end.toFixed(2)
  const share = (t: number) => `${(100 * t) / point.end}%`
  moments = point.file.hits.map(({ time, at }) => ({ time, far: at[2] < 0, top: row(at[2]) }))
  if (point.file.ending.won) {
    const z = point.ball(point.decided)?.[2] ?? 0
    moments.push({ time: point.decided, far: z < 0, top: row(z) })
  }
  marks = moments.map(({ time, far, top }, i) => {
    const mark = document.createElement('span')
    mark.style.left = share(time)
    mark.style.top = `${top}%`
    mark.className = `${far ? 'far' : 'near'}${i < point.file.hits.length ? '' : ' point'}`
    mark.innerHTML = '<i></i><em></em>'
    return mark
  })
  $('hits').replaceChildren(...marks)
  // Before the serve and after the point nothing is played: that ground is quieter.
  $('line').style.setProperty('--serve', share(point.serve))
  $('line').style.setProperty('--decided', share(point.decided))
  names()
}

/** Names of the strokes, only the ones that fit. */
function names(): void {
  const { hits } = point.file
  marks.forEach((m, i) => (m.querySelector('em')!.textContent = hits[i] ? copy().stroke[hits[i].stroke] : copy().won))
  const wide = $('hits').clientWidth
  const places = marks.map((m, i) => ({ at: (moments[i]!.time / point.end) * wide, width: m.querySelector('em')!.offsetWidth, above: moments[i]!.far }))
  fitting(places, wide, marked).forEach((start, i) => {
    marks[i]!.classList.toggle('named', start !== null)
    const { style } = marks[i]!.querySelector('em')!
    // One that is not shown waits inside the line: outside, it would make the page wider.
    style.left = `${(start ?? 0) - places[i]!.at}px`
    // Its paper is the ground under it, quiet or not.
    style.setProperty('--serve', `${(point.serve / point.end) * wide - (start ?? 0)}px`)
    style.setProperty('--decided', `${(point.decided / point.end) * wide - (start ?? 0)}px`)
  })
}

/* ---------- playing ---------- */

function sign(): void {
  const over = time >= point.end - 1e-3
  document.getElementById('sign')!.setAttribute('d', running ? PAUSE : over ? AGAIN : PLAY)
  $('play').ariaLabel = running ? copy().pause : over ? copy().again : copy().play
}
function run(on: boolean): void {
  if (on && time >= point.end - 1e-3) seek(0)
  running = on
  sound.people(on)
  if (!on && time < point.end - 1e-3) sound.hush()
  page.classList.toggle('running', on)
  measure = true
  stale = true
  sign()
  remember()
}
function seek(to: number): void {
  time = Math.min(point.end, Math.max(0, to))
  held = time > 0 ? 0 : PRESENT
  sound.hush()
  spots = []
  stale = true
  sign()
  remember()
}
/** To the hit before or after this moment. The end of the point is one more, once the board has said it. */
function hop(way: 1 | -1): void {
  const all = moments.map((m, i) => (i < point.file.hits.length ? m.time : Math.min(point.end, m.time + WIPE)))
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
  tag.innerHTML = '<span class="stem"></span><span class="flag"><b></b> <small aria-hidden="true"></small></span><span class="unseen"></span>'
  tag.addEventListener('click', () => look(i))
  for (const [kind, on] of [['pointerenter', true], ['focus', true], ['pointerleave', false], ['blur', false]] as const)
    tag.addEventListener(kind, () => {
      stage?.figures[i]?.point(on && (kind !== 'focus' || tag.matches(':focus-visible')))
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
  // What had the focus goes away with the view: it moves to the line that says whose eyes these are, and
  // on the way back to the same player.
  const at = document.activeElement
  if (player >= 0 && before < 0 && (at === page || at?.closest('#tags'))) $('who').focus({ preventScroll: true })
  if (player < 0 && (at === page || at?.closest('.ways, #who'))) waiting = before
  names()
  told = ''
  stale = true
  remember()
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
  const words = [h ? t.hit(h.stroke, h.player + 1, women(), point.speed(hit)) : t.serves(point.file.hits[0]!.player + 1, women())]
  const idle = time === 0 && !running
  if (idle) words.splice(0, 1, t.point(women(), point.file.hits.length, story(point.file)))
  else if (time >= point.decided - 1e-3) words.splice(0, 1, t.why[point.file.ending.how])
  // What is seen here and the camera did not see.
  if (idle) words.length = 1
  else if (stage.view >= 0 && !point.sees(stage.view, time)) words.push(t.lost(women()))
  else if (point.by(time) === 'physics') words.push(t.free)
  else if (point.by(time) === 'flight' && !point.seesBall(time)) words.push(t.hidden)
  const all = words.filter(Boolean)
  const who = stage.view < 0 ? t.stand(women()) : t.through(stage.view + 1, women())
  // For the eye the board says it, much larger.
  const news = !idle && time >= point.decided - 1e-3 && point.file.ending.won ? t.pointTo(winners(point.file), women()) : ''
  const line = `${who}|${news}|${all.join('|')}`
  if (line === told) return
  told = line
  $('who').textContent = who
  const say = (textContent: string, className = '') => Object.assign(document.createElement('span'), { textContent, className })
  $('fact').classList.toggle('won', !!news)
  $('fact').replaceChildren(...(news ? [say(news, 'unseen')] : []), ...all.flatMap((w) => [say(w), ' ']))
}

/* ---------- the labels of the four ---------- */

const PAD = 6
let corner: Box = { left: 0, top: 0, right: 0, bottom: 0 }
let spots: Spot[] = []
let measure = true
let moved = -1e9
let waiting = -1 // the player that gets the keyboard back when the camera arrives
const flags = tags.map((tag) => ({
  flag: tag.querySelector<HTMLElement>('.flag')!,
  stem: tag.querySelector<HTMLElement>('.stem')!,
  small: tag.querySelector('small')!,
  width: 0,
  height: 0,
  x: Number.NaN,
  y: Number.NaN,
}))

const spot = new Vector3()
/** From metres to pixels of the court. */
function pixels(place: Vec): { x: number; y: number } {
  spot.set(...place).project(stage.camera)
  return { x: ((spot.x + 1) * stage.width) / 2, y: ((1 - spot.y) * stage.height) / 2 }
}
function ballBox(when: number, around: number): Box | null {
  const ball = point.ball(when)
  if (!ball) return null
  const { x, y } = pixels(ball)
  return { left: x - around, right: x + around, top: y - around, bottom: y + around }
}

function placeTags(now: number, dt: number): void {
  if (stage.view >= 0 || stage.flying) return
  const { players, frames, fps } = point.file
  if (now - moved > 260 || measure) {
    moved = now
    players.forEach((p, i) => {
      const z = p.feet[Math.min(frames - 1, Math.round(time * fps))]?.[1]
      if (z !== undefined) flags[i]!.small.textContent = copy().net(Math.abs(z))
    })
    for (const f of flags) [f.width, f.height] = [f.flag.offsetWidth, f.flag.offsetHeight]
    measure = false
  }
  const bodies = players.map((_, i) => {
    const b = stage.box(i)
    const width = Math.max(44, b.right - b.left + PAD * 2)
    const height = Math.max(44, b.bottom - b.top + PAD * 2)
    const left = Math.max(0, Math.min(stage.width - width, (b.left + b.right - width) / 2))
    return { left, right: left + width, top: b.top - PAD, bottom: b.top - PAD + height }
  })
  const taken = [{ box: corner, weight: 60 }]
  // The ball, and where it is about to be: a label leaves before the ball comes.
  for (const [ahead, around, weight] of [[0, 13, 60], [0.12, 9, 8], [0.24, 9, 5]] as const) {
    const box = ballBox(Math.min(point.end, time + ahead), around)
    if (box) taken.push({ box, weight })
  }
  const wanted = bodies.map((body, i) => ({ body, width: flags[i]!.width, height: flags[i]!.height, far: players[i]!.side === 'far' }))
  // Past the near glass is the board with the title.
  const ends = Math.min(stage.height, pixels([0, 0, point.file.court.length / 2 + 0.15]).y)
  spots = settle(wanted, taken, stage.width, ends, spots)
  const quick = still || less.matches ? 1 : 1 - Math.exp(-dt * 14)
  spots.forEach(({ box }, i) => {
    const f = flags[i]!
    const body = bodies[i]!
    const [x, y] = [box.left - body.left, box.top - body.top]
    f.x = Number.isNaN(f.x) ? x : f.x + (x - f.x) * quick
    f.y = Number.isNaN(f.y) ? y : f.y + (y - f.y) * quick
    if (Math.hypot(x - f.x, y - f.y) > 0.5) stale = true
    const [width, height] = [body.right - body.left, body.bottom - body.top]
    tags[i]!.style.cssText = `transform:translate(${body.left.toFixed(1)}px,${body.top.toFixed(1)}px);width:${width.toFixed(1)}px;height:${height.toFixed(1)}px`
    f.flag.style.transform = `translate(${f.x.toFixed(1)}px,${f.y.toFixed(1)}px)`
    // The thread between the label and its player.
    const [from, to] = f.y < 0 ? [f.y + f.height - 1, 0] : [height, f.y + 1]
    f.stem.style.cssText = `top:${from.toFixed(1)}px;height:${Math.max(0, to - from).toFixed(1)}px`
  })
}

/* ---------- every frame ---------- */

let last = 0
let read = ''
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
  stage.settled = time > 0 ? 1 : 1 - Math.max(0, held) / PRESENT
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
  const over = !!point.file.ending.won && time >= point.decided - 1e-3
  const mark = over ? marks.length - 1 : point.lastHit(time)
  if (mark !== marked) {
    marked = mark
    marks.forEach((m, i) => m.classList.toggle('now', i === mark))
    tags.forEach((tag, i) => tag.classList.toggle('lit', over ? point.file.players[i]!.side === point.file.ending.won : mark < 0 && i === point.file.hits[0]!.player))
    names()
    told = ''
  }
  // From the eyes nobody sees the board behind the glass: the same one comes up under the picture.
  const call = $('call')
  const says = over ? copy().pointTo(winners(point.file), women()) : copy().serves(point.file.hits[0]!.player + 1, women())
  if (call.textContent !== says) call.firstElementChild!.textContent = says
  call.classList.toggle('won', over)
  const share = over ? stage.news(time) : mark < 0 ? (less.matches ? Math.ceil(stage.settled) : Math.min(1, (stage.settled * PRESENT) / WIPE)) : 0
  call.style.setProperty('--news', String(stage.flying ? 0 : share))
  facts(now)
  // For the ear: a new sentence with each hit, or with each move of whoever is looking for a moment.
  const said = `${language} ${mark} ${running ? '' : time}`
  if (said !== read) {
    read = said
    slider.ariaValueText = [copy().seconds(time), ...[...$('fact').children].map((e) => e.textContent!.replace(/\.$/, ''))].join('. ')
  }
  placeTags(now, dt)
}

/** Sounds and the hold of your own hit. */
function events(from: number, to: number): void {
  for (const h of point.file.hits)
    if (h.time > from && h.time <= to && h.player === stage.view && !less.matches) held = HIT_STOP
  sound.play(from, to, slow ? SLOW : 1, stage.view)
}

/** A modest graphics card gets fewer pixels instead of fewer frames. */
function adapt(dt: number): void {
  slowFrames = dt > 0.024 ? slowFrames + 1 : Math.max(0, slowFrames - 0.5)
  if (slowFrames < 24 || sharp <= 0.8) return
  sharp = Math.max(0.8, sharp * 0.8)
  slowFrames = 0
  fit()
}

/** The desk takes what its words need and the court has the rest, whatever the reason for a change. */
function fit(): void {
  stage.size(scene.clientWidth, scene.clientHeight, sharp)
  const from = scene.getBoundingClientRect()
  const b = document.querySelector('.corner')!.getBoundingClientRect()
  corner = { left: b.left - from.left, right: b.right - from.left, top: b.top - from.top, bottom: b.bottom - from.top }
  measure = true
  spots = []
  stale = true
  names()
}

/* ---------- start ---------- */

async function get(which: string): Promise<Point> {
  const found = known.get(which) ?? (await load(which))
  known.set(which, found)
  return found
}

function show(next: string, fresh: Point): void {
  name = next
  point = fresh
  stage.play(point, less.matches)
  sound.follow(point)
  time = 0
  held = PRESENT
  marked = -2
  spots = []
  drawLine()
  speak()
  menu.value = next
  page.dataset.cast = women() ? 'women' : 'men'
}

let turn = 0
/** Another point. Until it is here the one before goes on, and if it never comes, that one stays. */
async function change(next: string): Promise<void> {
  const mine = ++turn
  tell(null)
  const slowly = setTimeout(() => mine === turn && tell({ kind: 'loading' }), 400)
  try {
    const fresh = await get(next)
    if (mine !== turn) return
    const { view } = stage
    stage.go(-1, true)
    show(next, fresh)
    if (view >= 0) stage.go(view, true)
    tell(null)
    if (!less.matches && !still) run(true)
    else seek(0)
  } catch (error) {
    console.warn(error)
    if (mine !== turn) return
    menu.value = name
    tell({ kind: 'unchanged', again: () => void change(next) })
  } finally {
    clearTimeout(slowly)
  }
}

function trouble(kind: 'broken' | 'no3d'): void {
  page.dataset.state = kind
  tell(kind === 'broken' ? { kind, again: () => location.reload() } : { kind })
}

async function start(): Promise<void> {
  speak()
  if (!document.createElement('canvas').getContext('webgl2')) return trouble('no3d')
  try {
    const [cloth, first] = await Promise.all([loadCloth(), get(name), document.fonts.load('800 100px "Saira Variable"')])
    stage = new Stage($('court') as unknown as HTMLCanvasElement, cloth, still)
    show(name, first)
  } catch (error) {
    console.warn(error)
    return trouble('broken')
  }
  page.dataset.state = 'ready'
  tell(null)
  const from = Number(asked.get('t'))
  seek(Number.isFinite(from) ? from : 0)
  const whose = asked.get('eyes') ?? ''
  if (/^[1-4]$/.test(whose)) look(Number(whose) - 1, true)
  fit()
  new ResizeObserver(fit).observe(scene)
  // The other points give the menu their story, and are ready when somebody asks for them.
  for (const p of POINTS) void get(p).then(list, () => {})
  requestAnimationFrame((now) => {
    last = now
    if (!still && !less.matches) run(true)
    sign()
    settled = true
    frame(now)
  })
}

/* ---------- how it works ---------- */

/** One moment twice: flat, as it comes, and through the eyes of whoever the ball is going to. */
function explain(): void {
  const { player, moment } = example(point)
  $('flat').innerHTML = flat(point, moment)
  $('solidSays').textContent = copy().solid(player + 1, women())
  const picture = $('solid') as unknown as HTMLCanvasElement
  const { view } = stage
  stage.go(player, true)
  stage.size(picture.width, picture.height, 1)
  stage.draw(moment, 0)
  picture.getContext('2d')!.drawImage($('court') as unknown as HTMLCanvasElement, 0, 0, picture.width, picture.height)
  stage.go(view, true)
  fit()
  stage.draw(time, 0)
}

let resume = false
$('how').addEventListener('click', () => {
  resume = running
  run(false)
  explain()
  panel.showModal()
  panel.querySelector('.read')!.scrollTop = 0
})
panel.addEventListener('close', () => resume && run(true))
panel.addEventListener('click', (e) => {
  if (e.target === panel) panel.close()
})
/** Known only when it is published: VITE_REPO=https://… npm run build */
if (import.meta.env.VITE_REPO) {
  $<HTMLAnchorElement>('code').href = import.meta.env.VITE_REPO
  $('code').hidden = false
}

/* ---------- hands ---------- */

for (const b of document.querySelectorAll<HTMLElement>('[data-l]')) b.addEventListener('click', () => setLanguage(b.dataset.l as Language))
$('play').addEventListener('click', () => run(!running))
$('back').addEventListener('click', () => look(-1))
$('slow').addEventListener('click', () => {
  slow = !slow
  $('slow').ariaPressed = String(slow)
})
/** Off until somebody asks. In the eyes of a player the button calls a little more, until it is pressed once. */
async function noise(): Promise<void> {
  page.classList.remove('unheard')
  const on = await sound.toggle()
  $('sound').ariaPressed = String(on)
  sound.people(on && running)
}
$('sound').addEventListener('click', () => void noise())
slider.addEventListener('input', () => {
  if (running) run(false)
  seek(Number(slider.value))
})
menu.addEventListener('change', () => void change(menu.value))

/** The space bar plays and stops, wherever the focus is. Only a list, a message and the explanation keep it. */
const busy = (e: KeyboardEvent) =>
  page.dataset.state !== 'ready' || panel.open || e.ctrlKey || e.metaKey || e.altKey || !!(e.target as Element).closest?.('select, #notice')
addEventListener('keydown', (e) => {
  if (busy(e)) return
  const act: Record<string, () => void> = {
    ' ': () => e.repeat || run(!running),
    ArrowLeft: () => hop(-1),
    ArrowRight: () => hop(1),
    ',': () => (run(false), seek(time - 0.04)),
    '.': () => (run(false), seek(time + 0.04)),
    m: () => e.repeat || void noise(),
    '0': () => look(-1),
    Escape: () => look(-1),
  }
  if (/^[1-4]$/.test(e.key)) act[e.key] = () => look(Number(e.key) - 1)
  const what = act[e.key.toLowerCase()] ?? act[e.key]
  if (!what) return
  e.preventDefault()
  what()
})
// Firefox presses a button when the space bar goes up.
addEventListener('keyup', (e) => {
  if (e.key === ' ' && !busy(e)) e.preventDefault()
})
addEventListener('visibilitychange', () => {
  if (document.hidden && running) run(false)
})

void start()
