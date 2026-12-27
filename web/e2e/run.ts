/**
 * The built page in a real browser: the flight, the replay, the keyboard, both languages, every size,
 * what happens when something is missing, and the promise that nothing is sent anywhere.
 * `npm run e2e`, after `npm run build`. A word after it runs only the checks that have it in their name.
 */
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Browser, BrowserContextOptions, Page } from 'playwright-core'
import { COPY } from '../src/copy.ts'
import { check, Point, type PointFile } from '../src/point.ts'
import { score } from '../src/sound.ts'
import { POINTS, story, winners } from '../src/story.ts'
import { each, HOME, open } from './open.ts'

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const file = (name: string): PointFile => check(read(`../public/points/${name}.json`))
const first = new Point(file(POINTS[0]!))
const decided = (name: string) => new Point(file(name)).decided
const evidence = read('../../docs/evaluation.json')
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

interface Visit {
  page: Page
  asked: string[]
  errors: string[]
}
/** Small by default: the processor draws every pixel. */
async function visit(browser: Browser, query = '?l=es&still', options: BrowserContextOptions = {}, before?: (p: Page) => Promise<unknown>): Promise<Visit> {
  const context = await browser.newContext({ viewport: { width: 1000, height: 640 }, ...options })
  const page = await context.newPage()
  const asked: string[] = []
  const errors: string[] = []
  context.on('request', (r) => {
    if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(HOME)) asked.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await before?.(page)
  await page.goto(HOME + query)
  await page.waitForSelector('body:not([data-state=loading])', { timeout: 60_000 })
  return { page, asked, errors }
}
const time = (page: Page) => page.locator('#time').evaluate((e) => Number((e as HTMLInputElement).value))
const text = (page: Page, id: string) => page.locator(`#${id}`).innerText()
const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).innerText.trim() || document.activeElement!.ariaLabel)
const playing = (page: Page) => page.evaluate(() => /Pausar|Pause/.test(document.querySelector('#play')!.ariaLabel!))
const view = (page: Page) => page.evaluate(() => document.body.dataset.view)
const landed = (page: Page, where: 'eyes' | 'stand') =>
  page.waitForFunction((w) => document.body.dataset.view === w && !document.body.classList.contains('flying'), where, { timeout: 60_000 })
const frames = (page: Page, n = 3) =>
  page.evaluate((n) => new Promise<void>((done) => {
    const next = () => (n-- ? requestAnimationFrame(next) : done())
    next()
  }), n)
/** Pixels of the picture close to a colour. */
const count = (page: Page, [r, g, b]: [number, number, number]) =>
  page.evaluate(([r, g, b]) => {
    const from = document.querySelector('canvas')!
    const to = document.createElement('canvas')
    to.width = from.width
    to.height = from.height
    const pen = to.getContext('2d')!
    pen.drawImage(from, 0, 0)
    const { data } = pen.getImageData(0, 0, to.width, to.height)
    let n = 0
    for (let i = 0; i < data.length; i += 4)
      if (Math.abs(data[i]! - r!) + Math.abs(data[i + 1]! - g!) + Math.abs(data[i + 2]! - b!) < 24) n++
    return n
  }, [r, g, b])
const BALL: [number, number, number] = [214, 242, 75]

