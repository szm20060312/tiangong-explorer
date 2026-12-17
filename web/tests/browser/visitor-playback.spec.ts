import { expect, test, type Page } from '@playwright/test'
import {softwareCI} from '../support/renderer.ts'

test.use({reducedMotion:'no-preference',viewport:{width:820,height:640}})
const flightTimeout=softwareCI?10*60_000:30_000
const ship=(p:Page,id:string)=>p.locator('[data-craft="'+id+'"]')
const skip=(p:Page)=>p.getByRole('button',{name:'跳过动画'}).click()
const panel=(p:Page)=>p.locator('#playback')
const selection=(p:Page)=>p.locator('#module-select')
const viewMatrix=(p:Page)=>p.locator('#view').evaluate(async canvas=>{
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  const gl=(canvas as HTMLCanvasElement).getContext('webgl2')!
  const program=gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram
  return Array.from(gl.getUniform(program,gl.getUniformLocation(program,'viewMatrix')!) as Float32Array)
})

async function holdDownload(page:Page,file:string){
  let release!:()=>void
  const gate=new Promise<void>(r=>{release=r})
  await page.route('**/visitors/'+file,async route=>{await gate;await route.continue()},{times:1})
  return release
}

test.beforeEach(async({page})=>{
  // Keep real rendered frames and cap each advance at the player's usual limit.
  await page.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window),origin=performance.now()
    window.requestAnimationFrame=fn=>raf(t=>fn(origin+18*(t-origin)))
  })
})

test('三艘飞船的六段按钮动画逐段播放，完整、跳过和减少动态效果的构型一致',async({page},info)=>{
  test.setTimeout(softwareCI?65*60_000:120_000)
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  // Render all six flights on the CPU using Lite. Parallel downloads,
  // queues and HD asset tests keep the default profile.
  await page.goto(softwareCI?'./?quality=lite':'./')
  const probe=await page.evaluateHandle(()=>{
    const log={phases:[] as string[],hold:''}
    const title=document.querySelector('#motion-title')!
    new MutationObserver(()=>{
      const phase=title.textContent!
      log.phases.push(phase)
      if(phase===log.hold)document.querySelector<HTMLButtonElement>('#motion-pause')!.click()
    }).observe(title,{childList:true})
    return log
  })
  const visitors=[
    ['Shenzhou14','神舟十四号','径向'],['Tianzhou5','天舟五号','后向'],['Shenzhou15','神舟十五号','前向'],
  ] as const
  const readState=()=>page.evaluate(()=>({
    ships:[...document.querySelectorAll('[data-craft]')].map(b=>b.getAttribute('aria-pressed')),
    present:[...document.querySelectorAll<HTMLOptionElement>('#module-select option:enabled')].map(o=>o.value),
    selected:document.querySelector<HTMLSelectElement>('#module-select')!.value,
    ports:['nadir','aft','forward'].map(port=>document.querySelector('#own-port option[value="Tianhe/'+port+'"],#target-port option[value="Tianhe/'+port+'"]')!.textContent),
    status:document.querySelector('#status')!.textContent,
  }))
  const reference:Awaited<ReturnType<typeof readState>>[]=[]
  for(const mode of ['play','skip','reduce']){
    if(mode==='reduce')await page.emulateMedia({reducedMotion:'reduce'})
    const docked=new Set<string>()
    let selected=''
    for(const [i,[id,name,port]] of [...visitors,...visitors].entries()){
      const arriving=i<visitors.length
      const hold=name+' · '+(arriving?'缓冲':'释放捕获')
      await probe.evaluate((p,hold)=>{p.hold=hold;p.phases.length=0},mode==='play'?hold:'')
      await ship(page,id).click()
      if(mode==='play'){
        const pause=page.locator('#motion-pause')
        await expect(pause).toHaveText('继续',{timeout:flightTimeout})
        await expect(page.locator('#motion-title')).toHaveText(hold)
        const progress=await page.locator('#motion-progress').getAttribute('value')
        await page.locator('#view').screenshot({path:info.outputPath(id+'-'+(arriving?'arrive':'depart')+'.png')})
        if(i===0){
          await page.locator('#view').hover()
          await page.mouse.wheel(0,-80)
          await page.getByRole('button',{name:'恢复自动镜头'}).click()
        }
        await expect(page.locator('#motion-progress')).toHaveAttribute('value',progress!)
        await pause.click()
      }else if(mode==='skip'){
        await expect(page.locator('#motion-route')).toContainText(name)
        await skip(page)
      }
      await expect(ship(page,id)).toHaveAttribute('aria-busy','false')
      await expect(panel(page)).toBeHidden({timeout:flightTimeout})
      const phases=await probe.evaluate(p=>p.phases.filter(s=>s.includes(' · ')))
      if(mode==='play'){
        expect(phases).toEqual((arriving
          ? ['接近'+port+'端口','减速对准','对接环接触','对接环捕获','缓冲','收拢','锁紧','对接完成']
          : ['对接环解锁','伸出对接环','释放捕获','沿端口轴线撤离']).map(s=>name+' · '+s))
      }else if(mode==='reduce'){
        expect(phases).toEqual([])
        await expect(page.locator('#motion-summary')).toContainText(name+(arriving?'对接':'撤离')+port+'端口')
      }
      const state=await readState()
      if(arriving){docked.add(id);selected=id}
      else {docked.delete(id);if(selected===id)selected=''}
      expect(state.ships).toEqual(visitors.map(([shipId])=>String(docked.has(shipId))))
      expect(state.ports).toEqual(visitors.map(([shipId,shipName,side])=>
        '天和核心舱 · '+side+'端口'+(docked.has(shipId)?'（'+shipName+'占用）':'')))
      expect(state.selected).toBe(selected)
      if(mode==='play')reference.push(state)
      else expect(state).toEqual(reference[i])
    }
  }
  expect(errors).toEqual([])
})

