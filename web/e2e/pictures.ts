/** The picture for links and the ones of the README. `npm run pictures`, after `npm run build`. */
import { HOME, open } from './open.ts'

const shots = [
  { to: 'public/share.png', query: 'l=es&point=men-1&t=3.42&eyes=1', width: 1200, height: 630, bare: true },
  { to: '../docs/img/stand.png', query: 'l=en&point=women-1&t=13.82', width: 1280, height: 800, bare: false },
  { to: '../docs/img/eyes.png', query: 'l=en&point=women-1&t=13.82&eyes=4', width: 1280, height: 800, bare: false },
]
const { browser, close } = await open()
try {
  for (const { to, query, width, height, bare } of shots) {
    const page = await browser.newPage({ viewport: { width, height } })
    await page.goto(`${HOME}?still&${query}`)
    await page.waitForSelector('[data-state=ready]', { timeout: 60_000 })
    await page.evaluate(() => document.fonts.ready)
    // Only the scene: the words go in the link itself. The court takes the room that the desk leaves.
    if (bare) await page.evaluate(() => ['#desk', 'header'].forEach((q) => (document.querySelector<HTMLElement>(q)!.style.display = 'none')))
    await page.mouse.move(2, 2)
    await page.waitForTimeout(600)
    await page.screenshot({ path: to })
    await page.close()
  }
} finally {
  await close()
}
