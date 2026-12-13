// Verify every tour stop via the visible controls in a production build.
// Read the interior camera from Three's scene observer without injecting poses.
import {chromium} from 'playwright'
import {preview} from 'vite'
import {Matrix4,Vector3} from 'three'
import {writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {observations} from '../src/observations.ts'

const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const server=await preview({preview:{host:'127.0.0.1',port:5187,strictPort:true}})
const b=await chromium.launch({executablePath:process.env.CHROME_PATH})
const stops=[],limits={},movements=[],errors=[]
try{
  const page=await b.newPage({viewport:{width:1200,height:850},reducedMotion:'no-preference'})
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    const devtools=new EventTarget()
    const scenes=[]
    devtools.addEventListener('observe',event=>{
      if(event.detail.isScene)scenes.push(event.detail)
    })
    window.__THREE_DEVTOOLS__=devtools
    window.readInteriorMatrix=()=>scenes.flatMap(s=>s.children).find(c=>c.isCamera).matrixWorldInverse.toArray()
    window.readControl=(tag,channel,axis)=>{
      for(const scene of scenes){
        const joint=scene.getObjectByProperty('name','Control_'+tag)
        if(joint)return joint[channel][axis]
      }
    }
  })
  const eye=async()=>{
    const values=await page.evaluate(async()=>{
      for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)
      return window.readInteriorMatrix()
    })
    return new Vector3().setFromMatrixPosition(new Matrix4().fromArray(values).invert())
  }
  await page.goto('http://127.0.0.1:5187/')
  const inspect=async(id,points)=>{
    const select=page.locator('#observation')
    assert.equal(await select.locator('option').count(),points.length+1)
    for(const [i,stop] of points.entries()){
      await select.selectOption(String(i))
      const pose=await eye()
      assert.ok(pose.distanceTo(new Vector3().fromArray(stop.position))<.0001,stop.name)
      assert.equal(await page.locator('#room-source').getAttribute('href'),stop.source)
      assert.ok((await page.locator('#room-status').innerText()).startsWith(stop.evidence))
      stops.push({id,name:stop.name,position:pose.toArray().map(v=>Number(v.toFixed(4))),evidence:stop.evidence})
    }
  }
  async function exercise(id,setting,tag,channel,axis,threshold){
    await page.selectOption('#cabin-device',setting)
    const initial=await page.evaluate(args=>window.readControl(...args),[tag,channel,axis])
    assert.ok(Number.isFinite(initial),tag)
    await page.click('#cabin-toggle')
    await page.waitForFunction(([tag,channel,axis,start,min])=>
      Math.abs(window.readControl(tag,channel,axis)-start)>min,[tag,channel,axis,initial,threshold])
    const after=await page.evaluate(args=>window.readControl(...args),[tag,channel,axis])
    movements.push({id,setting,tag,channel,axis,initial,after})
    await page.click('#cabin-toggle')
  }
  await page.click('#enter')
  await page.waitForSelector('#room-walk:not([hidden])')
  for(const id of ['Tianhe','Wentian','Mengtian']){
    if(id!=='Tianhe'){
      await page.selectOption('#room-port','Tianhe/'+id.toLowerCase()+'Side')
      for(const key of ['door-own','door-peer','cross'])await page.click('#'+key)
    }
    const select=page.locator('#observation')
    await inspect(id,observations[id])
    await page.click('#cabin-tools summary')
    if(id==='Tianhe'){
      await page.waitForFunction(()=>window.readControl('belt','scale','y')>.93)
      await exercise(id,'restraint','belt','scale','y',.75)
      await exercise(id,'exercise','pedal','rotation','x',1.5)
      await exercise(id,'locker','locker','position','x',.15)
      await exercise(id,'curtain','curtain','scale','z',.7)
    }else if(id==='Wentian'){
      await exercise(id,'sample','sample','position','y',.1)
      await exercise(id,'glove','glove','position','x',.1)
      await exercise(id,'curtain','curtain9','scale','z',.7)
    }else{
      await exercise(id,'materials','materials','position','y',.1)
      await exercise(id,'platform','platform','position','z',.6)
    }
    await page.click('#cabin-tools summary')
    // Walk towards a console or payload platform until bounded by the aisle.
    const target={Tianhe:'工作台近看',Wentian:'手套操作口近看',Mengtian:'承载平台近看'}[id]
    await select.selectOption({label:target})
    for(let k=0;k<9;k++)await page.locator('[data-move="KeyW"]').press('Enter')
    const end=await eye()
    assert.ok(id==='Tianhe'?end.x<=.891:id==='Wentian'?end.x<=1.041:end.y>=-.791)
    limits[id]=end.toArray()
    if(id!=='Tianhe')await page.click('#cross')
  }
  await page.click('#history-mode')
  assert.ok(await page.locator('#room-panel').isHidden())
  await page.waitForSelector('#time-list li')
  await page.click('#time-copy')
  await page.click('#build-enter')
  await page.waitForSelector('#room-walk:not([hidden])')
  await page.click('#build-mode')
  assert.ok(await page.locator('#room-panel').isHidden())
  await page.waitForSelector('#enter:enabled')
  await page.click('#build-mode')
  for(const id of ['Mengzhou','Expansion','PowerLab','Logistics']){
    await page.click('#build-new')
    await page.selectOption('#build-kind',id)
    await page.click('#build-add');await page.click('#build-accept')
    await page.waitForSelector('#build-item option[value="'+id+'-1"]',{state:'attached'})
    await page.click('#build-enter')
    await page.waitForSelector('#room-walk:not([hidden])')
    await inspect(id,observations[id])
    await page.click('#exit')
  }
  assert.equal(stops.length,Object.values(observations).flat().length)
  assert.deepEqual(errors,[])
  await writeFile('../docs/qa/cabin-checks-'+revision+'.json',JSON.stringify({
    revision,browser:b.version(),stops,limits,movements,modeSwitches:['preview to history','construction to preview'],errors
  },null,2)+'\n')
  console.log(stops.length,'stops; bounded movement',limits,'; mode switches passed')
}finally{await b.close();await server.close()}
