/**
 * The built page served here, and a browser to look at it. It draws with the processor, so it is the same in every
 * computer and never puts the graphics card to work: that has to be asked for, with GPU=1.
 * CHROMIUM can point to the browser, DIST to another build and PORT to another port.
 */
import { chromium } from 'playwright-core'
import { preview } from 'vite'

export const PORT = Number(process.env.PORT ?? 5207)
export const HOME = `http://localhost:${PORT}/`

export async function open() {
  const server = await preview({ build: { outDir: process.env.DIST ?? 'dist' }, preview: { port: PORT, strictPort: true } })
  const card = process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : []
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
    args: process.env.GPU === '1' ? card : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
  return {
    browser,
    async close() {
      await browser.close()
      await server.close()
    },
  }
}

/** A few at a time: each page is a whole court drawn by the processor. */
export async function each<T>(all: readonly T[], atOnce: number, work: (one: T, i: number) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (next < all.length) {
      const i = next++
      await work(all[i]!, i)
    }
  }))
}
