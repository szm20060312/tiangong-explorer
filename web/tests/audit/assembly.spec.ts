import { expect, test } from '@playwright/test'
import { canvasSample } from './canvas'

test('切到没有近看目标的历史构型后仍能看到空间站', async ({ page }) => {
  await page.setViewportSize({width:1400, height:950})
  await page.goto('./')
  await page.locator('#module-select').selectOption('Mengtian')
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  for (let step = 0; step < 7; step++) await page.locator('#plus').click()
  await page.locator('#inspect').click()
  expect((await canvasSample(page)).visible).toBeGreaterThan(1000)
  await page.getByRole('button', {name:'一字', exact:true}).click()
  await expect(page.locator('#status')).toContainText('一字')
  await expect(page.locator('#module-select')).toHaveValue('')
  expect((await canvasSample(page)).visible).toBeGreaterThan(1000)
})
