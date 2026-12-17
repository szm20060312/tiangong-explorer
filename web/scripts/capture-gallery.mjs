import {mkdir,writeFile,readFile,cp,mkdtemp} from 'node:fs/promises'
import {buildIdentity} from './qa-report.mjs'
import {verifyExperiment} from './verify-experiment.mjs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {preview} from 'vite'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'

const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const language=process.env.UI_LANG==='en'?'en':'zh'
const forReadme=process.argv.includes('--readme')
const gallery=forReadme?['panorama','knowledge','history','attach','flight','experiment','narrow','narrow-flight']:null
const dest=forReadme?resolve('../docs/qa/bilingual',language):
  resolve(process.env.QA_DIR??'../docs/qa/refactor',language==='en'?'ui-en':'ui')
const copies=resolve(process.env.QA_SNAPSHOT_DIR??'../演示版本/界面快照')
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
    if(gallery&&!gallery.includes(name))return
    await page.waitForTimeout(600)
    await page.mouse.move(0,0)
    const path=dest+'/'+name+'.png'
    await page.screenshot({path})
    shots.push({name,...page.viewportSize()})
  }
  await page.goto('http://127.0.0.1:5204/?lang='+language)
  await page.waitForSelector('#enter:enabled')
  assert.equal(await page.locator('html').getAttribute('lang'),language==='en'?'en':'zh-CN')
  await page.waitForSelector('.module-callout')
  await shot('panorama')
  await click('data-open');await page.selectOption('#data-module','Wentian')
  await shot('data')
  await page.selectOption('#data-module','');await click('data-close')
  await click('help-open');await page.waitForSelector('#guide-entries h3')
  await page.locator('#guide-topics button[value="experiment"]').click()
  await shot('knowledge');await click('help-close')
  await click('orbit-open')
  await page.waitForSelector('#viewport.orbital-view')
  await shot('orbit')
  await click('sky-close');await click('camera-home')
  await click('orbit-open');await page.uncheck('#sky-enabled');await click('sky-close')
  await click('history-mode')
  const lastEvent=await page.locator('#time-event option').last().getAttribute('value')
  await page.selectOption('#time-event',lastEvent)
  await page.waitForSelector('#time-list li:nth-child(6)')
  await shot('history')
  await click('panorama-mode')
  await click('build-mode');await click('build-dismiss')
  await shot('builder')
  await page.selectOption('#build-kind','Tianzhou5')
  await page.click('#build-attach summary');await click('build-attach-preview')
  await page.waitForSelector('#build-accept')
  await shot('attach');await click('build-cancel')
  await page.click('#build-attach summary')
  await click('build-robot')
  await page.selectOption('#arm-kind','pair')
  await page.waitForSelector('#arm-joints input')
  await shot('robot')
  await click('arm-close');await click('build-enter')
  await page.waitForSelector('#room-walk:not([hidden])')
  await page.selectOption('#observation',{label:language==='en'?'Workstation':'工作台'})
  await shot('cabin')
  await click('exit');await click('panorama-mode')
  await click('sim-mode-open');await page.selectOption('#sim-task','0')
  await shot('setup');await click('sim-create')
  await page.waitForSelector('#sim-panel')
  await shot('flight')
  await click('sim-lab');await page.waitForSelector('#lab-result')
  await shot('experiment')
  if(!forReadme)for(const ext of ['json','csv']){
    const download=page.waitForEvent('download')
    await click('lab-'+ext)
    const file=await download
    if(ext==='json')verifyExperiment(JSON.parse(await readFile(await file.path(),'utf8')))
    await file.saveAs(resolve(dest,'..','orbit-comparison.'+ext))
  }
  await click('lab-close')
  await page.locator('#sim-sections button').filter({hasText:language==='en'?'Orbit':'轨道'}).click()
  await shot('attitude')
  await click('sim-back')
  await page.setViewportSize({width:390,height:844})
  await page.reload();await page.waitForSelector('#enter:enabled')
  await shot('narrow')
  await click('data-open')
  await shot('narrow-data')
  await click('data-close')
  await click('history-mode');await page.selectOption('#time-event',lastEvent)
  await page.waitForSelector('#time-list li:nth-child(6)')
  await shot('narrow-history')
  await click('build-mode');await page.waitForSelector('#build-panel')
  await shot('narrow-builder')
  await click('sim-mode-open');await page.waitForSelector('#sim-setup')
  await shot('narrow-setup');await click('sim-create')
  await page.waitForSelector('#sim-panel')
  await shot('narrow-flight')
  await click('sim-lab');await page.waitForSelector('#lab-result')
  await shot('narrow-experiment');await click('lab-close')
  await click('help-open');await page.waitForSelector('#guide-entries h3')
  await page.fill('#guide-search',language==='en'?'orbit epoch':'轨道 历元')
  await shot('narrow-knowledge')
  assert.deepEqual(errors,[])
  console.log(shots.length,'screenshots of',revision)
  const {workingTreeChanges,entrySHA256}=await buildIdentity(outDir)
  await writeFile(dest+'/index.json',JSON.stringify({revision,language,workingTreeChanges,entrySHA256,shots,browser:browser.version(),date:new Date().toISOString()},null,2)+'\n')
}finally{await browser.close();await server.close()}
