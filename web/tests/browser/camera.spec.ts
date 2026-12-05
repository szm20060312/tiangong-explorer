import { expect, test, type Page } from '@playwright/test'
import { Group, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { CameraWorld, eyeRadius } from '../../src/camera-world.ts'
import { part,readAsset } from '../../scripts/asset-geometry.ts'
import { moduleIds, isCraft } from '../../src/layout.ts'

declare global {interface Window { viewMatrix:number[]; framesDrawn:number }}
test.beforeEach(async({page})=>{
  // Observe the actual view matrix submitted to WebGL, without a test-only
  // camera API in the viewer or relying on pixel changes from UI feedback.
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype
    const locate=gl.getUniformLocation,upload=gl.uniformMatrix4fv,clear=gl.clear
    const views=new WeakSet<WebGLUniformLocation>()
    gl.getUniformLocation=function(program,name){
      const loc=locate.call(this,program,name)
      if(loc&&name==='viewMatrix')views.add(loc)
      return loc
    }
    gl.uniformMatrix4fv=function(loc,transpose,values,...rest){
      if(loc&&views.has(loc))window.viewMatrix=Array.from(values)
      upload.call(this,loc,transpose,values,...rest)
    }
    window.framesDrawn=0
    gl.clear=function(mask){window.framesDrawn++;clear.call(this,mask)}
  })
})
const waitFrames=(page:Page,n=5)=>page.evaluate(async n=>{
  for(let i=0;i<n;i++)await new Promise(requestAnimationFrame)
},n)
const pose=async(page:Page)=>{
  await waitFrames(page,2)
  const mat=new Matrix4().fromArray(await page.evaluate(()=>window.viewMatrix)).invert()
  const eye=new Vector3().setFromMatrixPosition(mat)
  const aim=new Vector3(0,0,-1).applyMatrix4(mat)
  return {eye,aim,mat}
}
const hold=async(page:Page,key:string)=>{
  await page.keyboard.down(key)
  await waitFrames(page)
  await page.keyboard.up(key)
}
const open=async(page:Page)=>{
  await page.goto('./')
  await expect(page.locator('#camera-home')).toBeVisible()
}

test('六键按相机方向移动，表单和失焦停止移动，空闲不重绘',async({page})=>{
  await open(page)
  for(const [key,axis,sign] of [['w',2,-1],['s',2,1],['a',0,-1],['d',0,1],['e',1,1],['q',1,-1]] as const){
    const before=await pose(page)
    await hold(page,key)
    const delta=(await pose(page)).eye.sub(before.eye)
    expect(delta.length()).toBeGreaterThan(.001)
    expect(delta.normalize().dot(new Vector3().setFromMatrixColumn(before.mat,axis))*sign).toBeGreaterThan(.99)
  }
  await page.keyboard.down('a')
  await waitFrames(page)
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
  const frozen=await pose(page)
  await waitFrames(page)
  expect((await pose(page)).eye.distanceTo(frozen.eye)).toBeLessThan(1e-4)
  await page.keyboard.up('a')
  await page.locator('#module-select').focus()
  await hold(page,'w')
  expect((await pose(page)).eye.distanceTo(frozen.eye)).toBeLessThan(1e-4)
  const draws=await page.evaluate(()=>window.framesDrawn)
  await waitFrames(page,12)
  expect(await page.evaluate(()=>window.framesDrawn)).toBe(draws)
})

test('点选只高亮，主动聚焦跟随分离舱段；移除目标和回整站都安全恢复',async({page})=>{
  await open(page)
  const initial=await pose(page)
  await page.locator('#module-select').selectOption('Mengtian')
  expect((await pose(page)).eye.distanceTo(initial.eye)).toBeLessThan(.001)
  await page.locator('#camera-focus').click()
  const focus=await pose(page)
  expect(focus.eye.distanceTo(initial.eye)).toBeGreaterThan(5)
  await page.locator('#tools').click()
  await page.locator('#detach').click()
  await page.locator('#plus').click()
  const shifted=await pose(page)
  expect(shifted.eye.x-focus.eye.x).toBeCloseTo(2,3)
  await page.locator('#camera-home').click()
  await expect(page.locator('#module-select')).toHaveValue('Mengtian')
  await expect(page.locator('#status')).toHaveText('自由拼装')
  await page.locator('#camera-focus').click()
  await page.locator('[value=inline]').click()
  await expect(page.locator('#camera-info')).not.toContainText('跟随')
  await expect(page.locator('#camera-focus')).toBeDisabled()
  expect((await pose(page)).eye.distanceTo(shifted.eye)).toBeGreaterThan(5)
})

