// Real elapsed time. Run after building. This check never mocks time or frame callbacks.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cp,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium} from 'playwright'
import {preview} from 'vite'
const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const folder='../docs/qa/v3.0'
const edge=/msedge\.exe$/i.test(process.env.CHROME_PATH??'')
const port=Number(process.env.SOAK_PORT??(edge?5196:5193))
await mkdir(folder,{recursive:true})
const report={revision,started:new Date().toISOString(),targetMs:7200000,engine:edge?'Edge':'Chrome',state:'running',errors:[],samples:[]}
const save=()=>writeFile(folder+'/soak-'+(edge?'edge-':'')+revision+'.json',JSON.stringify(report,null,2)+'\n')
const builds=resolve('../演示版本/稳定性验收')
await mkdir(builds,{recursive:true})
const outDir=await mkdtemp(resolve(builds,revision+'-'))
await cp(resolve('dist'),outDir,{recursive:true})
const server=await preview({configFile:false,build:{outDir},preview:{host:'127.0.0.1',port,strictPort:true}})
let browser
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
    args:process.platform==='win32'?['--use-angle=d3d11']:[]})
  report.browser=browser.version()
  const page=await browser.newPage({viewport:{width:1080,height:775}})
  page.on('pageerror',error=>report.errors.push(error.message))
  page.on('crash',()=>report.errors.push('page crashed'))
  page.on('response',r=>{if(r.status()>=400)report.errors.push(r.url()+' '+r.status())})
  await page.goto('http://127.0.0.1:'+port+'/?quality=lite')
  await page.click('#sim-mode-open')
  await page.click('#sim-create')
  await page.click('#sim-play')
  await page.waitForFunction(()=>document.getElementById('sim-elapsed').textContent==='T+00:00:01')
  const start=performance.now()
  let last=-1
  while(true){
    const reading=await page.evaluate(async()=>{
      const gl=document.getElementById('view').getContext('webgl2')
      const text=id=>document.getElementById(id).textContent
      const time=text('sim-elapsed').slice(2).split(':').map(Number)
      const currentTime=time[0]*3600+time[1]*60+time[2]
      return {currentTime,label:text('sim-elapsed'),playing:text('sim-play')==='暂停',status:text('sim-status'),
        saved:text('sim-local'),hidden:document.hidden,contextLost:gl.isContextLost(),heap:performance.memory?.usedJSHeapSize}
    })
    const elapsed=performance.now()-start
    const sample={elapsedMs:Math.round(elapsed),date:new Date().toISOString(),...reading}
    report.samples.push(sample);await save()
    assert.deepEqual(report.errors,[])
    assert.ok(!reading.hidden&&!reading.contextLost&&reading.playing&&reading.currentTime>last,JSON.stringify(sample))
    last=reading.currentTime
    console.log(sample.date,sample.elapsedMs,reading.label,reading.status)
    if(elapsed>=report.targetMs)break
    const wait=report.targetMs-elapsed
    await delay(wait<75000?wait+250:60000)
  }
  await page.click('#sim-play')
  await page.locator('#sim-sections button').filter({hasText:'记录'}).click()
  const file=page.waitForEvent('download')
  await page.click('#sim-json')
  const stream=await (await file).createReadStream()
  const buffers=[]
  for await(const chunk of stream)buffers.push(chunk)
  const snapshot=JSON.parse(Buffer.concat(buffers).toString('utf8'))
  report.endState={seconds:snapshot.state.elapsed,records:snapshot.telemetry.length,events:snapshot.state.events}
  assert.ok(snapshot.state.elapsed>=last&&snapshot.telemetry.length>100)
  report.state='passed'
}catch(e){
  report.errors.push(String(e));report.state='failed';process.exitCode=1
}finally{
  report.ended=new Date().toISOString();await save()
  await browser?.close();await server.close()
  console.log(report.state,report.errors)
}
