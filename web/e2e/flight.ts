/** Pictures of the flight: node e2e/flight.ts <folder> <player> <seconds> */
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const [folder, player, start] = process.argv.slice(2) as [string, string, string]
const server = await preview({ preview: { port: 5195 } })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1200, height: 750 } })
await page.goto(`http://localhost:5195/?l=es&t=${start}`)
await page.waitForSelector('[data-state=ready]')
await page.waitForTimeout(400)
await page.locator('.tag').nth(Number(player) - 1).dispatchEvent('click')
for (let i = 0; i < 6; i++) await page.screenshot({ path: `${folder}/f${i}.png` })
console.log(await page.evaluate(() => new Promise((done) => {
  let n = 0
  const from = performance.now()
  const count = () => (++n < 120 ? requestAnimationFrame(count) : done(`${(120000 / (performance.now() - from)).toFixed(0)} frames per second`))
  requestAnimationFrame(count)
})))
await browser.close()
await server.close()