for(const jump of [false,true])test('并行载入后'+(jump?'跳过队列':'接续播放')+'，保留两艘船和最后点选的船',async({page})=>{
  test.setTimeout(flightTimeout+120_000)
  const cargoReady=await holdDownload(page,'tiangong-tianzhou.glb')
  await page.goto('./')
  await ship(page,'Tianzhou5').click()
  await ship(page,'Shenzhou15').click()
  await page.locator('#motion-pause').click()
  await expect(page.locator('#motion-route')).toContainText('目标 神舟十五号对接 · 待播 0')
  await expect(ship(page,'Tianzhou5')).toBeEnabled()
  cargoReady()
  await expect(page.locator('#motion-route')).toContainText('待播 1 · 最后 天舟五号对接')
  if(!jump){
    await page.locator('#motion-pause').click()
    await expect(page.locator('#motion-route')).toContainText('目标 天舟五号对接 · 待播 0',{timeout:flightTimeout})
    await expect(page.locator('#motion-title')).toContainText('天舟五号')
    await expect(selection(page).locator('[value=Shenzhou15]')).toHaveJSProperty('disabled',false)
    await expect(selection(page).locator('[value=Tianzhou5]')).toHaveJSProperty('disabled',true)
  }
  await skip(page)
  await expect(page.locator('#status')).toContainText('2 艘来访飞船')
  await expect(selection(page)).toHaveValue('Shenzhou15')
  for(const id of ['Shenzhou15','Tianzhou5'])await expect(ship(page,id)).toHaveAttribute('aria-pressed','true')

  // The assembly tool still detaches immediately. Toggling a loose ship
  // puts it away without replaying a release from the original port.
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  await expect(page.locator('#selection-status')).toContainText('尚未连接')
  await ship(page,'Shenzhou15').click()
  await expect(panel(page)).toBeHidden()
  await expect(page.locator('#status')).toContainText('1 艘来访飞船')
  await expect(ship(page,'Tianzhou5')).toHaveAttribute('aria-pressed','true')
  if(!jump){
    await page.locator('[data-preset=inline]').click()
    await skip(page)
    await ship(page,'Shenzhou15').click()
    await expect(page.locator('#status')).toContainText('问天实验舱占用')
    await expect(panel(page)).toBeHidden()
    await expect(ship(page,'Shenzhou15')).toHaveAttribute('aria-pressed','false')
    await expect(page.locator('[data-preset=inline]')).toHaveAttribute('aria-pressed','true')
  }
})

test('播放一艘时仍可取消另一艘的下载，过期回调不会再次排队',async({page})=>{
  const cargoReady=await holdDownload(page,'tiangong-tianzhou.glb')
  await page.setViewportSize({width:360,height:740})
  await page.goto('./')
  await ship(page,'Tianzhou5').click()
  await ship(page,'Shenzhou15').click()
  await page.locator('#motion-pause').click()
  await expect(ship(page,'Tianzhou5')).toBeInViewport({ratio:1})
  await expect(page.locator('#motion-skip')).toBeInViewport({ratio:1})
  await ship(page,'Tianzhou5').click()
  const downloaded=page.waitForResponse('**/tiangong-tianzhou.glb')
  cargoReady()
  await (await downloaded).finished()
  await skip(page)
  await expect(ship(page,'Tianzhou5')).toHaveAttribute('aria-pressed','false')
  await expect(page.locator('#status')).toContainText('1 艘来访飞船')
})

test('飞船下载失败可重试，随后改选的舱段和舱内视角都得以保留',async({page})=>{
  await page.route('**/tiangong-tianzhou.glb',r=>r.abort(),{times:1})
  await page.goto('./')
  await ship(page,'Tianzhou5').click()
  await expect(page.locator('#status')).toContainText('天舟五号加载失败，可再点船名重试')
  await expect(ship(page,'Tianzhou5')).toHaveAttribute('aria-pressed','false')
  const cargoReady=await holdDownload(page,'tiangong-tianzhou.glb')
  await ship(page,'Tianzhou5').click()
  await selection(page).selectOption('Wentian')
  await page.locator('#camera-focus').click()
  const before=await viewMatrix(page)
  cargoReady()
  await expect(page.locator('#motion-auto')).toHaveText('恢复自动镜头')
  await page.locator('#motion-pause').click()
  const pausedView=await viewMatrix(page)
  pausedView.forEach((x,i)=>expect(x).toBeCloseTo(before[i],5))
  await skip(page)
  await expect(selection(page)).toHaveValue('Wentian')
  await expect(ship(page,'Tianzhou5')).toHaveAttribute('aria-pressed','true')
  const crewReady=await holdDownload(page,'tiangong-shenzhou-forward.glb')
  await ship(page,'Shenzhou15').click()
  await page.locator('#enter').click()
  await expect(page.locator('#room-walk')).toBeVisible()
  crewReady()
  await expect(ship(page,'Shenzhou15')).toHaveAttribute('aria-busy','false')
  await expect(page.locator('#room-walk')).toBeVisible()
  await expect(panel(page)).toBeHidden()
  await expect(page.locator('#status')).toContainText('2 艘来访飞船')
  await expect(selection(page)).toHaveValue('Wentian')
})
