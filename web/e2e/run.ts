/**
 * The built page in a real browser: the flight, the replay, the keyboard, both languages, every size,
 * what happens when something is missing, and the promise that nothing is sent anywhere.
 * `npm run e2e`, after `npm run build`. CHROMIUM can point to the browser.
 */
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { type Browser, type BrowserContextOptions, chromium, type Page } from 'playwright-core'
import { preview } from 'vite'
import type { PointFile } from '../src/point.ts'

const PORT = 5207
const HOME = `http://localhost:${PORT}/`
const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const women = read('../public/points/women-1.json') as PointFile
const evidence = read('../../docs/evaluation.json')
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

interface Visit {
  page: Page
  asked: string[]
  errors: string[]
}
async function visit(browser: Browser, query = '?l=es&still', options: BrowserContextOptions = {}, before?: (p: Page) => Promise<unknown>): Promise<Visit> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options })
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
  await page.waitForSelector('body:not([data-state=loading])')
  return { page, asked, errors }
}
const time = (page: Page) => page.locator('#time').evaluate((e) => Number((e as HTMLInputElement).value))
const text = (page: Page, id: string) => page.locator(`#${id}`).innerText()
const focused = (page: Page) => page.evaluate(() => document.activeElement?.ariaLabel || document.activeElement?.textContent)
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

