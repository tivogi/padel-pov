/** The picture for links and the ones of the README. `npm run pictures`, after `npm run build`. */
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const PORT = 5197
const server = await preview({ preview: { port: PORT, strictPort: true } })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : [],
})
const shots = [
  { to: 'public/share.png', query: 'l=es&t=5.2&eyes=2', width: 1200, height: 630, bare: true },
  { to: '../docs/img/stand.png', query: 'l=en&t=1.9', width: 1280, height: 800, bare: false },
  { to: '../docs/img/eyes.png', query: 'l=en&t=5.2&eyes=2', width: 1280, height: 800, bare: false },
]
for (const { to, query, width, height, bare } of shots) {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.goto(`http://localhost:${PORT}/?still&${query}`)
  await page.waitForSelector('[data-state=ready]')
  await page.evaluate(() => document.fonts.ready)
  await page.locator('#play').focus()
  if (bare) {
    // Only the scene: the words go in the link itself.
    await page.evaluate(() => {
      for (const id of ['desk']) document.getElementById(id)!.style.display = 'none'
      document.querySelector('header')!.style.display = 'none'
      dispatchEvent(new Event('resize'))
    })
  }
  await page.mouse.move(2, 2)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.waitForTimeout(400)
  await page.screenshot({ path: to })
  await page.close()
}
await browser.close()
await server.close()
