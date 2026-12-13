// Enter real orbit files via the form. Navigate away to exercise the page's
// own visibility/pagehide checkpoint handlers and recover in a fresh tab.
import {chromium} from 'playwright'
import {preview} from 'vite'
import {execFileSync} from 'node:child_process'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import vallado from '../tests/support/vallado.json' with {type:'json'}
import {fromGP,readGP,vector,sampleOrbit,kepler,initialState} from '../src/physics/trajectory.ts'
const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const base='http://127.0.0.1:5224/'
const server=await preview({preview:{host:'127.0.0.1',port:5224,strictPort:true}})
const b=await chromium.launch({executablePath:process.env.CHROME_PATH})
const report={revision,browser:b.version(),date:new Date().toISOString(),input:[],hidden:[],errors:[]}
try{
  const ctx=await b.newContext({viewport:{width:1350,height:825}})
  ctx.on('weberror',e=>report.errors.push(e.error().message))
  let page=await ctx.newPage()
  const button=key=>page.click('#sim-'+key)
  const select=(key,value)=>page.selectOption('#sim-'+key,value)
  async function download(){
    await page.locator('#sim-sections button').filter({hasText:'记录'}).click()
    const request=page.waitForEvent('download')
    await button('json')
    const file=JSON.parse(await readFile(await (await request).path(),'utf8'))
    return file.state
  }
  await page.goto(base+'?quality=lite')
  const tle=vallado.find(r=>r.tle[0].includes('06251')).tle.join('\n')
  const cases=[
    ['tle',tle],['omm',JSON.stringify([sampleOrbit.omm])],
    ['elements',[6830000,.003,40,30,15,100]],['state',[6850000,0,0,0,5500,5300]]
  ]
  for(const [type,data] of cases){
    await button('mode-open')
    await page.fill('#sim-name','轨道输入 '+type)
    const gp=typeof data==='string'
    await select('kind',gp?'gp':type)
    if(gp){
      await page.setInputFiles('#sim-orbit-file',{name:type==='tle'?'test.tle':'test.json',
        mimeType:type==='tle'?'text/plain':'application/json',buffer:Buffer.from(data)})
      await page.waitForFunction(text=>document.getElementById('sim-gp').value===text,data)
      await button('adopt')
    }else{
      for(let i=0;i<6;i++)await page.fill('#sim-'+type+i,String(data[i]))
      await page.fill('#sim-epoch','2026-12-12T09:50:17.673')
    }
    await select('propagator',gp?'sgp4':'kepler')
    await button('create')
    await page.locator('#sim-setup').waitFor({state:'hidden'})
    await button('step')
    await page.waitForFunction(()=>document.querySelector('#sim-elapsed').textContent==='T+00:00:01')
    const state=await download()
    const input=state.config.initial,body=state.bodies[state.reference],epoch=state.config.epoch
    assert.equal(input.kind,gp?'gp':type)
    if(gp){
      assert.equal(input.data,data)
      assert.equal(epoch,readGP(data).utc)
    }else{
      assert.equal(epoch,Date.parse('2026-12-12T09:50:17.673Z')/1000)
      assert.deepEqual(type==='state'?[...input.position,...input.velocity]:input.values,data)
    }
    const expected=gp?fromGP(readGP(data),epoch+1):kepler(initialState(input,epoch),1)
    const dp=vector(expected.position).distanceTo(vector(body.position))
    const dv=vector(expected.velocity).distanceTo(vector(body.velocity))
    assert.ok(dp<.01&&dv<.0001)
    report.input.push({type,epoch,model:state.propagator,seconds:state.elapsed,positionM:dp,velocityMS:dv})
    if(type!=='state')await button('back')
  }
  await page.evaluate(()=>{
    const trace=[]
    for(const event of ['pagehide','visibilitychange'])window.addEventListener(event,e=>{
      if(e.isTrusted){
        trace.push('visibility/'+e.type+'/'+document.visibilityState)
        sessionStorage.setItem('test-visibility',JSON.stringify(trace))
      }
    },{capture:true})
  })
  await button('play')
  await page.waitForFunction(()=>document.querySelector('#sim-elapsed').textContent==='T+00:00:04')
  await page.goto(base+'tiangong/history.html')
  report.hidden=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('test-visibility')??'[]'))
  assert.ok(report.hidden.some(v=>v.includes('pagehide')||v.endsWith('/hidden')))
  const fresh=await ctx.newPage()
  await fresh.goto(base)
  await page.close()
  page=fresh
  await button('mode-open')
  await page.waitForFunction(()=>[...document.querySelectorAll('#sim-files option')].some(o=>o.textContent.includes('轨道输入 state')))
  const choice=page.locator('#sim-files option').filter({hasText:'轨道输入 state'}).first()
  await select('files',await choice.getAttribute('value'))
  await button('resume')
  await page.waitForSelector('#sim-panel')
  const before=await download()
  assert.ok(!before.playing&&before.elapsed>=3)
  await page.waitForTimeout(1250)
  const after=await download()
  assert.equal(before.elapsed,after.elapsed)
  await button('play')
  await page.waitForFunction(time=>document.getElementById('sim-elapsed').textContent!==time,await page.locator('#sim-elapsed').textContent())
  await button('play')
  const resumed=await download()
  assert.ok(resumed.elapsed>before.elapsed)
  report.recovery={before:before.elapsed,after:after.elapsed,resumed:resumed.elapsed}
  assert.deepEqual(report.errors,[])
  await mkdir('../docs/qa/v3.0',{recursive:true})
  await writeFile('../docs/qa/v3.0/entry-'+revision+'.json',JSON.stringify(report,null,2)+'\n')
  console.log(report)
}finally{await b.close();await server.close()}
