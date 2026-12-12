import {expect,test} from '@playwright/test'

test('轻量首屏不请求高清，网络中断后可重试，切换保留选舱和已修改的构型',async({page})=>{
  const paths:string[]=[]
  page.on('request',r=>paths.push(new URL(r.url()).pathname))
  await page.route('**/detail/Wentian.glb',route=>route.abort(),{times:1})
  await page.goto('./')
  const quality=page.locator('#quality')
  const select=page.locator('#module-select')
  await expect(quality).toBeEnabled()
  expect(paths.some(path=>path.endsWith('/lite/tiangong-t.glb'))).toBeTruthy()
  expect(paths.filter(path=>path.includes('/detail/'))).toEqual([])
  const bytes=await page.evaluate(()=>[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
    .reduce((sum,entry)=>sum+(entry as PerformanceResourceTiming).transferSize,0))
  expect(bytes).toBeLessThanOrEqual(4500000)
  await select.selectOption('Wentian')
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  await page.locator('#minus').click()
  await quality.selectOption('high')
  await expect(page.locator('#quality-retry')).toBeVisible()
  await expect(page.locator('#selection-status')).toContainText('尚未连接')
  await page.locator('#quality-retry').click()
  await expect(page.locator('#quality-status')).toHaveText('高清细节已就绪')
  await expect(select).toHaveValue('Wentian')
  await expect(page.locator('#selection-status')).toContainText('尚未连接')
  await quality.selectOption('lite')
  await expect(page.locator('#quality-status')).toBeEmpty()
  await expect(select).toHaveValue('Wentian')
  expect(paths.filter(p=>p.endsWith('/detail/Wentian.glb'))).toHaveLength(2)
})

test('近看时自动载入高清，切回流畅后迟到的资源不改变画质或状态',async({page})=>{
  let release!:()=>void
  const wait=new Promise<void>(resolve=>{release=resolve})
  const path='**/detail/Wentian.glb'
  await page.route(path,async route=>{await wait;await route.continue()})
  await page.goto('./')
  await page.locator('#module-select').selectOption('Wentian')
  await page.locator('#tools').click()
  const request=page.waitForRequest(path)
  await page.locator('#inspect').click()
  await request
  await page.locator('#quality').selectOption('lite')
  const response=page.waitForResponse(path)
  release()
  await (await response).finished()
  await expect(page.locator('#quality-status')).toBeEmpty()
  await expect(page.locator('#overview')).toBeVisible()
  await expect(page.locator('#module-select')).toHaveValue('Wentian')
  await expect(page.locator('#status')).toContainText('T 字')
})
