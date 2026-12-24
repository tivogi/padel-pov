/** Pictures for the eye: node e2e/look.ts <folder> <name>:<width>x<height>:<query>[:<what to press, or "how">[:<x,y,w,h>]] … */
import { each, HOME, open } from './open.ts'

const [folder, ...wanted] = process.argv.slice(2)
const { browser, close } = await open()
try {
  await each(wanted, 3, async (w) => {
    const [name, size, query, press, clip] = w.split(':') as [string, string, string, string?, string?]
    const [width, height] = size.split('x').map(Number) as [number, number]
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: clip ? 2 : 1 })
    const page = await context.newPage()
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text()) && console.log(w, m.text().slice(0, 300)))
    page.on('pageerror', (e) => console.log(w, String(e)))
    await page.goto(`${HOME}?still&${query}`)
    await page.waitForSelector('body:not([data-state=loading])', { timeout: 60_000 })
    await page.waitForTimeout(500)
    if (press === 'how') await page.click('#how')
    else if (press) await page.keyboard.press(press)
    await page.waitForTimeout(400)
    const [x, y, cw, ch] = (clip ?? `0,0,${width},${height}`).split(',').map(Number) as [number, number, number, number]
    await page.screenshot({ path: `${folder}/${name}.png`, clip: { x, y, width: cw, height: ch } })
    await context.close()
  })
} finally {
  await close()
}
