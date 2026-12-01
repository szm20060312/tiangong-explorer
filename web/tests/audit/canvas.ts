import type { Page } from '@playwright/test'

// Read the compositor screenshot: the WebGL drawing buffer is cleared after presentation.
export async function canvasSample(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
  const png = await page.locator('#view').screenshot({ style: '#assembly { visibility: hidden !important; }' })
  return page.evaluate(async data => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const { data: pixels, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const bg = (width * 4 + 4) * 4
    let visible = 0, luminance = 0
    for (let y = 2; y < height - 2; y++) {
      for (let x = 2; x < width - 2; x++) {
        const i = 4 * (width * y + x)
        const contrast = Math.max(Math.abs(pixels[i] - pixels[bg]), Math.abs(pixels[i+1] - pixels[bg+1]), Math.abs(pixels[i+2] - pixels[bg+2]))
        if (contrast <= 12) continue
        visible++
        luminance += 0.2126 * pixels[i] + 0.7152 * pixels[i+1] + 0.0722 * pixels[i+2]
      }
    }
    return { visible, meanLuminance: luminance / Math.max(visible, 1) }
  }, png.toString('base64'))
}
