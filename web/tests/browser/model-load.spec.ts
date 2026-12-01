import { expect, test } from '@playwright/test'

test('三舱模型首次下载失败后重新加载，恢复 T 字构型', async ({ page }) => {
  await page.route('**/tiangong-t.glb', route => route.abort(), { times: 1 })
  await page.goto('./')
  await expect(page.locator('#status')).toContainText('加载失败')
  await expect(page.locator('#enter')).toBeDisabled()

  await page.getByRole('button', { name: '重新加载' }).click()
  await expect(page.locator('#status')).toContainText('2022-11-03')
  await expect(page.locator('#enter')).toBeEnabled()
  await expect(page.getByRole('button', { name: '重新加载' })).toHaveCount(0)
})
