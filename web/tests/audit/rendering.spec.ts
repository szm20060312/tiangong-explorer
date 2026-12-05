import { expect, test } from '@playwright/test'
import { canvasSample } from './canvas'

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('#enter')).toBeEnabled()
})

test('连续缩小后整站仍在相机可见范围内', async ({ page }) => {
  const area = (await page.locator('#view').boundingBox())!
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
  expect((await canvasSample(page)).visible).toBeGreaterThan(1000)
  for (let i = 0; i < 34; i++) await page.mouse.wheel(0, 120)
  const zoomedOut = await canvasSample(page)
  expect(zoomedOut.visible, '画布内可辨认的非背景像素数量').toBeGreaterThan(0)
})

test('WebGL 上下文恢复后舱体的光照随之恢复', async ({ page }) => {
  const before = await canvasSample(page)
  expect(before.visible).toBeGreaterThan(1000)
  const restored = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#view')!
    const ext = canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')
    if (!ext) return false
    return new Promise<boolean>(resolve => {
      canvas.addEventListener('webglcontextrestored', () => resolve(true), { once: true })
      canvas.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 100), { once: true })
      ext.loseContext()
    })
  })
  test.skip(!restored, '当前 WebGL 实现不支持模拟上下文丢失')
  await expect.poll(async () => (await canvasSample(page)).meanLuminance / before.meanLuminance,
    { timeout: process.env.CI ? 60000 : 5000, message: '同一相机姿态和同一场景的舱外画面应恢复到原先亮度附近' }
  ).toBeGreaterThan(0.8)
})
