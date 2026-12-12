// Exercise the phone guide with emulated touch input. Do not retain its
// synthetic interaction report as a physical-device acceptance record.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const server=spawn(process.execPath,['scripts/device-preview.mjs','127.0.0.1','--compare','--current'],
  {env:{...process.env,PREVIEW_PORT:'5198'},stdio:['ignore','pipe','inherit']})
const endpoint=await Promise.race([
  once(server.stdout,'data').then(([chunk])=>chunk.toString().trim()),
  once(server,'exit').then(()=>{throw Error('Preview exited before startup')})
])
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
const p=await browser.newPage({viewport:{width:412,height:890},isMobile:true,hasTouch:true})
p.setDefaultTimeout(10000)
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
const app=p.frameLocator('#app')
const tap=id=>app.locator('#'+id).tap()
const select=(id,value)=>app.locator('#'+id).selectOption(value)
const client=await p.context().newCDPSession(p)
async function drag(pinch=false){
  const r=await app.locator('#view').boundingBox()
  const point=(id,x)=>({id,x:r.x+r.width*x,y:r.y+r.height*.5})
  for(const [type,dx] of [['touchStart',0],['touchMove',.12],['touchMove',.16],['touchEnd',0]]){
    const touches=pinch?[point(1,.42-dx),point(2,.58+dx)]:[point(1,.35+dx)]
    await client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:touches})
  }
}
try{
  await p.goto(endpoint)
  await p.getByRole('link',{name:/只补操作/}).tap()
  await p.tap('#resume')
  await app.locator('#enter:enabled').waitFor()
  await drag(true)
  await drag()
  await p.setViewportSize({width:890,height:412})
  await p.waitForFunction(()=>document.querySelector('iframe').contentWindow.innerWidth===890)
  await drag(true)
  await p.setViewportSize({width:412,height:890})
  await p.waitForFunction(()=>document.querySelector('iframe').contentWindow.innerWidth===412)
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  await tap('history-mode')
  await tap('time-next')
  await tap('time-skip')
  await app.locator('#time-list li:nth-child(2)').waitFor()
  await tap('history-mode')
  await tap('copy-layout')
  await tap('build-fold')
  await tap('build-expand')
  await select('build-item','Wentian')
  await tap('build-split')
  await tap('build-accept')
  await select('build-target','Tianhe/forward')
  await tap('build-join')
  await tap('build-accept')
  await app.locator('#build-status').filter({hasText:'已锁紧'}).waitFor()
  await select('build-item','Tianhe')
  await tap('build-enter')
  await select('room-port','Tianhe/forward')
  for(const k of ['approach','door-own','door-peer','cross'])await tap(k)
  await app.locator('#room-name').filter({hasText:'问天'}).waitFor()
  await drag()
  const forward=app.locator('[data-move="KeyW"]')
  await forward.scrollIntoViewIfNeeded()
  const pad=await forward.boundingBox()
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[
    {id:1,x:pad.x+pad.width/2,y:pad.y+pad.height/2}]})
  await p.evaluate(async()=>{
    const start=performance.now()
    while(performance.now()-start<300)await new Promise(requestAnimationFrame)
  })
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await tap('exit')
  await app.locator('#build-library summary').tap()
  const sample=await p.request.get(endpoint+'double-wentian.json')
  assert.equal(sample.status(),200)
  await app.locator('#build-file').setInputFiles({name:'double-wentian.json',mimeType:'application/json',buffer:await sample.body()})
  await app.locator('#build-item option[value="Wentian-1"]').waitFor({state:'attached'})
  await p.tap('#details')
  assert.equal(await p.evaluate(()=>document.body.scrollWidth),412)
  await p.tap('#export')
  const download=p.waitForEvent('download')
  await p.tap('#save')
  const report=JSON.parse(await readFile(await (await download).path(),'utf8'))
  console.log('Emulated touch guide only:',report.version,Object.keys(report.hits),report.missing)
  assert.deepEqual(report.missing,[])
  assert.equal(report.verified,false)
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  if(server.exitCode===null)server.kill()
}