/** What is wrong with the page as it is now. `scrolls`: with large letters going down the page is fine, being cut is not. */
const wrong = (page: Page, scrolls = false) =>
  page.evaluate((scrolls) => {
    const out: string[] = []
    const root = document.documentElement
    if (root.scrollWidth > innerWidth) out.push('scrolls sideways')
    if (!scrolls && root.scrollHeight > innerHeight) out.push(`the page is ${root.scrollHeight - innerHeight} pixels too tall`)
    const bottom = scrolls ? root.scrollHeight : innerHeight
    const shown = [...document.querySelectorAll<HTMLElement>('button, select, #picked, #who, #fact, #time, .flag, #call p')].filter((e) => {
      const s = getComputedStyle(e)
      return s.visibility === 'visible' && e.getClientRects().length > 0 && !e.closest('dialog') && (e.textContent !== '' || e.id === 'time')
    })
    const boxes = shown.map((e) => [e, e.getBoundingClientRect()] as const)
    const name = (e: HTMLElement) => e.id || e.textContent!.trim()
    for (const [e, b] of boxes) {
      const top = b.top + scrollY
      if (b.left < -0.5 || b.right > innerWidth + 0.5 || top < -0.5 || top + b.height > bottom + 0.5) out.push(`${name(e)} is outside`)
      if (/BUTTON|SELECT/.test(e.tagName) && (b.height < 43.5 || b.width < 43.5)) out.push(`${name(e)} is small: ${b.width}x${b.height}`)
      if (e.scrollWidth > e.clientWidth + 1 && !e.matches('.tag, #time, select')) out.push(`the words of ${name(e)} are cut`)
    }
    // The menu lies over its own words, and each label belongs to its player.
    const apart = boxes.filter(([e]) => !e.matches('.tag, #picked'))
    for (const [i, [e, a]] of apart.entries())
      for (const [f, b] of apart.slice(i + 1))
        if (!e.contains(f) && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
          out.push(`${name(e)} touches ${name(f)}`)
    return out
  }, scrolls)

const checks: Record<string, (browser: Browser) => Promise<string>> = {
  async 'the point plays, can be stopped, says who wins and does not start again alone'(browser) {
    const from = first.file.hits.at(-1)!.time
    const { page, errors, asked } = await visit(browser, `?l=es&t=${from}`, { viewport: { width: 640, height: 480 } })
    await page.waitForFunction((t) => Number((document.querySelector('#time') as HTMLInputElement).value) > t, from + 0.1, { timeout: 60_000 })
    await page.keyboard.press(' ')
    const stopped = await time(page)
    await page.waitForTimeout(250)
    assert.equal(await time(page), stopped)
    await page.click('#play')
    await page.waitForFunction(() => document.querySelector('#play')!.ariaLabel === 'Ver de nuevo', null, { timeout: 60_000 })
    const end = await time(page)
    await page.waitForTimeout(400)
    assert.equal(await time(page), end)
    assert.ok(Math.abs(end - first.end) < 0.02 && end > first.decided + 1.5, 'the ball goes on after the point')
    const said = await page.locator('#fact span').allTextContents()
    assert.deepEqual(said, [COPY.es.pointTo(winners(first.file), false), COPY.es.why[first.file.ending.how], COPY.es.free])
    assert.deepEqual([errors, asked], [[], []])
    return `stops at ${end} s: ${said.join(' ')}`
  },

  async 'it presents who serves with the first picture still, and then plays from before the serve'(browser) {
    const { page } = await visit(browser, '?l=es&eyes=3', { viewport: { width: 640, height: 480 } })
    const server = first.file.hits[0]!.player + 1
    const says = COPY.es.serves(server, false)
    const seen = await page.evaluate((says) => new Promise<{ held: number; board: string }>((done) => {
      const from = performance.now()
      let board = ''
      const look = () => {
        if (Number((document.querySelector('#time') as HTMLInputElement).value) > 0) return done({ held: performance.now() - from, board })
        const call = document.querySelector<HTMLElement>('#call')!
        if (Number(call.style.getPropertyValue('--news')) === 1 && document.querySelector('#fact')!.textContent!.startsWith(says)) board = call.textContent!
        requestAnimationFrame(look)
      }
      look()
    }), says)
    assert.ok(seen.held > 700, `the first picture waits: ${seen.held} ms`)
    assert.equal(seen.board, says)
    await page.waitForFunction((t) => Number((document.querySelector('#time') as HTMLInputElement).value) > t, first.serve + 0.1, { timeout: 30_000 })
    await page.keyboard.press(' ')
    await page.waitForFunction(() => document.querySelector('#fact')!.textContent!.startsWith('Saque'))
    assert.equal(await page.locator('#call').evaluate((e) => e.style.getPropertyValue('--news')), '0')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('0')
    await landed(page, 'stand')
    await frames(page)
    assert.deepEqual(await page.locator('.tag').evaluateAll((all) => all.map((t) => t.classList.contains('lit'))), [1, 2, 3, 4].map((n) => n === server))
    return `${says}, ${first.serve.toFixed(1)} s before`
  },

  async 'when the point is won the board says whose it is, from the stand and from the eyes, and takes it back'(browser) {
    for (const name of ['men-1', 'women-1']) {
      const p = file(name)
      const board = COPY.es.pointTo(winners(p), name.startsWith('women'))
      const { page, errors } = await visit(browser, `?l=es&still&point=${name}&t=${(decided(name) - 0.1).toFixed(2)}`)
      const now = () => page.evaluate(() => {
        const call = document.querySelector<HTMLElement>('#call')!
        return {
          says: call.textContent, news: Number(call.style.getPropertyValue('--news')), visibility: getComputedStyle(call).visibility,
          lit: [...document.querySelectorAll('.tag')].flatMap((t, i) => (t.classList.contains('lit') ? [i + 1] : [])),
        }
      })
      const before = await count(page, BALL)
      const quiet = await now()
      assert.deepEqual([quiet.news, quiet.lit], [0, []])
      await page.keyboard.press('ArrowRight')
      await frames(page)
      const stand = await now()
      assert.deepEqual([stand.news, stand.lit, stand.visibility], [1, winners(p), 'hidden'])
      const after = await count(page, BALL)
      assert.ok(after > before + 15_000, `the board of the court turns yellow: ${before} to ${after}`)
      assert.equal(await page.locator('#hits .now em').innerText(), 'Punto')
      await page.keyboard.press(String([1, 2, 3, 4].find((n) => !winners(p).includes(n))!))
      await frames(page)
      const eyes = await now()
      assert.deepEqual([eyes.says, eyes.news, eyes.visibility], [board, 1, 'visible'])
      assert.deepEqual(await wrong(page), [])
      await page.keyboard.press('ArrowLeft')
      await frames(page)
      const back = await now()
      assert.deepEqual([back.news, back.lit], [0, []])
      assert.deepEqual(errors, [])
      await page.context().close()
    }
    return COPY.es.pointTo(winners(first.file), false)
  },

  async 'silent until somebody asks, and then every hit and bounce sounds'(browser) {
    interface Heard {
      contexts: number
      sounds: number
    }
    const spy = () => {
      const heard: Heard = { contexts: 0, sounds: 0 }
      Object.assign(window, { heard })
      const Real = AudioContext
      window.AudioContext = class extends Real {
        constructor() {
          super()
          heard.contexts++
        }
      }
      const { start } = AudioBufferSourceNode.prototype
      AudioBufferSourceNode.prototype.start = function (...all) {
        if (!this.loop) heard.sounds++
        start.apply(this, all)
      }
    }
    const from = first.file.hits[2]!.time
    const { page, errors } = await visit(browser, `?l=es&eyes=2&t=${from.toFixed(2)}`, { viewport: { width: 640, height: 480 } }, (p) => p.addInitScript(spy))
    const heard = () => page.evaluate(() => (window as unknown as { heard: Heard }).heard)
    const calls = () => page.locator('#sound').evaluate((e) => getComputedStyle(e).boxShadow !== 'none')
    assert.ok(await calls(), 'in the eyes the button asks to be pressed')
    await page.waitForFunction((t) => Number((document.querySelector('#time') as HTMLInputElement).value) > t, from + 0.2, { timeout: 30_000 })
    assert.deepEqual(await heard(), { contexts: 0, sounds: 0 })
    await page.keyboard.press('m')
    await page.waitForFunction(() => document.querySelector('#sound')!.getAttribute('aria-pressed') === 'true')
    assert.ok(!(await calls()), 'and once is enough')
    const asked = await time(page)
    await page.waitForFunction(() => document.querySelector('#play')!.ariaLabel === 'Ver de nuevo', null, { timeout: 90_000 })
    const wanted = score(first).filter((c) => c.time > asked + 0.1).length
    const { contexts, sounds } = await heard()
    assert.equal(contexts, 1)
    // Two more are the applause, and one can be in the tenth of a second of the press.
    assert.ok(sounds >= wanted + 2 && sounds <= wanted + 3, `${sounds} sounds for ${wanted} blows`)
    await page.keyboard.press('m')
    await page.waitForFunction(() => document.querySelector('#sound')!.getAttribute('aria-pressed') === 'false')
    assert.deepEqual(errors, [])
    return `${wanted} blows and the applause`
  },

  async 'the ball never gets lost from the stand, and no label covers it'(browser) {
    const { page } = await visit(browser)
    let least = Number.POSITIVE_INFINITY
    for (let t = first.serve + 0.1; t < first.end; t += 0.8) {
      await page.locator('#time').evaluate((e, t) => {
        ;(e as HTMLInputElement).value = String(t)
        e.dispatchEvent(new Event('input'))
      }, t)
      await frames(page)
      least = Math.min(least, await count(page, BALL))
      assert.deepEqual(await wrong(page), [], `at ${t} s`)
    }
    assert.ok(least > 60, `${least} yellow pixels`)
    return `${least} pixels at least`
  },

  async 'a press goes into the eyes of that player and comes back'(browser) {
    const { page, errors } = await visit(browser, '?l=es', { viewport: { width: 640, height: 480 } })
    await page.keyboard.press(' ')
    await page.waitForTimeout(100)
    const before = await time(page)
    // It moves until it stops: pressed as an event, not where it was a moment ago.
    await page.locator('.tag').nth(2).dispatchEvent('click')
    await page.waitForFunction(() => document.body.classList.contains('flying'))
    await landed(page, 'eyes')
    assert.equal(await time(page), before, 'time waits during the flight')
    assert.equal(await text(page, 'who'), 'Los ojos del jugador 3')
    assert.equal(await focused(page), 'Los ojos del jugador 3')
    await page.click('#back')
    await landed(page, 'stand')
    await frames(page)
    assert.match((await focused(page))!, /3/)
    assert.deepEqual(errors, [])
    return 'there and back'
  },

  async 'the space bar plays and stops, whatever was pressed before'(browser) {
    const { page } = await visit(browser, '?l=es', { viewport: { width: 640, height: 480 }, reducedMotion: 'reduce' })
    const toggles = async (where: string) => {
      const was = await playing(page)
      const [seen, slow] = [await view(page), await page.locator('#slow').getAttribute('aria-pressed')]
      await page.keyboard.press(' ')
      assert.equal(await playing(page), !was, where)
      await page.keyboard.press(' ')
      assert.equal(await playing(page), was, where)
      assert.deepEqual([await view(page), await page.locator('#slow').getAttribute('aria-pressed')], [seen, slow], where)
    }
    await toggles('at the start')
    await page.locator('.tag').nth(1).focus()
    await toggles('on a player')
    await page.keyboard.press('Enter')
    await landed(page, 'eyes')
    await toggles('in the eyes')
    for (const id of ['back', 'slow', 'sound', 'play', 'time', 'how']) {
      await page.locator(`#${id}`).focus()
      await toggles(id)
    }
    await page.click('#slow')
    assert.equal(await page.locator('#slow').getAttribute('aria-pressed'), 'true')
    await toggles('after slow motion')
    return '9 places'
  },

  async 'the whole replay works from the keyboard'(browser) {
    const { page } = await visit(browser)
    for (const hit of first.file.hits.slice(0, 4)) {
      await page.keyboard.press('ArrowRight')
      await frames(page)
      assert.ok(Math.abs((await time(page)) - hit.time) < 0.03, `hit at ${hit.time}`)
      await page.waitForFunction((n) => document.querySelector('#fact')!.textContent!.includes(`jugador ${n}`), hit.player + 1)
    }
    await page.keyboard.press('ArrowLeft')
    await frames(page)
    const at = await time(page)
    await page.keyboard.press('.')
    await frames(page)
    assert.ok(Math.abs((await time(page)) - at - 0.04) < 0.03)
    for (const n of [1, 2, 3, 4]) {
      await page.keyboard.press(String(n))
      assert.match(await page.locator('#eyes [aria-pressed=true]').innerText(), new RegExp(`${n}`))
    }
    await page.keyboard.press('Escape')
    assert.equal(await view(page), 'stand')
    return 'hits, frames, eyes and way out'
  },

  async 'the line of time says to the ear what the screen says to the eye'(browser) {
    const { page } = await visit(browser)
    const both = () => page.evaluate(() => [
      document.querySelector('#time')!.ariaValueText!.split('. ').slice(1),
      [...document.querySelectorAll('#fact span')].map((e) => e.textContent!.replace(/\.$/, '')),
    ] as const)
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowRight')
      await frames(page)
      const [heard, seen] = await both()
      assert.deepEqual(heard, seen)
    }
    await page.click('[data-l=en]')
    await frames(page)
    const [heard, seen] = await both()
    assert.deepEqual(heard, seen)
    assert.match(heard[0]!, /^\w+ by player/)
    return heard.join('. ')
  },

  async 'every point is called by what happens in it, and opens from every pair of eyes'(browser) {
    const { page, errors } = await visit(browser, '?l=en&still', { viewport: { width: 640, height: 480 } })
    await page.waitForFunction(() => [...document.querySelectorAll('#points option')].every((o) => /shots/.test(o.textContent!)))
    const options = await page.locator('#points option').evaluateAll((all) => all.map((o) => [(o as HTMLOptionElement).value, o.textContent!]))
    assert.deepEqual(options, POINTS.map((p) => [p, COPY.en.point(p.startsWith('women'), file(p).hits.length, story(file(p)))]))
    const looks = new Set<number>()
    for (const p of POINTS) {
      await page.selectOption('#points', p)
      await page.waitForFunction((n) => document.querySelectorAll('#hits span').length === n, file(p).hits.length + 1)
      for (const n of ['1', '2', '3', '4']) {
        await page.locator('#play').focus()
        await page.keyboard.press(n)
        await page.keyboard.press('ArrowRight')
        await frames(page)
        looks.add(await count(page, [36, 86, 191]))
        looks.add(await count(page, [27, 42, 58]))
      }
      await page.keyboard.press('0')
    }
    assert.ok(looks.size > 16, 'every view is different')
    assert.deepEqual(errors, [])
    return options.map(([, says]) => says).join(' | ')
  },

  async 'the address brings back the point, the player and the moment'(browser) {
    const { page } = await visit(browser)
    await page.selectOption('#points', 'women-2')
    await page.waitForFunction(() => document.body.dataset.cast === 'women')
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.press('3')
    await frames(page)
    const [at, who] = [await time(page), await text(page, 'who')]
    await page.waitForFunction(() => /eyes=3/.test(location.search) && /t=/.test(location.search))
    const address = new URL(page.url())
    await page.reload()
    await page.waitForSelector('body[data-state=ready]')
    await frames(page)
    assert.ok(Math.abs((await time(page)) - at) < 0.03)
    assert.equal(await text(page, 'who'), who)
    assert.equal(await page.locator('#points').inputValue(), 'women-2')
    const odd = await visit(browser, '?l=xx&point=../../etc&eyes=9&t=-5e99&still')
    assert.deepEqual([await time(odd.page), await view(odd.page), await odd.page.locator('#points').inputValue(), odd.errors], [0, 'stand', 'men-1', []])
    return address.search
  },

  async 'a point that does not come: the one before stays, it says so and tries again'(browser) {
    const { page } = await visit(browser, '?l=es&still', {}, (p) => p.route('**/points/women-2.json', (r) => r.abort()))
    await page.selectOption('#points', 'women-2')
    await page.waitForSelector('#notice button')
    assert.match(await text(page, 'notice'), /seguís en el de antes/)
    assert.equal(await page.locator('#points').inputValue(), 'men-1')
    assert.match(await page.locator('#picked').innerText(), /masculina: 7/)
    assert.deepEqual(await wrong(page), [])
    await page.locator('#notice button').first().click()
    await page.waitForSelector('#notice button')
    await page.unroute('**/points/women-2.json')
    await page.locator('#notice button').first().click()
    await page.waitForFunction(() => document.body.dataset.cast === 'women')
    assert.equal(await text(page, 'notice'), '')
    return 'the menu tells the truth'
  },

  async 'the explanation: measured numbers, a flat frame beside its result, and the point goes on after it'(browser) {
    const { page } = await visit(browser, '?l=es', { viewport: { width: 390, height: 700 } })
    assert.ok(await playing(page))
    await page.click('#how')
    assert.ok(!(await playing(page)))
    const said = (await page.locator('dialog .proof').innerText()).replace(/\s+/g, ' ')
    const digits = (n: number, d: number) => n.toFixed(d).replace('.', ',')
    const { hits, simple_rule_and_rules: simple, found_and_named: named } = evidence.men
    const { landing_m: landing } = evidence.ball.real
    const { points, error_m: path, error_at_hits_m: contact } = evidence.ball.simulated
    const wanted = [
      ...[hits.f1, ...hits.interval, simple.f1, named].map((n: number) => digits(n, 3)),
      ...[hits.precision, hits.recall].map((n: number) => `${digits(n * 100, 1)}%`),
      `${landing.bounces} piques`,
      `${points} puntos`,
      ...[landing.whole, landing.lines, path.chain, contact.chain, contact.chain_blind].map((s: { median: number }) => `${digits(s.median * 100, 0)} cm`),
      `serían ${digits(path.chain_blind.median * 100, 0)} y`,
    ]
    for (const w of wanted) assert.ok(said.includes(w), `${w} in ${said}`)
    assert.equal(await page.locator('#flat .ball').count(), 1)
    const colours = await page.locator('#solid').evaluate((c) => {
      const { data } = (c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 800, 450)
      return new Set(Array.from({ length: 2000 }, (_, i) => data[i * 720 + 1]! >> 3)).size
    })
    assert.ok(colours > 6, 'the result is drawn')
    // The button never lies over the words, wherever they are.
    for (const share of [0, 0.4, 1]) {
      const covers = await page.evaluate((share) => {
        const read = document.querySelector('.read')!
        read.scrollTop = share * read.scrollHeight
        return document.querySelector('.close')!.getBoundingClientRect().bottom - read.getBoundingClientRect().top
      }, share)
      assert.ok(covers <= 0, `${covers} pixels over the words`)
    }
    assert.match(await page.locator('.read').innerText(), /Un proyecto de Tomás Vicente, hecho con Claude Code\./)
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('dialog[open]').count(), 0)
    await page.waitForFunction(() => document.querySelector('#play')!.ariaLabel === 'Pausar')
    return `${wanted.length} numbers`
  },

  async 'nothing leaves the screen, in any size, language or view'(browser) {
    const sizes = [[320, 568], [360, 640], [390, 844], [768, 1024], [844, 390], [1024, 640], [1280, 720], [1440, 900]] as const
    // The longest things that the desk may have to say.
    const files = POINTS.map((p) => [p.startsWith('women'), new Point(file(p))] as const)
    const longest = (l: 'es' | 'en') => {
      const t = COPY[l]
      const long = (all: string[]) => all.reduce((a, b) => (b.length > a.length ? b : a))
      const hit = long(files.flatMap(([w, p]) => p.file.hits.map((h, i) => t.hit(h.stroke, h.player + 1, w, p.speed(i)))))
      // As the page puts them: when the point is won, first whose it is, only for the ear, and then why.
      return [[hit, long([t.lost(true), t.lost(false), t.hidden, t.free])], ['', long(Object.values(t.why)), long([t.lost(true), t.lost(false), t.free])]]
    }
    const over = decided('women-1') + 0.6
    await each(sizes, 3, async ([width, height]) => {
      const { page } = await visit(browser, '?l=es&still&point=women-1&t=0.16', { viewport: { width, height } })
      await page.evaluate(() => document.fonts.ready)
      for (const l of ['es', 'en'] as const) {
        await page.click(`[data-l=${l}]`)
        const courts = new Set<number>()
        for (const [key, where] of [['0', 'stand'], ['3', 'eyes']] as const) {
          await page.locator('#play').focus()
          await page.keyboard.press(key)
          for (const t of [0.16, 3.2, over]) {
            await page.locator('#time').evaluate((e, t) => {
              ;(e as HTMLInputElement).value = String(t)
              e.dispatchEvent(new Event('input'))
            }, t)
            await frames(page)
            assert.deepEqual(await wrong(page), [], `${width}x${height} ${l} ${where} ${t}`)
          }
          for (const says of longest(l)) {
            courts.add(await page.evaluate((says) => {
              const fact = document.querySelector('#fact')!
              const [was, name] = [[...fact.childNodes], fact.className]
              fact.className = says[0] ? '' : 'won'
              fact.replaceChildren(...says.map((s) => Object.assign(document.createElement('span'), { textContent: s, className: s ? '' : 'unseen' })))
              const { height } = document.querySelector('#scene')!.getBoundingClientRect()
              fact.replaceChildren(...was)
              fact.className = name
              return height
            }, says))
          }
        }
        assert.equal(courts.size, 1, `the court changes its size at ${width}x${height} ${l}: ${[...courts]}`)
        assert.ok([...courts][0]! > height * 0.4, `little court at ${width}x${height}: ${[...courts]}`)
      }
      await page.context().close()
    })
    return `${sizes.length} sizes, 2 languages, 2 views`
  },

  async 'large letters: at 200% everything can still be read and reached'(browser) {
    const sizes = [[1280, 720], [390, 844], [320, 568]] as const
    await each(sizes.flatMap((s) => (['es', 'en'] as const).map((l) => [...s, l] as const)), 2, async ([width, height, l]) => {
      const context = await browser.newContext({ viewport: { width, height } })
      const page = await context.newPage()
      await (await context.newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } })
      await page.goto(`${HOME}?l=${l}&still&point=women-1&t=${(decided('women-1') + 0.6).toFixed(2)}`)
      await page.waitForSelector('body[data-state=ready]', { timeout: 60_000 })
      await page.evaluate(() => document.fonts.ready)
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '32px')
      for (const view of ['0', '3']) {
        await page.keyboard.press(view)
        await frames(page)
        assert.deepEqual(await wrong(page, true), [], `${width}x${height} ${l} ${view}`)
      }
      await page.click('#how')
      const cut = await page.evaluate(() => {
        const box = document.querySelector('dialog')!
        const read = document.querySelector('.read')!
        const [tall, inner] = [box.scrollHeight > box.clientHeight + 1, read.scrollHeight > read.clientHeight + 1]
        const out = [...box.querySelectorAll('h2, h3, p, li, b, dd, button, figure')].filter((e) => e.getBoundingClientRect().right > box.getBoundingClientRect().right + 1).map((e) => e.textContent!.slice(0, 30))
        if (tall && getComputedStyle(box).overflowY !== 'auto') out.push('the rest cannot be reached')
        if (inner && !tall && read.clientHeight < 120) out.push(`${read.clientHeight} pixels to read`)
        return out
      })
      assert.deepEqual(cut, [], `explanation, ${width}x${height} ${l}`)
      await context.close()
    })
    return `${sizes.length} screens, 2 languages`
  },

  async 'accessible from the stand, inside and in the explanation'(browser) {
    const { page } = await visit(browser)
    await page.addScriptTag({ content: axe }).catch(() => page.evaluate(axe))
    const broken = async (where: string) => {
      const found = await page.evaluate(() => (window as unknown as { axe: { run(): Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe.run())
      assert.deepEqual(found.violations.map((v) => `${v.id}: ${v.nodes[0]!.html}`), [], where)
    }
    await broken('stand')
    await page.keyboard.press('2')
    await frames(page)
    await broken('eyes')
    await page.click('#how')
    await broken('explanation')
    await page.setViewportSize({ width: 390, height: 700 })
    await broken('explanation on a phone')
    await page.keyboard.press('Escape')
    await frames(page)
    await broken('eyes on a phone')
    return 'no violations'
  },

  async 'less movement: starts still, cuts instead of flying, and the eyes do not turn'(browser) {
    const { page } = await visit(browser, '?l=es', { reducedMotion: 'reduce' })
    await page.waitForTimeout(300)
    assert.equal(await time(page), 0)
    await page.locator('.tag').nth(0).click()
    await frames(page, 2)
    assert.ok(!(await page.evaluate(() => document.body.classList.contains('flying'))))
    assert.equal(await text(page, 'who'), 'Los ojos del jugador 1')
    return 'still'
  },

  async 'without 3D or without the point, it says so'(browser) {
    const blind = await visit(browser, '?l=es', {}, (p) => p.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = (() => null) as never
    }))
    assert.match(await text(blind.page, 'notice'), /no puede dibujar en 3D/)
    const picture = await blind.page.evaluate(() => getComputedStyle(document.querySelector('main')!).backgroundImage.match(/"(.+)"/)![1]!)
    assert.equal((await blind.page.request.get(picture)).status(), 200)
    const lost = await visit(browser, '?l=en', {}, (p) => p.route('**/points/men-1.json', (r) => r.abort()))
    assert.match(await text(lost.page, 'notice'), /could not be loaded/)
    assert.ok(await lost.page.locator('#notice button').isVisible())
    return 'both explained'
  },
}

const { browser, close } = await open()
const only = process.argv[2]
let failed = 0
// The long ones first, two at a time.
const wanted = Object.entries(checks).filter(([name]) => !only || name.includes(only))
const long = (name: string) => Number(/nothing leaves|large letters|a press goes/.test(name))
wanted.sort(([a], [b]) => long(b) - long(a))
await each(wanted, 2, async ([name, check]) => {
  const from = performance.now()
  try {
    const said = await check(browser)
    console.log(`ok   ${name}: ${said} (${((performance.now() - from) / 1000).toFixed(1)} s)`)
  } catch (error) {
    failed++
    console.log(`FAIL ${name}\n     ${String(error).split('\n').slice(0, 14).join('\n     ')}`)
  }
})
await close()
process.exit(failed ? 1 : 0)
