import { expect, test, type Page } from '@playwright/test'

test.use({ reducedMotion:'no-preference' })
const choose=(p:Page,id:string)=>p.locator('[data-preset="'+id+'"]').click()
const skip=(p:Page)=>p.getByRole('button',{name:'跳过动画'}).click()
const history=(p:Page,id:string)=>p.getByLabel('历史全貌').selectOption(id)

test('手机上按序排队、去重、清空、暂停、接管和一键跳到最后构型',async({page})=>{
  await page.setViewportSize({width:360,height:740})
  await page.goto('./')
  await page.locator('#module-select').selectOption('Wentian')
  await choose(page,'inline')
  await page.locator('#motion-pause').click()
  const progress=page.locator('#motion-progress')
  const frozen=await progress.getAttribute('value')
  await expect(page.locator('#motion-note')).toContainText('模拟变换')
  await expect(page.locator('#enter')).toBeDisabled()
  await expect(page.locator('#tools')).toBeDisabled()
  await expect(page.locator('[data-craft=Shenzhou14]')).toBeDisabled()
  await choose(page,'tee')
  await choose(page,'tee')
  await expect(page.locator('#motion-route')).toContainText('待播 1')
  await page.locator('#motion-clear').click()
  await expect(page.locator('#motion-route')).toContainText('待播 0')
  await page.locator('#view').hover()
  await page.mouse.wheel(0,-120)
  await expect(page.locator('#motion-auto')).toHaveText('恢复自动镜头')
  await page.locator('#motion-auto').click()
  await expect(page.locator('#motion-auto')).toBeDisabled()
  await expect(progress).toHaveAttribute('value',frozen!)
  await page.locator('#motion-pause').click()
  await expect(progress).not.toHaveAttribute('value',frozen!)
  await choose(page,'tee')
  await choose(page,'elbow')
  await expect(page.locator('#motion-skip')).toBeInViewport({ratio:1})
  await skip(page)
  await expect(page.locator('#playback')).toBeHidden()
  await expect(page.locator('#status')).toContainText('2022-09-30')
  await expect(page.locator('#selection-status')).toContainText('问天侧')
  await expect(page.locator('#module-select option[value=Mengtian]')).toHaveJSProperty('disabled',true)
  await expect(page.locator('#enter')).toBeEnabled()
})

test('完整播放两个目标，最终画面、选舱、舱门与跳过相同',async({page})=>{
  test.slow()
  // The player caps progress at 120 ms per display frame. SwiftShader
  // must still render ~300 full frames even with an accelerated clock.
  const softwareCI=!!process.env.CI && process.platform!=='win32'
  if(softwareCI)test.setTimeout(45*60_000)
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  // Advance virtual display time. WebGL still draws each sampled frame.
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype
    const clear=gl.clear
    gl.clear=function(mask:number){
      const c=this.canvas as HTMLCanvasElement
      if(c.id==='view')c.dataset.draws=String(Number(c.dataset.draws||0)+1)
      clear.call(this,mask)
    }
    const raf=window.requestAnimationFrame.bind(window)
    const origin=performance.now()
    window.requestAnimationFrame=fn=>raf(t=>fn(origin+18*(t-origin)))
  })
  await page.goto('./')
  await page.locator('#module-select').selectOption('Wentian')
  await page.locator('#enter').click()
  await expect(page.locator('#room-walk')).toBeVisible()
  await page.locator('#door-own').click()
  await choose(page,'inline')
  await expect(page.locator('#room-panel')).toBeHidden()
  await skip(page)
  const play=async()=>{
    await choose(page,'elbow')
    await choose(page,'tee')
  }
  // Sample displayed changes, not just the final scene. Even on slow
  // frames all three dockings must show contact before capture.
  const phases=await page.evaluateHandle(()=>{
    const emitted:string[]=[]
    const title=document.querySelector('#motion-title')!
    const observer=new MutationObserver(()=>{
      if(/ · (对接环接触|对接环捕获|缓冲|收拢|锁紧)$/.test(title.textContent!))emitted.push(title.textContent!)
    })
    observer.observe(title,{childList:true})
    return {emitted,observer}
  })
  await play()
  await expect(page.locator('#motion-route')).toContainText('目标 L 字')
  await expect(page.locator('#motion-route')).toContainText('目标 T 字',{timeout:softwareCI?15*60_000:120000})
  await expect(page.locator('#playback')).toBeHidden({timeout:softwareCI?25*60_000:120000})
  expect(await phases.evaluate(({emitted,observer})=>{
    observer.disconnect()
    return emitted
  })).toEqual(['问天','梦天','梦天'].flatMap(lab=>
    ['对接环接触','对接环捕获','缓冲','收拢','锁紧'].map(stage=>lab+'实验舱 · '+stage)))
  await phases.dispose()
  const view=page.locator('#view')
  const settledView=async()=>{
    await expect(page.locator('#playback')).toBeHidden()
    await expect(page.locator('[data-preset="tee"]')).toHaveAttribute('aria-pressed','true')
    await expect(page.locator('#selection-status')).toContainText('问天侧')
    await page.mouse.move(1,1)
    // Skip commits the selection in a click handler. The next frame and
    // ResizeObserver can both redraw the canvas after the controls reflow.
    const idle=await view.evaluate(async c=>{
      await document.fonts.ready
      for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)
      const before=c.dataset.draws
      for(let i=0;i<12;i++)await new Promise(requestAnimationFrame)
      return Number(before)>0 && before===c.dataset.draws
    })
    expect(idle).toBe(true)
    return view.screenshot({animations:'disabled'})
  }
  const result=await settledView()
  await choose(page,'inline')
  await skip(page)
  await play()
  await skip(page)
  expect((await settledView()).equals(result)).toBe(true)
  await page.locator('#enter').click()
  await expect(page.locator('#door-own')).toHaveAttribute('aria-pressed','false')
  expect(errors).toEqual([])
})

