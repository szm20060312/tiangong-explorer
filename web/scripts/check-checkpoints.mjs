import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {preview} from 'vite'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const server=await preview({preview:{host:'127.0.0.1',port:5194,strictPort:true}})
let browser
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:process.platform==='win32'?['--use-angle=d3d11']:[]})
  const page=await browser.newPage({viewport:{width:1160,height:824}})
  const errors=[],steps=[]
  page.on('pageerror',e=>errors.push(e.message))
  const click=key=>page.click('#sim-'+key)
  const record=()=>page.locator('#sim-sections button').filter({hasText:'记录'}).click()
  async function snapshot(){
    const saved=page.waitForEvent('download')
    await click('json')
    const data=JSON.parse(await readFile(await (await saved).path(),'utf8'))
    const {state,commands,telemetry}=data
    return {bodies:state.bodies,layout:state.layout,stores:state.stores,time:state.elapsed,
      doors:state.doors,params:state.params,mission:state.mission,commands,telemetry}
  }
  await page.goto('http://127.0.0.1:5194/?quality=lite')
  await click('mode-open');await click('create')
  for(let i=1;i<=50;i++){
    await click('step')
    await page.waitForFunction(i=>document.getElementById('sim-elapsed').textContent.endsWith(':'+String(i).padStart(2,'0')),i)
    await record()
    const name='检查点 '+String(i).padStart(2,'0')
    await page.fill('#sim-save-name',name)
    await click('save')
    await page.getByText('检查点已保存 · '+name,{exact:true}).waitFor()
    const before=await snapshot()
    await click('recover')
    const option=page.locator('#sim-files option').filter({hasText:name}).first()
    await option.waitFor({state:'attached'})
    await page.selectOption('#sim-files',await option.getAttribute('value'))
    await click('resume')
    await page.locator('#sim-setup').waitFor({state:'hidden'})
    await record()
    const after=await snapshot()
    assert.deepEqual(after,before)
    assert.equal(after.time,i)
    assert.deepEqual(errors,[])
    steps.push({time:after.time,commands:after.commands.length,records:after.telemetry.length})
    if(i%10===0)console.log(i,'restores passed')
  }
  await mkdir('../docs/qa/v3.0',{recursive:true})
  await writeFile('../docs/qa/v3.0/checkpoints-'+revision+'.json',JSON.stringify({
    revision,browser:browser.version(),date:new Date().toISOString(),steps,errors
  },null,2)+'\n')
}finally{await browser?.close();await server.close()}