test('键盘接管动画，回整站不跳过，可恢复分镜，进舱时外部操作停止',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'})
  await open(page)
  await page.locator('[value=elbow]').click()
  await hold(page,'a')
  await expect(page.locator('#motion-auto')).toBeEnabled()
  const progress=page.locator('#motion-progress')
  const current=await progress.getAttribute('value')
  await page.locator('#camera-home').click()
  await expect(progress).not.toHaveAttribute('value',current!)
  await page.locator('#motion-auto').click()
  await expect(page.locator('#motion-auto')).toBeDisabled()
  await page.locator('#motion-skip').click()
  await page.locator('#camera-move').click()
  await page.locator('#enter').click()
  await expect(page.locator('#camera-tools')).toBeHidden()
  await expect(page.locator('#camera-pad')).toBeHidden()
  await page.keyboard.down('w')
  await page.locator('#exit').click()
  const outside=await pose(page)
  await waitFrames(page)
  await page.keyboard.up('w')
  expect((await pose(page)).eye.distanceTo(outside.eye)).toBeLessThan(.001)
})

test('聚焦径向飞船时避开节点舱，撤下飞船后回到整站',async({page})=>{
  await open(page)
  const craft=page.locator('[data-craft=Shenzhou14]')
  await craft.click()
  await page.locator('#camera-focus').click()
  await expect(page.locator('#camera-info')).toContainText('神舟十四号')
  expect((await pose(page)).eye.z).toBeGreaterThan(0)
  await craft.click()
  await expect(page.locator('#camera-info')).not.toContainText('跟随')
  expect((await pose(page)).eye.z).toBeLessThan(-40)
})

test('快速滚轮与双指缩放、平移都保住目标和安全距离',async({page,context})=>{
  await page.setViewportSize({width:390,height:820})
  await open(page)
  const asset=await readAsset('tiangong-t.glb')
  const groups=Object.fromEntries(moduleIds.map(id=>{
    const node=isCraft(id)?new Group():part(asset,id)
    node.visible=!isCraft(id)
    return [id,node]
  }))
  const world=new CameraWorld()
  const box=(await page.locator('#view').boundingBox())!
  const c=new PerspectiveCamera(42,box.width/box.height,.1,500)
  world.update(groups,part(asset,'Station'),eyeRadius(c))
  const safe=async()=>{
    const v=await pose(page)
    expect(world.clearance(v.eye)).toBeGreaterThan(0)
    expect(world.visible(v,c,null)).toBe(true)
    return v
  }
  const initial=await safe()
  await page.locator('#view').hover()
  await page.mouse.wheel(0,-22000)
  await expect.poll(async()=>(await safe()).eye.distanceTo(initial.eye)).toBeGreaterThan(50)
  await page.mouse.wheel(0,-22000)
  expect((await safe()).eye.z).toBeLessThan(-1)
  await page.locator('#camera-home').click()
  const client=await context.newCDPSession(page)
  const y=box.y+box.height/2
  const gesture=(type:'touchStart'|'touchMove'|'touchEnd',a=0,b=0)=>client.send('Input.dispatchTouchEvent',{
    type,touchPoints:type==='touchEnd'?[]:[{id:1,x:a,y},{id:2,x:b,y}],
  })
  const start=await pose(page)
  for(let i=0;i<4;i++){
    await gesture('touchStart',185,205)
    await gesture('touchMove',30,360)
    await gesture('touchEnd')
    await safe()
  }
  expect((await pose(page)).eye.distanceTo(start.eye)).toBeGreaterThan(1)
  await gesture('touchStart',40,75)
  await gesture('touchMove',310,345)
  await gesture('touchEnd')
  await safe()
})

test('手机横竖屏可多指组合移动，滑出或取消停止，跳过按钮始终可用',async({page,context})=>{
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.setViewportSize({width:360,height:740})
  await open(page)
  await page.locator('[value=inline]').click()
  await page.locator('#motion-pause').click()
  await page.locator('#camera-move').click()
  const client=await context.newCDPSession(page)
  for(const [width,height] of [[360,740],[640,320]]){
    await page.setViewportSize({width,height})
    await page.locator('#camera-home').click()
    const positions=await page.locator('[data-camera-key]').evaluateAll(items=>items.map((item,id)=>{
      const b=item.getBoundingClientRect()
      return {id,x:b.x+b.width/2,y:b.y+b.height/2}
    }))
    const touchPoints=[positions[0],positions[4]]
    const before=await pose(page)
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints})
    await expect(page.locator('#camera-pad .held')).toHaveCount(2)
    await waitFrames(page,6)
    expect((await pose(page)).eye.distanceTo(before.eye)).toBeGreaterThan(.001)
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...positions[0],x:width/2},positions[4]]})
    await expect(page.locator('#camera-pad .held')).toHaveCount(1)
    await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]})
    await expect(page.locator('#camera-pad .held')).toHaveCount(0)
    const frozen=await pose(page)
    await waitFrames(page)
    expect((await pose(page)).eye.distanceTo(frozen.eye)).toBeLessThan(.001)
    await expect(page.locator('#motion-skip')).toBeInViewport({ratio:1})
    await expect(page.locator('#camera-pad')).toBeInViewport({ratio:1})
  }
  await page.locator('#motion-skip').click()
  await expect(page.locator('#status')).toContainText('一字')
})