test('自由拼装路径受阻时说明原因并淡切，结束后可继续装配',async({page})=>{
  await page.goto('./')
  await page.locator('#module-select').selectOption('Mengtian')
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  await page.locator('#minus').click()
  await choose(page,'tee')
  await expect(page.locator('#motion-title')).toContainText('未找到安全路径')
  await expect(page.locator('#playback')).toBeHidden()
  await expect(page.locator('#selection-status')).toContainText('梦天侧')
  await expect(page.locator('#detach')).toBeEnabled()
  await expect(page.locator('#motion-summary')).toContainText('安全路径')
})

test('下载中跳过只等最后目标；过期的神舟十五号不能覆盖三舱两船',async({page})=>{
  let resume!:()=>void
  const gate=new Promise<void>(r=>{resume=r})
  await page.route('**/tiangong-shenzhou-forward.glb',async r=>{await gate;await r.continue()})
  await page.goto('./')
  await history(page,'afterArrival')
  await history(page,'beforeArrival')
  await skip(page)
  await expect(page.locator('#status')).toContainText('三舱两船')
  const response=page.waitForResponse('**/tiangong-shenzhou-forward.glb')
  resume()
  await (await response).finished()
  await expect(page.locator('#playback')).toBeHidden()
  await expect(page.locator('#history-layout')).toHaveValue('beforeArrival')
  await expect(page.locator('[data-craft=Shenzhou15]')).toHaveAttribute('aria-pressed','false')
})

test('跳过后资源失败，保留上次完成的构型并支持直接重试',async({page})=>{
  await page.route('**/tiangong-shenzhou-forward.glb',r=>r.abort(),{times:1})
  await page.goto('./')
  await choose(page,'elbow')
  await history(page,'afterArrival')
  await skip(page)
  await expect(page.locator('#status')).toContainText('加载失败')
  await expect(page.locator('[value=tee]')).toHaveAttribute('aria-pressed','true')
  await page.locator('#motion-retry').click()
  await expect(page.locator('#status')).toContainText('三舱三船')
  await expect(page.locator('#playback')).toBeHidden()
})

test('开启减少动态效果可结束播放，保留日期、模拟标注及步骤摘要',async({page})=>{
  await page.goto('./')
  await choose(page,'inline')
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(page.locator('#playback')).toBeHidden()
  await expect(page.locator('#motion-summary')).toContainText('模拟变换')
  await choose(page,'tee')
  await page.locator('#motion-summary summary').click()
  await expect(page.locator('#motion-summary li')).toHaveCount(3)
  await expect(page.locator('#motion-summary')).toContainText('2022-11-01 · 梦天实验舱对接前向端口')
})
