// Smoke-test archived builds using a separate browser profile per run.
import {chromium} from 'playwright'
import {preview} from 'vite'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'

const names=['v1.1.0-preview.1','v1.1.0-preview.2','v2.0.0-alpha.1','v2.0.0-alpha.2','v2.0.0-beta.1','v2.0.0-beta.2']
const base='http://127.0.0.1:5189/'
const options={executablePath:process.env.CHROME_PATH,viewport:{width:1366,height:860},reducedMotion:'reduce'}
for(const version of process.argv.length>2?process.argv.slice(2):names){
  if(!/^v[0-9.]+(?:-(?:dev|alpha|beta|[a-z]+\.[0-9]+))?$/.test(version))throw Error('Unexpected version')
  const folder=path.resolve('../演示版本',version)
  const commit=(await readFile(path.join(folder,'commit.txt'),'utf8')).trim()
  const profile=await mkdtemp(path.join(tmpdir(),'tiangong-test-'))
  const server=await preview({configFile:false,build:{outDir:path.join(folder,'dist')},
    preview:{port:5189,strictPort:true,host:'127.0.0.1'}})
  const errors=[],checks=[]
  let context
  async function session(){
    context=await chromium.launchPersistentContext(profile,options)
    const page=context.pages()[0]??await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(base)
    await page.waitForSelector('#enter:enabled')
    return page
  }
  try{
    let p=await session()
    const shot=async(name)=>{
      await p.waitForTimeout(400)
      await p.screenshot({path:path.join(folder,name+'.png')})
      checks.push(name)
    }
    const action=async(key)=>{await p.click('#build-'+key);await p.click('#build-accept')}
    await shot('T字全景')
    if(version.includes('preview.2')){
      await p.selectOption('#quality','high')
      await p.waitForFunction(()=>document.querySelector('#quality-status').value==='高清细节已就绪')
      await shot('高清加载')
    }
    const complete=version.includes('rc.')||version==='v3.0.0'
    if(version.includes('alpha.1')||complete){
      await p.click('#copy-layout')
      await p.selectOption('#build-item','Wentian')
      await action('split')
      await p.selectOption('#build-target','Tianhe/forward')
      await action('join')
      await p.waitForFunction(()=>document.getElementById('build-save-status')?.textContent==='已保存到本机')
      await context.close()
      p=await session()
      await p.click('#build-mode')
      await p.selectOption('#build-item','Tianhe')
      await p.selectOption('#build-own','Tianhe/forward')
      assert.match(await p.locator('#build-own option:checked').innerText(),/问天/)
      await shot('关闭浏览器再打开方案')
    }
    if(version.includes('alpha.2')||complete){
      if(!await p.locator('#build-bar').isVisible())await p.click('#build-mode')
      await p.click('#build-new')
      await p.selectOption('#build-kind','Wentian')
      await action('add')
      await action('clone')
      await p.click('#build-ports summary')
      await p.click('#build-custom')
      await action('apply')
      await p.selectOption('#build-item','Wentian-1')
      await p.selectOption('#build-target','Wentian-2/custom1')
      await action('join')
      await shot('双问天自定义接口')
      if(complete){
        await p.locator('#build-library summary').click()
        const download=p.waitForEvent('download')
        await p.click('#build-export')
        const data=JSON.parse(await readFile(await (await download).path(),'utf8'))
        assert.equal(data.layout.instances.length,2)
        assert.equal(data.layout.links[0].host,'Wentian-2/custom1')
        assert.equal(data.layout.links[0].guest,'Wentian-1/dock')
        await writeFile(path.join(folder,'double-wentian.json'),JSON.stringify(data,null,2)+'\n')
        checks.push('导出双问天方案')
      }
    }
    if(version.includes('beta.1')||complete){
      await p.click('#history-mode')
      await p.selectOption('#time-event','51')
      await p.waitForSelector('#time-list li:nth-child(6)')
      await shot('神舟二十四号到站')
    }
    if(version.includes('beta.2')||complete){
      if(await p.locator('#time-panel').isVisible())await p.click('#time-home')
      await p.click('#enter')
      await p.selectOption('#observation',{label:'工作台'})
      await shot('天和工作区')
      await p.click('#exit')
    }
    if(version.endsWith('-dev')){
      await p.click('#build-mode')
      if(await p.locator('#build-dismiss').isVisible())await p.click('#build-dismiss')
      const stage=Number(version.split('.')[1])
      await shot('建造工作区')
      if(stage===2){
        await p.click('#orbit-open')
        await p.selectOption('#sky-camera','globe')
        await p.waitForFunction(()=>document.querySelector('#sky-data').textContent.includes('km'))
        await shot('太空环境')
      }else if(stage===3){
        await p.click('#build-robot')
        await p.waitForSelector('#arm-joints input')
        await shot('机械臂')
      }else if(stage===4){
        await p.click('#build-enter')
        await p.click('#cabin-tools summary')
        await p.selectOption('#cabin-device','heater')
        await p.click('#cabin-toggle')
        await shot('设备操作')
      }else if(stage===5){
        await p.click('#build-new')
        await p.selectOption('#build-kind','Xuntian')
        await action('add')
        await p.waitForSelector('#build-item option[value="Xuntian-1"]',{state:'attached'})
        await shot('巡天')
      }
    }
    if(version.startsWith('v3.')){
      await p.click('#sim-mode-open')
      await p.click('#sim-create')
      await p.click('#sim-step')
      await p.waitForFunction(()=>document.querySelector('#sim-elapsed').textContent==='T+00:00:01')
      await shot('运行总览')
      await p.locator('#sim-sections button').filter({hasText:'轨道'}).click()
      await shot('轨道与姿态')
      await p.click('#sim-hide')
      await p.click('#orbit-open')
      await p.selectOption('#sky-camera','globe')
      await p.waitForFunction(()=>document.querySelector('#sky-data').textContent.includes('km'))
      await shot('地球全景与地面轨迹')
      await p.click('#sky-close')
      await shot('地球全景')
    }
    assert.deepEqual(errors,[])
    const evidence=path.resolve('../docs/qa/demos')
    await mkdir(evidence,{recursive:true})
    await writeFile(path.join(evidence,version+'.json'),JSON.stringify({
      version,commit,checks,errors,browser:context.browser()?.version(),date:new Date().toISOString()
    },null,2)+'\n')
    console.log(version,checks)
  }finally{await context?.close();await server.close()}
}
