import { expect, test, type Page } from '@playwright/test'

async function withDelayedVisitors(page: Page, exercise: (release: () => void) => Promise<void>) {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/visitors/*.glb', async route => {
    await gate
    await route.continue()
  })
  try {
    await page.goto('./')
    await exercise(release)
  } finally {
    release()
  }
}

test('飞船下载完成后保留用户随后选中的舱段', async ({ page }) => {
  await withDelayedVisitors(page, async release => {
    const ship = page.getByRole('button', { name: '神舟十四号', exact: true })
    const selection = page.locator('#module-select')
    await ship.click()
    await expect(ship).toHaveAttribute('aria-busy', 'true')
    await selection.selectOption('Wentian')
    release()
    await expect(selection.locator('option[value="Shenzhou14"]')).toBeEnabled()
    await expect(ship).toHaveAttribute('aria-busy', 'false')
    expect(await selection.inputValue()).toBe('Wentian')
  })
})

test('用户已进入天和时，迟到的飞船下载在后台完成停靠', async ({ page }) => {
  await withDelayedVisitors(page, async release => {
    const ship = page.getByRole('button', { name: '神舟十四号', exact: true })
    const room = page.locator('#room-walk')
    await ship.click()
    await expect(ship).toHaveAttribute('aria-busy', 'true')
    await page.locator('#enter').click()
    await expect(room).toBeVisible()
    release()
    await expect(ship).toHaveAttribute('aria-busy', 'false')
    await expect(ship).toHaveAttribute('aria-pressed', 'true')
    expect(await room.isVisible(), '飞船已停靠，用户应仍在天和舱内').toBe(true)
  })
})

test('两艘飞船并行加载，取消一艘后仍提示另一艘正在加载', async ({ page }) => {
  await withDelayedVisitors(page, async release => {
    const cargo = page.getByRole('button', { name: '天舟五号', exact: true })
    const crew = page.getByRole('button', { name: '神舟十四号', exact: true })
    await cargo.click()
    await crew.click()
    await crew.click()
    await expect(crew).toHaveAttribute('aria-pressed', 'false')
    await expect(cargo).toHaveAttribute('aria-busy', 'true')
    const feedback = await page.locator('#status').innerText()
    release()
    await expect(cargo).toHaveAttribute('aria-busy', 'false')
    await expect(cargo).toHaveAttribute('aria-pressed', 'true')
    expect(feedback).toMatch(/加载|载入/)
  })
})
