/** Pictures of the flight into the eyes: node e2e/flight.ts <folder> <player> <seconds> [<point>] */
import { HOME, open } from './open.ts'

const [folder, player, start, point = 'men-1'] = process.argv.slice(2) as [string, string, string, string?]
const { browser, close } = await open()
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } })
  await page.goto(`${HOME}?l=es&point=${point}&t=${start}`)
  await page.waitForSelector('[data-state=ready]', { timeout: 60_000 })
  await page.keyboard.press(' ')
  await page.locator('.tag').nth(Number(player) - 1).dispatchEvent('click')
  for (let i = 0; i < 6; i++) await page.screenshot({ path: `${folder}/f${i}.png` })
} finally {
  await close()
}
