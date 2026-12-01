import { test, expect } from '@playwright/test'
import { Box3, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { readFileSync } from 'node:fs'
import { part, readAsset } from '../../scripts/asset-geometry.ts'

function overviewCamera(width: number, height: number) {
  const aspect = width / height
  const camera = new PerspectiveCamera(42, aspect, .1, 500)
  const target = new Vector3(0, 14, 0)
  camera.position.copy(target).addScaledVector(new Vector3(.38,.35,-1).normalize(),90/Math.min(1,aspect))
  camera.lookAt(target)
  camera.updateMatrixWorld()
  return camera
}

test('翼片点选、环绕、历史切换和隐藏舱选择', async ({ page }) => {
  await page.goto('./')
  const menu = page.locator('#module-select')
  await expect(menu).toBeEnabled()
  const canvas = page.locator('#view')
  const box = (await canvas.boundingBox())!
  const camera = overviewCamera(box.width, box.height)
  const station = await readAsset('tiangong-t.glb')
  const wing = part(station, 'Part_wentian_arrays')
  const bounds = new Box3().setFromObject(wing, true)
  const aim = bounds.getCenter(new Vector3())
  aim.x -= .25 * (bounds.max.x - bounds.min.x)
  aim.y += .3 * (bounds.max.y - bounds.min.y)
  const ray = new Raycaster(camera.position, aim.sub(camera.position).normalize())
  const [wingHit] = ray.intersectObject(wing)
  expect(wingHit, 'screen target intersects the actual solar array').toBeDefined()
  const hit = wingHit.point.project(camera)
  const x = box.x + (hit.x + 1) * box.width / 2
  const y = box.y + (1 - hit.y) * box.height / 2
  await page.mouse.click(x, y)
  await expect(menu).toHaveValue('Wentian')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 75, y + 25, { steps: 8 })
  await page.mouse.up()
  await expect(menu).toHaveValue('Wentian')
  await page.getByRole('button', {name:'一字', exact:true}).click()
  await expect(page.locator('#selection-status')).toContainText('前向')
  await page.getByRole('button', {name:'T 字', exact:true}).click()
  await menu.selectOption('Mengtian')
  await page.getByRole('button', {name:'L 字', exact:true}).click()
  await expect(menu).toHaveValue('')
  await expect(page.locator('#status')).toContainText('2022-09-30')
})

for (const width of [1080,390]) test('分离、换口、取消预览、确认与复位 '+width, async ({page})=>{
  await page.setViewportSize({width,height:780})
  await page.goto('./')
  await page.locator('#module-select').selectOption('Wentian')
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  await expect(page.locator('#selection-status')).toContainText('尚未连接')
  await expect(page.locator('#status')).toHaveText('自由拼装')
  await page.locator('#minus').click()
  await page.locator('#target-port').selectOption('Tianhe/mengtianSide')
  await page.locator('#preview').click()
  await expect(page.locator('#operation')).toContainText('占用')
  await page.locator('#target-port').selectOption('Tianhe/forward')
  await page.locator('#preview').click()
  await expect(page.locator('#confirm')).toBeEnabled()
  await page.locator('#cancel').click()
  await expect(page.locator('#confirm')).toBeDisabled()
  await page.locator('#preview').click()
  await page.locator('#confirm').click()
  await expect(page.locator('#selection-status')).toContainText('前向端口')
  await page.getByRole('button',{name:'T 字',exact:true}).click()
  await expect(page.locator('#selection-status')).toContainText('问天侧停泊口')
})

test('触控点选、取出缺席舱及键盘取消待接姿态', async ({browser})=>{
  const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}})
  try {
    const page=await context.newPage()
    await page.goto(process.env.TEST_SITE_URL || 'http://127.0.0.1:5185/')
    await page.getByRole('button',{name:'一字',exact:true}).tap()
    await page.locator('#tools').tap()
    await page.locator('#take-out').tap()
    await page.locator('#module-select').selectOption('Mengtian')
    await expect(page.locator('#selection-status')).toContainText('尚未连接')
    await page.locator('#target-port').selectOption('Tianhe/mengtianSide')
    await page.locator('#preview').tap()
    await expect(page.locator('#confirm')).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(page.locator('#confirm')).toBeDisabled()
    await page.locator('#preview').tap()
    await page.locator('#confirm').tap()
    await expect(page.locator('#selection-status')).toContainText('梦天侧停泊口')
  } finally {await context.close()}
})

test('近看原作对接环并返回整站视野',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('./')
  await page.locator('#module-select').selectOption('Wentian')
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  await page.locator('#minus').click()
  await page.locator('#minus').click()
  const wide = await page.locator('#view').screenshot()
  await page.locator('#inspect').click()
  await expect(page.locator('#overview')).toBeVisible()
  await expect(page.locator('#operation')).toContainText('原作对接环')
  const close = await page.locator('#view').screenshot()
  expect(close.equals(wide)).toBe(false)
  await page.locator('#overview').click()
  await expect(page.locator('#overview')).toBeHidden()
  const restored = await page.locator('#view').screenshot()
  expect(restored.equals(close)).toBe(false)
  expect(errors).toEqual([])
})

test('拖动平移手柄，太阳翼随问天移动',async({page})=>{
  await page.goto('./')
  await page.locator('#module-select').selectOption('Wentian')
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  const box=(await page.locator('#view').boundingBox())!
  const camera = overviewCamera(box.width, box.height)
  const poses = JSON.parse(readFileSync(new URL('../../public/tiangong/presets.json', import.meta.url), 'utf8'))
  const root = new Vector3().fromArray(poses.tee.Wentian.translation)
  const size=root.distanceTo(camera.position)*1.9*Math.tan(21*Math.PI/180)*.65/4
  const point=root.clone().add(new Vector3(size*.48,0,0)).project(camera)
  const x=box.x+(point.x+1)*box.width/2, y=box.y+(1-point.y)*box.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x-60,y,{steps:8})
  await page.mouse.up()
  await expect(page.locator('#operation')).toHaveText('已移动游离组合')
  await expect(page.locator('#module-select')).toHaveValue('Wentian')
  await page.locator('#rotate').click()
  await expect(page.locator('#operation')).toHaveText('已移动或转动游离组合')
})