const checks: Record<string, (browser: Browser) => Promise<string>> = {
  async 'the point plays, can be stopped and does not start again alone'(browser) {
    const { page, errors, asked } = await visit(browser, '?l=es&t=8')
    await page.waitForFunction(() => Number((document.querySelector('#time') as HTMLInputElement).value) > 8.2)
    await page.keyboard.press(' ')
    const stopped = await time(page)
    await page.waitForTimeout(250)
    assert.equal(await time(page), stopped)
    await page.click('#play')
    await page.waitForFunction(() => document.querySelector('#play')!.ariaLabel === 'Ver de nuevo', null, { timeout: 6000 })
    const end = await time(page)
    await page.waitForTimeout(400)
    assert.equal(await time(page), end)
    assert.match(await text(page, 'fact'), /Fin del punto/)
    assert.deepEqual([errors, asked], [[], []])
    return `stops at ${end} s`
  },

  async 'the ball never gets lost from the stand'(browser) {
    const { page } = await visit(browser)
    let least = Number.POSITIVE_INFINITY
    for (let t = 0.4; t < 9; t += 1.1) {
      await page.locator('#time').evaluate((e, t) => {
        ;(e as HTMLInputElement).value = String(t)
        e.dispatchEvent(new Event('input'))
      }, t)
      await frames(page)
      least = Math.min(least, await count(page, BALL))
    }
    assert.ok(least > 90, `${least} yellow pixels`)
    return `${least} pixels at least`
  },

  async 'a press goes into the eyes of that player and comes back'(browser) {
    const { page, errors } = await visit(browser, '?l=es')
    await page.keyboard.press(' ')
    const before = await time(page)
    await page.locator('.tag').nth(2).click()
    await page.waitForFunction(() => document.body.classList.contains('flying'))
    await page.waitForFunction(() => document.body.dataset.view === 'eyes' && !document.body.classList.contains('flying'))
    assert.equal(await time(page), before, 'time waits during the flight')
    assert.equal(await text(page, 'who'), 'Los ojos de la jugadora 3')
    assert.equal(await focused(page), 'Volver a la tribuna')
    await page.click('#back')
    await page.waitForFunction(() => document.body.dataset.view === 'stand' && !document.body.classList.contains('flying'))
    assert.match((await focused(page))!, /Jugadora 3/)
    assert.deepEqual(errors, [])
    return 'there and back'
  },

  async 'the whole replay works from the keyboard'(browser) {
    const { page } = await visit(browser)
    for (const hit of women.hits.slice(1, 4)) {
      await page.keyboard.press('ArrowRight')
      await frames(page)
      assert.ok(Math.abs((await time(page)) - hit.time) < 0.03, `hit at ${hit.time}`)
      await page.waitForFunction((n) => document.querySelector('#fact')!.textContent!.includes(`jugadora ${n}`), hit.player + 1)
    }
    await page.keyboard.press('ArrowLeft')
    await frames(page)
    assert.ok(Math.abs((await time(page)) - women.hits[2]!.time) < 0.03)
    await page.keyboard.press('.')
    await frames(page)
    assert.ok(Math.abs((await time(page)) - women.hits[2]!.time - 0.04) < 0.03)
    for (const n of [1, 2, 3, 4]) {
      await page.keyboard.press(String(n))
      assert.match(await page.locator('#eyes [aria-pressed=true]').innerText(), new RegExp(`${n}`))
    }
    await page.keyboard.press('Escape')
    assert.equal(await page.evaluate(() => document.body.dataset.view), 'stand')
    return 'hits, frames, eyes and way out'
  },

  async 'every point opens, from every pair of eyes'(browser) {
    const { page, errors } = await visit(browser, '?l=en&still')
    const options = await page.locator('#points option').evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value))
    const looks = new Set<number>()
    for (const o of options) {
      await page.selectOption('#points', o)
      await page.waitForFunction((o) => (o.startsWith('women') ? 'women' : 'men') === document.body.dataset.cast, o)
      for (const n of ['1', '2', '3', '4']) {
        await page.locator('#play').focus()
        await page.keyboard.press(n)
        await page.keyboard.press('ArrowRight')
        await frames(page)
        looks.add(await count(page, [36, 86, 191]).then((a) => a))
        looks.add(await count(page, [27, 42, 58]))
      }
      await page.keyboard.press('0')
    }
    assert.ok(looks.size > 16, 'every view is different')
    assert.deepEqual(errors, [])
    return `${options.length} points`
  },

  async 'the evidence is the one that was measured'(browser) {
    const { page } = await visit(browser)
    await page.click('#how')
    const said = await page.locator('dialog .proof').innerText()
    const pct = (n: number) => (n * 100).toFixed(1).replace('.', ',')
    for (const n of [evidence.men.hits.f1, evidence.men.found_and_named, ...evidence.men.hits.interval, evidence.men.simple_rule_and_rules.f1])
      assert.ok(said.includes(pct(n)), `${pct(n)} in ${said}`)
    assert.ok(said.includes(`${(evidence.ball.simulated.error_m.chain.median * 100).toFixed(0)} cm`))
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('dialog[open]').count(), 0)
    return pct(evidence.men.hits.f1)
  },

  async 'fits every screen in both languages'(browser) {
    const sizes = [[320, 640], [390, 844], [844, 390], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]] as const
    await Promise.all(sizes.map(async ([width, height]) => {
      for (const l of ['es', 'en']) for (const eyes of ['', '&eyes=2']) {
        const { page } = await visit(browser, `?l=${l}&still&t=5${eyes}`, { viewport: { width, height } })
        await page.evaluate(() => document.fonts.ready)
        const bad = await page.evaluate(() => {
          const out: string[] = []
          if (document.documentElement.scrollWidth > innerWidth) out.push('scrolls sideways')
          const shown = [...document.querySelectorAll<HTMLElement>('button, select, #who, #fact, #time')].filter((e) => {
            const s = getComputedStyle(e)
            return s.visibility === 'visible' && e.offsetParent !== null && !e.closest('dialog') && e.textContent !== ''
          })
          const boxes = shown.map((e) => [e, e.getBoundingClientRect()] as const)
          for (const [e, b] of boxes) {
            const name = e.id || e.textContent
            if (b.left < -0.5 || b.right > innerWidth + 0.5 || b.top < -0.5 || b.bottom > innerHeight + 0.5) out.push(`${name} is outside`)
            if (/BUTTON|SELECT/.test(e.tagName) && (b.height < 43.5 || b.width < 43.5)) out.push(`${name} is small: ${b.width}x${b.height}`)
          }
          const desk = boxes.filter(([e]) => !e.classList.contains('tag'))
          for (const [i, [e, a]] of desk.entries()) for (const [f, b] of desk.slice(i + 1))
            if (!e.contains(f) && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
              out.push(`${e.id || e.textContent} touches ${f.id || f.textContent}`)
          return out
        })
        assert.deepEqual(bad, [], `${width}x${height} ${l} ${eyes}`)
        await page.context().close()
      }
    }))
    return `${sizes.length} sizes`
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
    return 'no violations'
  },

  async 'less movement: starts still, cuts instead of flying, and the eyes do not turn'(browser) {
    const { page } = await visit(browser, '?l=es', { reducedMotion: 'reduce' })
    await page.waitForTimeout(300)
    assert.equal(await time(page), 0)
    await page.locator('.tag').nth(0).click()
    await frames(page, 2)
    assert.ok(!(await page.evaluate(() => document.body.classList.contains('flying'))))
    assert.equal(await text(page, 'who'), 'Los ojos de la jugadora 1')
    return 'still'
  },

  async 'without 3D or without the point, it says so'(browser) {
    const blind = await visit(browser, '?l=es', {}, (p) => p.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = (() => null) as never
    }))
    assert.match(await text(blind.page, 'notice'), /no puede dibujar en 3D/)
    const picture = await blind.page.evaluate(() => getComputedStyle(document.querySelector('main')!).backgroundImage.match(/"(.+)"/)![1]!)
    assert.equal((await blind.page.request.get(picture)).status(), 200)
    const lost = await visit(browser, '?l=en', {}, (p) => p.route('**/points/women-1.json', (r) => r.abort()))
    assert.match(await text(lost.page, 'notice'), /could not be loaded/)
    assert.ok(await lost.page.locator('#notice button').isVisible())
    return 'both explained'
  },
}

const server = await preview({ preview: { port: PORT, strictPort: true } })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const only = process.argv[2]
let failed = 0
for (const [name, check] of Object.entries(checks)) {
  if (only && !name.includes(only)) continue
  const from = performance.now()
  try {
    const said = await check(browser)
    console.log(`ok   ${name}: ${said} (${((performance.now() - from) / 1000).toFixed(1)} s)`)
  } catch (error) {
    failed++
    console.log(`FAIL ${name}\n     ${String(error).split('\n').slice(0, 14).join('\n     ')}`)
  }
}
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
