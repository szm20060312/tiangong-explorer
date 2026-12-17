import {test,expect,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {softwareCI} from '../support/renderer.ts'
const click=(p:Page,id:string)=>p.locator('#build-'+id).click()
const confirm=async(p:Page,id:string)=>{
  await click(p,id)
  await click(p,'accept')
}
const select=(p:Page,id:string,value:string)=>p.locator('#build-'+id).selectOption(value)
async function saveFile(p:Page){
  const download=p.waitForEvent('download')
  await click(p,'export')
  return JSON.parse(await readFile(await (await download).path(),'utf8'))
}
test.beforeEach(async({page})=>{
  page.on('pageerror',error=>{throw error})
  await page.goto('./')
})
test('历史与自由方案隔离，换口后刷新、导出及跨上下文导入保留构型',async({page,browser,baseURL})=>{
  await page.locator('#copy-layout').click()
  await select(page,'item','Wentian')
  await confirm(page,'split')
  await select(page,'target','Tianhe/forward')
  await confirm(page,'join')
  await expect(page.locator('#build-own option:checked')).toContainText('天和核心舱占用')
  await expect(page.locator('#build-save-status')).toContainText('已保存')
  await page.locator('#history-mode').click()
  await expect(page.locator('#time-list li').filter({hasText:'问天实验舱'})).toContainText('问天侧停泊口')
  await page.reload()
  await page.locator('#build-mode').click()
  await page.locator('#build-library summary').click()
  const file=await saveFile(page)
  // With Mengtian still present, the historical inline angle would intersect its wings.
  expect(file.layout.links).toContainEqual({host:'Tianhe/forward',guest:'Wentian/dock',twistDeg:0})
  const fresh=await browser.newPage({reducedMotion:'reduce'})
  try{
    await fresh.goto(baseURL!)
    await fresh.locator('#build-mode').click()
    await fresh.locator('#build-library summary').click()
    const upload=(body:string)=>fresh.locator('#build-file').setInputFiles({
      name:'test.json',mimeType:'application/json',buffer:Buffer.from(body)})
    await upload('{"version":4}')
    await expect(fresh.locator('#build-status')).toContainText('无法识别')
    await expect(fresh.locator('#build-files option')).toHaveCount(1)
    await upload(JSON.stringify(file))
    await expect(fresh.locator('#build-files option')).toHaveCount(2)
    const copy=await saveFile(fresh)
    expect(copy.id).not.toBe(file.id)
    expect(copy.layout).toEqual(file.layout)
  }finally{await fresh.close()}
})
test('空白方案复制问天，编辑侧口、预览、取消、接合、分离和撤销重做',async({page})=>{
  await page.locator('#build-mode').click()
  await click(page,'new')
  await select(page,'kind','Wentian')
  await confirm(page,'add')
  await confirm(page,'clone')
  await page.locator('#build-ports summary').click()
  await click(page,'custom')
  await page.getByLabel('接口位置 mX').fill('-3.2')
  await confirm(page,'apply')
  await expect(page.locator('#build-own option')).toHaveCount(2)
  await select(page,'item','Wentian-1')
  await expect(page.locator('#build-own option')).toHaveCount(1)
  await select(page,'target','Wentian-2/custom1')
  await click(page,'join')
  await click(page,'cancel')
  await expect(page.locator('#build-split')).toBeDisabled()
  await confirm(page,'join')
  await expect(page.locator('#build-split')).toBeEnabled()
  await confirm(page,'split')
  await click(page,'undo')
  await expect(page.locator('#build-split')).toBeEnabled()
  await click(page,'redo')
  await expect(page.locator('#build-split')).toBeDisabled()
  await click(page,'enter')
  await expect(page.locator('#room-name')).toContainText('问天实验舱 1')
  await page.locator('#exit').click()
})
test('可从自由方案原有通道往返，重复使用同一存档不新增实例',async({page})=>{
  await page.locator('#build-mode').click()
  await click(page,'enter')
  await page.locator('#approach').click()
  await page.locator('#door-own').click()
  await page.locator('#door-peer').click()
  await page.locator('#cross').click()
  await expect(page.locator('#room-name')).toContainText('问天')
  await page.locator('#cross').click()
  await expect(page.locator('#room-name')).toContainText('天和')
  await page.locator('#exit').click()
  for(let i=0;i<5;i++){
    await page.locator('#history-mode').click()
    await page.locator('#build-mode').click()
    await expect(page.locator('#build-files option')).toHaveCount(1)
    await expect(page.locator('#build-item option')).toHaveCount(3)
  }
})

for(const slow of [false,true])test((slow?'低帧率下':'')+'对接机构依次演示接触至锁紧，切回历史时自由方案保持可恢复',async({page})=>{
  // HD docking advances at most 120 ms per rendered frame. SwiftShader
  // may spend several seconds on a single draw. Keep all five assertions.
  if(softwareCI)test.setTimeout(15*60_000)
  if(slow){
    await page.addInitScript(()=>{
      const raf=window.requestAnimationFrame.bind(window)
      let last=-1,clock=performance.now()
      window.requestAnimationFrame=cb=>raf(t=>{
        if(last!==t){clock+=400;last=t}
        cb(clock)
      })
    })
    await page.reload()
  }
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.locator('#build-mode').click()
  await select(page,'item','Wentian')
  await confirm(page,'split')
  await select(page,'target','Tianhe/forward')
  const phases=await page.evaluateHandle(()=>{
    const log:string[]=[]
    const status=document.querySelector('#build-status')!
    new MutationObserver(()=>log.push(status.textContent!)).observe(status,{childList:true})
    return log
  })
  await confirm(page,'join')
  await expect(page.locator('#build-status')).toContainText('已锁紧',softwareCI?{timeout:10*60_000}:{})
  const actual=(await phases.jsonValue()).filter(v=>['接触','捕获','缓冲','收拢','锁紧'].includes(v))
  expect(actual).toEqual(['接触','捕获','缓冲','收拢','锁紧'])
  await page.locator('#history-mode').click()
  await expect(page.locator('#time-title')).toContainText('梦天')
  await page.locator('#build-mode').click()
  await select(page,'item','Tianhe')
  await select(page,'own','Tianhe/forward')
  await expect(page.locator('#build-own option:checked')).toContainText('问天')
})

test('多次重开自由构型后几何与纹理计数稳定',async({page})=>{
  await page.goto('./?benchmark=1')
  await page.locator('#quality').selectOption('lite')
  const cycle=async()=>{
    await page.locator('#build-mode').click()
    await expect(page.locator('#build-bar')).toBeVisible()
    await page.locator('#build-mode').click()
    await expect(page.locator('#build-bar')).toBeHidden()
    await page.getByRole('button',{name:'记录资源计数'}).click()
    return page.locator('#resource-count').innerText()
  }
  const start=await cycle()
  for(let i=0;i<6;i++)expect(await cycle()).toEqual(start)
})
