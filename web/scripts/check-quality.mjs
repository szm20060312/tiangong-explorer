// Deterministic controller test. Synthetic frame timestamps are not phone measurements.
import {chromium} from 'playwright'
import {preview} from 'vite'
import {writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const server=await preview({preview:{host:'127.0.0.1',port:5187,strictPort:true}})
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
try{
  const page=await browser.newPage({hasTouch:true,isMobile:true,deviceScaleFactor:2,
    viewport:{width:412,height:880},reducedMotion:'reduce'})
  await page.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window)
    let last=-1,time=0
    window.intervalMs=16.67
    window.requestAnimationFrame=cb=>raf(t=>{
      if(last!==t){last=t;time+=window.intervalMs}
      cb(time)
    })
  })
  const profile=()=>page.locator('#view').evaluate(canvas=>({
    quality:document.querySelector('#quality').value,
    label:document.querySelector('#quality-status').textContent,
    simulatedIntervalMs:window.intervalMs,ratio:canvas.width/canvas.clientWidth
  }))
  await page.goto('http://127.0.0.1:5187/')
  await page.waitForSelector('#enter:enabled')
  await page.selectOption('#module-select','Wentian')
  await page.click('#tools')
  await page.click('#inspect')
  await page.waitForFunction(()=>document.querySelector('#quality-status').value.includes('就绪'))
  const first=await profile()
  await page.evaluate(()=>{window.intervalMs=50})
  await page.keyboard.down('a')
  await page.waitForFunction(()=>document.querySelector('#quality-status').value.includes('降低'),null,{timeout:10000})
  const reduced=await profile()
  await page.evaluate(()=>{window.intervalMs=16.67})
  await page.keyboard.up('a')
  await page.keyboard.down('d')
  await page.waitForFunction(()=>document.querySelector('#view').width/document.querySelector('#view').clientWidth>1.4
    &&!document.querySelector('#quality-status').textContent.includes('降低'),null,{timeout:25000})
  await page.keyboard.up('d')
  const recovered=await profile()
  assert.ok(first.ratio>1.4&&reduced.ratio===1&&recovered.ratio>1.4)
  const report={revision,source:'Emulated touch device with controlled frame timestamps',first,reduced,recovered}
  await writeFile('../docs/qa/quality-control-'+revision+'.json',JSON.stringify(report,null,2)+'\n')
  console.log(report)
}finally{await browser.close();await server.close()}
