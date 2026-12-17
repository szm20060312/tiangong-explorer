// Exercise the actual Worker, controls, IndexedDB and downloadable snapshots.
// Default: all ten tasks. Pass explicit task numbers to repeat a failed case.
import {execFileSync} from 'node:child_process'
import {buildIdentity} from './qa-report.mjs'
import {mkdir,mkdtemp,cp,readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {preview} from 'vite'
import {chromium} from 'playwright'
const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const url=new URL(process.env.TEST_SITE_URL??'http://127.0.0.1:5198/')
const language=process.env.UI_LANG==='en'?'en':'zh'
url.searchParams.set('quality','lite')
url.searchParams.set('lang',language)
// Check translated controls independently of the translation dictionary.
// The saved protocol and mission assertions below stay language-independent.
const english={
  '记录':'Log','交会':'Docking','物资':'Supplies','轨道':'Orbit','设备':'Devices','总览':'Overview',
  '已完成':'objective','已接合':'Docked','检查点已保存':'Checkpoint saved','预测':'Predict',
  '可选择目标安装座':'Select a target mount','安装完成':'Installed','维修中':'Repairing','完成':'Complete'
}
const label=name=>language==='en'?english[name]:name
// The last task runs for twelve real minutes. Keep its lazy chunks immutable
// while other regressions rebuild the usual web/dist directory.
async function snapshot(){
  const directory=resolve(process.env.QA_SNAPSHOT_DIR??'../演示版本/任务验收')
  await mkdir(directory,{recursive:true})
  const outDir=await mkdtemp(resolve(directory,revision+'-'))
  await cp(resolve('dist'),outDir,{recursive:true})
  return preview({configFile:false,build:{outDir},preview:{host:'127.0.0.1',port:5198,strictPort:true}})
}
const server=process.env.TEST_SITE_URL?null:await snapshot()
const folder=process.env.QA_DIR??'../docs/qa/v3.0'
const selected=process.argv.slice(2).map(Number)
await mkdir(folder,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:process.platform==='win32'?['--use-angle=d3d11']:[]})
const report={revision,language,started:new Date().toISOString(),browser:browser.version(),origin:url.href,runs:[],errors:[]}
if(server)Object.assign(report,await buildIdentity())
const path=folder+'/missions-'+(language==='en'?'en-':'')+revision+(selected.length?'-'+selected.join('-'):'')+'.json'
const save=()=>writeFile(path,JSON.stringify(report,null,2)+'\n')
try{
  const page=await browser.newPage({viewport:{width:1280,height:850},acceptDownloads:true})
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('crash',()=>report.errors.push('crash'))
  page.setDefaultTimeout(30000)
  const click=id=>page.click('#sim-'+id)
  const select=(id,n)=>page.selectOption('#sim-'+id,String(n))
  const tab=name=>page.locator('#sim-sections button').filter({hasText:label(name)}).click()
  const wait=(id,needle,timeout=60000)=>page.waitForFunction(
    ([id,text])=>document.getElementById(id)?.textContent.includes(text),[id,label(needle)],{timeout})
  const snapshot=async()=>{
    await tab('记录')
    const request=page.waitForEvent('download')
    await click('json')
    return JSON.parse(await readFile(await (await request).path(),'utf8'))
  }
  const approach=async(last=false)=>{
    await tab('交会')
    await select('rate',5)
    console.log('approach',await page.inputValue('#sim-host'),await page.inputValue('#sim-guest'))
    await click('approach')
    await wait('sim-status',last?'已完成':'已接合',90000)
  }
  const transfer=async(from,to,key,kg)=>{
    await tab('物资')
    await select('from',from);await select('to',to);await select('cargo',key)
    await page.fill('#sim-kg',String(kg));await click('transfer')
  }
  await page.goto(url.href)
  await page.waitForSelector('#enter:enabled')
  assert.equal(await page.locator('html').getAttribute('lang'),language==='en'?'en':'zh-CN')
  for(const n of selected.length?selected:Array.from({length:10},(_,i)=>i+1)){
    const start=performance.now()
    console.log('start',n,new Date().toISOString())
    try{
      await click('mode-open');await select('task',n);await click('create')
      await page.locator('#sim-setup').waitFor({state:'hidden'})
      await click('checkpoint');await wait('sim-toast','检查点已保存')
      if(n===1){await approach();await approach(true)}
      if(n===2)await approach(true)
      if(n===3){await approach();await select('separate','Tianhe/nadir');await click('depart')}
      if(n===4)await transfer('Tianzhou-1','Tianhe','water',50)
      if(n===5){await select('rate',600);await click('play')}
      if(n===6){await tab('轨道');await click('raise');await wait('sim-burn-data','预测');await click('burn')}
      if(n===7){
        await click('open-arm');await page.selectOption('#arm-speed','4')
        await page.selectOption('#arm-target','cargo');await page.click('#arm-grip')
        await wait('arm-status','可选择目标安装座',120000)
        await page.selectOption('#arm-target','outside');await page.click('#arm-transfer')
        await wait('arm-status','安装完成',120000);await page.click('#arm-close')
      }
      if(n===8){
        await approach()
        await transfer('Tianhe','Xuntian-1','spares',1)
        await tab('交会');await select('separate','Tianhe/forward');await click('depart')
      }
      if(n===9){
        await tab('设备');await select('fault','oxygen');await click('repair')
        await wait('sim-scheduled','维修中');await select('rate',10);await click('play')
      }
      if(n===10){
        await transfer('Tianzhou-1','Tianhe','water',460)
        await tab('总览');await select('rate',3600);await click('play')
      }
      await tab('总览')
      await wait('sim-result','完成',n===10?2200000:90000)
      if(language==='en')assert.doesNotMatch(await page.locator('#sim-goals').innerText(),/[\u3400-\u9fff]/)
      const file=await snapshot(),state=file.state
      assert.equal(file.kind,'simulation')
      assert.equal(state.playing,false);assert.equal(state.mission.index,n)
      assert.equal(state.config.propagator,n===6?'kepler':'numerical')
      assert.ok(Object.values(state.config.forces).every(Boolean))
      assert.equal(state.mission.result,'完成')
      assert.ok(state.integrity>0&&state.mission.steps.length)
      assert.ok(state.mission.summary.includes((file.telemetry.at(-1).altitude/1000).toFixed(1)+' km'))
      if(n===10)assert.ok(state.elapsed>=2592000&&state.powerLoss===0)
      const summary={mission:n,steps:state.mission.steps,result:state.mission.result,seconds:state.elapsed,
        epoch:state.config.epoch,propagator:state.config.propagator,forces:state.config.forces,summary:state.mission.summary,
        measuredSeconds:(performance.now()-start)/1000,records:file.telemetry.length,
        last:file.telemetry.at(-1),commands:file.commands.map(i=>i.command.type),alarms:state.alarms}
      console.log('complete',n,state.elapsed,summary.measuredSeconds)
      report.runs.push(summary);await save();await click('back')
    }catch(e){
      const status=await page.locator('#sim-status').textContent({timeout:1500}).catch(()=>null)
      const toast=await page.locator('#sim-toast').textContent({timeout:1500}).catch(()=>null)
      report.errors.push({mission:n,error:String(e),status,toast})
      console.error(n,String(e),status,toast)
      await page.screenshot({path:folder+'/failed-'+revision+'-'+n+'.png'}).catch(()=>{})
      await save();await page.reload()
    }
  }
}finally{report.finished=new Date().toISOString();await save();await browser.close();await server?.close()}
assert.deepEqual(report.errors,[])
