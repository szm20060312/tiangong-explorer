import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Camera, Mesh, Scene } from 'three'

async function observeInterior(page: Page) {
  // Observe through Three.js's devtools event without changing the renderer,
  // camera, door meshes or movement implementation.
  await page.addInitScript(() => {
    const scenes: Scene[] = []
    const devtools = new EventTarget()
    devtools.addEventListener('observe', event => {
      const object = (event as CustomEvent).detail
      if (object.isScene) scenes.push(object)
    })
    Object.assign(window, {
      __THREE_DEVTOOLS__: devtools,
      readRoomCamera: () => {
        const camera = scenes.flatMap(s => s.children).find(o => (o as Camera).isCamera)
        return camera?.position.toArray()
      },
      readWentianSideLid: () => {
        const stage = scenes.find(s => s.children.some(o => (o as Camera).isCamera))
        const tianhe = stage?.children.find(room => room.getObjectByName('Tianhe_panel'))
        let state: unknown = null
        tianhe?.traverse(object => {
          const mesh = object as Mesh
          if (mesh.geometry?.type === 'CircleGeometry' && mesh.parent!.position.x < -1) {
            state = {visible: mesh.visible && mesh.parent!.visible, matrix: mesh.matrixWorld.toArray()}
          }
        })
        return state
      },
    })
  })
}

test('天和前向口关闭时，相机在舱门旁也不能穿出端壁', async ({ page }) => {
  await observeInterior(page)
  const coord = (axis: number) => page.evaluate(i =>
    (window as unknown as {readRoomCamera(): number[]}).readRoomCamera()[i], axis)
  const poses = JSON.parse(readFileSync(new URL('../../public/tiangong/presets.json', import.meta.url),'utf8'))
  const endWall = -poses.inline.Wentian.translation[1]
  await page.goto('./')
  await page.locator('#enter').click()
  await page.locator('#room-port').selectOption('Tianhe/forward')
  await page.locator('#approach').click()
  await expect(page.locator('#cross')).toBeDisabled()
  // Keyboard activation of the movement buttons makes finite moves regardless
  // of frame rate. Start beside the door opening, still inside the cabin.
  for (let i=0;i<7;i++) await page.getByRole('button',{name:'右移',exact:true}).press('Enter')
  expect(await coord(0)).toBeGreaterThan(1.25)
  for (let i=0;i<7;i++) await page.getByRole('button',{name:'前进',exact:true}).press('Enter')
  await expect(page.locator('#room-name')).toContainText('天和')
  expect(await coord(2)).toBeGreaterThanOrEqual(endWall - .005)
})

test('异步打开问天后切换到关闭的梦天口，舱门提示须与当前选择一致', async ({ page }) => {
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  await page.route('**/interior/Wentian.glb', async route => {
    await hold
    await route.continue()
  })
  await page.goto('./')
  await page.locator('#enter').click()
  await page.locator('#door-own').click()
  const started = page.waitForRequest(request => request.url().endsWith('/interior/Wentian.glb'))
  await page.locator('#door-peer').click()
  await started
  await page.locator('#room-port').selectOption('Tianhe/mengtianSide')
  const response = page.waitForResponse(result => result.url().endsWith('/interior/Wentian.glb'))
  release()
  await (await response).finished()
  // Confirm the parser and door callback have finished, then inspect the
  // other port. This also exercises changing between open and closed pairs.
  await page.locator('#room-port').selectOption('Tianhe/wentianSide')
  await expect(page.locator('#cross')).toBeEnabled()
  await page.locator('#room-port').selectOption('Tianhe/mengtianSide')
  await expect(page.locator('#door-own')).toHaveAttribute('aria-pressed','false')
  await expect(page.locator('#door-peer')).toHaveAttribute('aria-pressed','false')
  await expect(page.locator('#cross')).toBeDisabled()
  expect(await page.locator('#room-status').innerText()).not.toContain('可以穿舱')
})

test('清除参观选择后收起上一个设施的说明和来源', async ({ page }) => {
  await page.goto('./')
  await page.locator('#enter').click()
  const observation = page.locator('#observation')
  await observation.selectOption({label:'工作台'})
  await expect(page.locator('#room-source')).toBeVisible()
  const note = await page.locator('#room-status').innerText()
  await observation.selectOption('')
  expect.soft(await page.locator('#room-source').isHidden()).toBe(true)
  expect(await page.locator('#room-status').innerText()).not.toBe(note)
})

test('从问天退出后重新载入天和失败，面板不应仍标为问天', async ({ page }) => {
  await page.goto('./')
  await page.locator('#enter').click()
  await page.locator('#door-own').click()
  await page.locator('#door-peer').click()
  await page.locator('#cross').click()
  await expect(page.locator('#room-name')).toContainText('问天')
  await page.locator('#exit').click()
  await page.route('**/interior/Tianhe.glb', route => route.abort())
  await page.locator('#enter').click()
  await expect(page.locator('#room-status')).toContainText('内景加载失败')
  expect(await page.locator('#room-name').innerText()).not.toContain('问天')
})

test('单开本侧舱门时本侧门盖先打开，对侧未开仍不能穿舱', async ({ page }) => {
  await observeInterior(page)
  await page.goto('./')
  await page.locator('#enter').click()
  await page.locator('#approach').click()
  const lid = () => page.evaluate(() =>
    (window as unknown as {readWentianSideLid(): unknown}).readWentianSideLid())
  const closed = await lid()
  expect(closed).toMatchObject({visible:true})
  await page.locator('#door-own').click()
  await expect(page.locator('#door-own')).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('#door-peer')).toHaveAttribute('aria-pressed','false')
  await expect(page.locator('#cross')).toBeDisabled()
  await expect.poll(lid,{timeout:1600}).not.toEqual(closed)
})
