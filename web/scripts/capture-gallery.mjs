import {mkdir,writeFile,cp,mkdtemp} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {preview} from 'vite'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'

const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const dest='../docs/qa/v3.0/ui'
const copies=resolve('../演示版本/界面快照')
await mkdir(dest,{recursive:true});await mkdir(copies,{recursive:true})
const outDir=await mkdtemp(resolve(copies,revision+'-'))
await cp(resolve('dist'),outDir,{recursive:true})
const server=await preview({configFile:false,build:{outDir},preview:{host:'127.0.0.1',port:5204,strictPort:true}})
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:process.platform==='win32'?['--use-angle=d3d11']:[]})
const errors=[],shots=[]
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  page.on('pageerror',e=>errors.push(e.message))
  const click=key=>page.click('#'+key)
  async function shot(name){
    await page.waitForTimeout(600)
    await page.mouse.move(0,0)
    const path=dest+'/'+name+'.png'
    await page.screenshot({path})
    shots.push({name,...page.viewportSize()})
  }
  await page.goto('http://127.0.0.1:5204/')
  await page.waitForSelector('#enter:enabled')
  await page.waitForSelector('.module-callout')
  await shot('panorama')
  await click('orbit-open')
  await page.waitForSelector('#viewport.orbital-view')
  await shot('orbit')
  await click('sky-close');await click('camera-home')
  await click('orbit-open');await page.uncheck('#sky-enabled');await click('sky-close')
  await click('history-mode');await page.selectOption('#time-event','51')
  await page.waitForSelector('#time-list li:nth-child(6)')
  await shot('history')
  await click('panorama-mode')
  await click('build-mode');await click('build-dismiss')
  await shot('builder')
  await click('build-robot')
  await page.selectOption('#arm-kind','pair')
  await page.waitForSelector('#arm-joints input')
  await shot('robot')
  await click('arm-close');await click('build-enter')
  await page.waitForSelector('#room-walk:not([hidden])')
  await page.selectOption('#observation',{label:'工作台'})
  await shot('cabin')
  await click('exit');await click('panorama-mode')
  await click('sim-mode-open');await page.selectOption('#sim-task','2')
  await shot('setup');await click('sim-create')
  await page.waitForSelector('#sim-panel')
  await shot('flight')
  await page.locator('#sim-sections button').filter({hasText:'轨道'}).click()
  await shot('attitude')
  await click('sim-back')
  await page.setViewportSize({width:390,height:844})
  await page.reload();await page.waitForSelector('#enter:enabled')
  await shot('narrow')
  assert.deepEqual(errors,[])
  console.log(shots.length,'screenshots of',revision)
  await writeFile(dest+'/index.json',JSON.stringify({revision,shots,browser:browser.version(),date:new Date().toISOString()},null,2)+'\n')
}finally{await browser.close();await server.close()}
