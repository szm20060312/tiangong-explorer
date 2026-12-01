import { test, expect } from '@playwright/test'
import { PerspectiveCamera,Vector3 } from 'three'

test('翼片点选、环绕、历史切换和隐藏舱选择', async ({ page }) => {
  await page.goto('./')
  const menu = page.locator('#module-select')
  await expect(menu).toBeEnabled()
  const canvas = page.locator('#view')
  const box = (await canvas.boundingBox())!
  // Reference point on Wentian’s outer wing in the initial T view.
  const x = box.x + box.width / 2 + .235 * box.height
  const y = box.y + .17 * box.height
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

test('接口近景按需加载并可返回整站',async({page})=>{
  const errors:string[]=[]
  const models:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.url().endsWith('/hatch.glb')) models.push(String(r.status()))})
  await page.goto('./')
  await page.locator('#module-select').selectOption('Wentian')
  expect(models).toEqual([])
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  await page.locator('#minus').click()
  await page.locator('#minus').click()
  await page.locator('#inspect').click()
  await expect.poll(()=>models).toEqual(['200'])
  await expect(page.locator('#overview')).toBeVisible()
  await page.locator('#overview').click()
  await expect(page.locator('#overview')).toBeHidden()
  expect(errors).toEqual([])
})

test('拖动平移手柄，太阳翼随问天移动',async({page})=>{
  await page.goto('./')
  await page.locator('#module-select').selectOption('Wentian')
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  const box=(await page.locator('#view').boundingBox())!
  const aspect=box.width/box.height
  const camera=new PerspectiveCamera(42,aspect,.1,500)
  const center=new Vector3(0,14,0)
  camera.position.copy(center).addScaledVector(new Vector3(.38,.35,-1).normalize(),90/Math.min(1,aspect))
  camera.lookAt(center);camera.updateMatrixWorld()
  const root=new Vector3(-1.66,14.4,0)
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
