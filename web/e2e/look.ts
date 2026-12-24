/** Pictures for the eye: node e2e/look.ts <folder> <width>x<height>:<query> … */
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const [folder, ...wanted] = process.argv.slice(2)
const server = await preview({ preview: { port: 5194 } })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
})
await Promise.all(
  wanted.map(async (w, i) => {
    const [size, query, clip] = w.split(':') as [string, string, string?]
    const [width, height] = size.split('x').map(Number) as [number, number]
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: clip ? 3 : 1 })
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(w, m.text().slice(0, 300)))
    page.on('pageerror', (e) => console.log(w, String(e)))
    await page.goto(`http://localhost:5194/?${query}`)
    await page.waitForSelector('[data-state=ready]', { timeout: 30_000 })
    await page.waitForTimeout(900)
    const [x, y, cw, ch] = (clip ?? `0,0,${width},${height}`).split(',').map(Number) as [number, number, number, number]
    await page.screenshot({ path: `${folder}/${i}.png`, clip: { x, y, width: cw, height: ch } })
  }),
)
await browser.close()
await server.close()
