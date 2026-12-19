import {test,expect,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {events} from '../../src/missions.ts'
import {preset} from '../../src/layout.ts'
import {fromV1} from '../../src/workspace.ts'

const tab=(page:Page,name:string)=>page.locator('#sim-sections button').filter({hasText:name}).click()
async function start(page:Page,task=0,origin='standard'){
  await page.click('#sim-mode-open')
  await page.selectOption('#sim-task',String(task))
  if(!task)await page.selectOption('#sim-origin',origin)
  await page.click('#sim-create')
  await expect(page.locator('#sim-panel')).toBeVisible()
  await expect(page.locator('#sim-setup')).toBeHidden()
}
async function exported(page:Page,key='sim-json'){
  const download=page.waitForEvent('download')
  await page.click('#'+key)
  return JSON.parse(await readFile(await (await download).path(),'utf8'))
}
test.beforeEach(async({page})=>{
  page.on('pageerror',e=>{throw e})
  await page.goto('./?quality=lite')
})
test('轨道维持只覆盖本项任务的传播模型，长期驻留恢复上次用户选择',async({page})=>{
  await start(page,6)
  await page.click('#sim-new')
  await page.selectOption('#sim-task','10')
  await expect(page.locator('#sim-propagator')).toHaveValue('numerical')
  await page.selectOption('#sim-propagator','sgp4')
  await page.selectOption('#sim-task','6')
  await expect(page.locator('#sim-propagator')).toHaveValue('kepler')
  await expect(page.locator('#sim-propagator')).toBeDisabled()
  await page.selectOption('#sim-task','0')
  await expect(page.locator('#sim-propagator')).toHaveValue('sgp4')
  await page.selectOption('#sim-kind','elements')
  await expect(page.locator('#sim-propagator')).toHaveValue('numerical')
  await page.selectOption('#sim-kind','sample')
  await page.click('#sim-create')
  await expect(page.locator('#sim-setup')).toBeHidden()
  await tab(page,'记录')
  const run=await exported(page)
  expect(run.state.config.propagator).toBe('numerical')
  expect(run.state.config.epoch).toBeCloseTo(1797069017.673792,4)
})
test('v2 本机方案首次读取生成 v3 副本，模拟分离与建造编辑均保留原库和历史',async({page})=>{
  const old={version:2,id:'beforeV3',updatedAt:'2026-08-06T00:00:00Z',name:'旧版三舱',layout:fromV1(preset('tee'))}
  await page.evaluate(async old=>new Promise<void>((resolve,reject)=>{
    const request=indexedDB.open('tiangong-plans',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('plans',{keyPath:'id'})
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>{
      const db=request.result,tx=db.transaction('plans','readwrite')
      tx.objectStore('plans').put(old)
      tx.oncomplete=()=>{db.close();resolve()}
    }
  }),old)
  await page.reload()
  await page.click('#build-mode')
  await expect(page.locator('#build-files option:checked')).toHaveText(old.name)
  await page.click('#build-simulate')
  await expect(page.locator('#sim-origin')).toHaveValue('direct')
  await page.click('#sim-create')
  await tab(page,'交会')
  await page.selectOption('#sim-separate','Tianhe/wentianSide')
  await page.click('#sim-depart')
  await expect(page.locator('#sim-separate option')).toHaveCount(1)
  await page.click('#history-mode')
  await expect(page.locator('#time-list li')).toHaveCount(1)
  await page.selectOption('#time-event',String(events.findIndex(e=>e.time.startsWith('2022-11-03'))))
  await expect(page.locator('#time-list li').filter({hasText:'问天'})).toContainText('问天侧停泊口')
  await page.click('#build-mode')
  await page.click('#build-library summary')
  const copy=await exported(page,'build-export')
  expect(copy).toMatchObject({version:3,kind:'construction',id:'legacy-beforeV3',layout:{schemaVersion:3,links:old.layout.links}})
  await page.fill('#build-name','已修改副本');await page.click('#build-rename')
  await expect(page.locator('#build-save-status')).toContainText('已保存')
  const original=await page.evaluate(()=>new Promise(resolve=>{
    const request=indexedDB.open('tiangong-plans')
    request.onsuccess=()=>{
      const get=request.result.transaction('plans').objectStore('plans').get('beforeV3')
      get.onsuccess=()=>{request.result.close();resolve(get.result)}
    }
  }))
  expect(original).toEqual(old)
  await page.reload();await page.click('#build-mode')
  await expect(page.locator('#build-files option')).toHaveCount(1)
  await expect(page.locator('#build-files option:checked')).toHaveText('已修改副本')
})
test('检查点跨浏览器上下文恢复，损坏输入保持原任务，曲线、配置和指令可以导出',async({page,browser,baseURL})=>{
  await start(page,4)
  await tab(page,'物资');await page.click('#sim-transfer')
  await tab(page,'总览')
  await expect(page.locator('#sim-result')).toHaveText('完成')
  await page.click('#sim-checkpoint')
  await expect(page.locator('#sim-toast')).toContainText('检查点已保存')
  await tab(page,'记录')
  const file=await exported(page)
  expect(file.state.layout.schemaVersion).toBe(3)
  expect(file.commands.at(-1).command).toMatchObject({type:'transfer',key:'water',kg:50})
  const download=page.waitForEvent('download')
  await page.click('#sim-csv')
  expect(await readFile(await (await download).path(),'utf8')).toContain('height_m')
  const fresh=await browser.newPage()
  try{
    await fresh.goto(baseURL!)
    await start(fresh,6);await fresh.click('#sim-new')
    const upload=async(v:unknown)=>fresh.locator('#sim-import-file').setInputFiles({
      name:'任务.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(v))})
    await upload({...file,state:{...file.state,bodies:{}}})
    await expect(fresh.locator('#sim-error')).toContainText('损坏')
    await expect(fresh.locator('#sim-mission')).toHaveText('轨道维持')
    await upload(file)
    await expect(fresh.locator('#sim-setup')).toBeHidden()
    await expect(fresh.locator('#sim-result')).toHaveText('完成')
    await expect(fresh.locator('#sim-mission')).toHaveText('货物补给')
    await tab(fresh,'记录')
    const reopened=await exported(fresh)
    expect(reopened.state.stores.Tianhe.water).toBe(file.state.stores.Tianhe.water)
    expect(reopened.state.bodies).toEqual(file.state.bodies)
  }finally{await fresh.close()}
})
test('空白工程可加入六种扩展型号、切换两档画质和舱内外，门和仪表可操作',async({page})=>{
  const warnings:string[]=[]
  page.on('console',m=>{if(m.type()==='warning'&&m.text().includes('失败'))warnings.push(m.text())})
  await start(page,0,'blank')
  for(const model of ['Xuntian','Mengzhou','Expansion','PowerLab','Logistics','Node']){
    await page.selectOption('#sim-add-type',model)
    const high=page.waitForResponse(r=>r.url().endsWith('/extensions/'+model+'.glb'))
    await page.selectOption('#quality','high')
    await page.click('#sim-add')
    await page.selectOption('#sim-module',model+'-1')
    expect((await high).ok()).toBeTruthy()
    await expect(page.locator('#quality-status')).toContainText('已就绪')
    if(model==='Xuntian')await expect(page.locator('#sim-room')).toBeDisabled()
    else{
      await page.click('#sim-room')
      await expect(page.locator('#room-walk')).toBeVisible()
      await page.click('#exit')
    }
    await page.selectOption('#quality','lite')
  }
  await expect(page.locator('#sim-module option')).toHaveCount(6)
  expect(warnings).toEqual([])
})
test('模拟时钟独立驱动地面轨迹、运行仪表和舱内门，切回首页不改原构型',async({page})=>{
  await start(page)
  await page.click('#sim-open-map');await page.selectOption('#sky-camera','globe')
  await expect(page.locator('#sky-map')).toBeVisible()
  await expect(page.locator('#sky-data')).toContainText('km')
  await expect(page.locator('#sky-clock')).toBeHidden()
  await page.click('#sky-close');await page.click('#camera-home')
  await page.click('#sim-step')
  await expect(page.locator('#sim-elapsed')).toHaveText('T+00:00:01')
  await page.click('#sim-room')
  await expect(page.locator('#cross')).toBeEnabled()
  await page.click('#door-own')
  await expect(page.locator('#cross')).toBeDisabled()
  await page.click('#exit')
  await tab(page,'构型')
  await expect(page.locator('#sim-links').getByText('舱门 断')).toHaveCount(1)
  await page.click('#sim-back')
  await expect(page.locator('[data-preset][value=tee]')).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('#sim-panel')).toBeHidden()
})
