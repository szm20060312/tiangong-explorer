import { chromium } from 'playwright'
import { preview } from 'vite'
import { writeFile, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { buildIdentity } from './qa-report.mjs'

const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const suffix=process.argv[2]??new Date().toISOString().replace(/[:.]/g,'-')
if(!/^[a-zA-Z0-9_-]+$/.test(suffix))throw Error('Use a unique report name with letters, digits, underscores or hyphens')
const dir=path.resolve(process.env.QA_DIR??'../docs/qa')
const output=path.resolve(dir,'desktop-'+suffix+'.json')
function displayProfile(){
  if(process.platform!=='win32')return {refreshHz:process.env.DISPLAY_HZ,power:process.env.POWER_MODE}
  const power=execFileSync('powercfg',['/getactivescheme'],{encoding:'utf8'}).match(/[a-f0-9-]{36}/i)?.[0]
  const refreshHz=execFileSync('powershell.exe',['-NoProfile','-Command',
    '(Get-CimInstance Win32_VideoController).CurrentRefreshRate | Where-Object { $_ -gt 1 }'],{encoding:'utf8'}).trim()
  return {power,refreshHz}
}
const before=displayProfile()

const server = await preview({ preview:{host:'127.0.0.1',port:5186,strictPort:true} })
let browser
try {
  browser = await chromium.launch({
    executablePath:process.env.CHROME_PATH||undefined,
    args: process.platform==='win32' ? ['--use-angle=d3d11'] : [],
  })
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  const network=await page.context().newCDPSession(page)
  await network.send('Network.enable')
  await network.send('Network.setCacheDisabled',{cacheDisabled:true})
  await network.send('Network.emulateNetworkConditions',{
    offline:false,latency:100,downloadThroughput:1_250_000,uploadThroughput:1_250_000,
  })
  const url=new URL('http://127.0.0.1:5186/?benchmark=1')
  if(process.env.QUALITY)url.searchParams.set('quality',process.env.QUALITY)
  // Exercise the normal page with real input first. Navigate again for the
  // three orbit samples so selection and damped drag cannot bias those runs.
  const normal=new URL(url)
  normal.searchParams.delete('benchmark')
  await page.goto(normal.href,{waitUntil:'domcontentloaded'})
  const select=page.locator('#module-select')
  await select.selectOption('Wentian',{timeout:180000})
  await page.locator('#selection-status').filter({hasText:'问天'}).waitFor()
  const view=()=>page.locator('#view').evaluate(async c=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    const gl=c.getContext('webgl2')
    const program=gl.getParameter(gl.CURRENT_PROGRAM)
    return Array.from(gl.getUniform(program,gl.getUniformLocation(program,'viewMatrix')))
  })
  const initial=await view()
  const box=await page.locator('#view').boundingBox()
  await page.mouse.move(box.x+box.width*.4,box.y+box.height*.5)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width*.5,box.y+box.height*.5,{steps:3})
  await page.mouse.up()
  if(JSON.stringify(initial)===JSON.stringify(await view()))throw Error('Camera did not change after drag')
  const interactiveMs=await page.evaluate(()=>performance.now())
  await page.goto(url.href,{waitUntil:'domcontentloaded'})
  await page.locator('#enter:enabled').waitFor({timeout:180000})
  await page.getByLabel('设备型号').fill(os.cpus()[0].model)
  await page.locator('#benchmark summary').click()
  for(const [key,value] of Object.entries({...before,network:'10 Mbps, 100 ms',cache:'cold',revision}))
    if(value)await page.locator('#benchmark input[name="'+key+'"]').fill(value)
  await page.locator('#benchmark summary').click()
  await page.getByRole('button',{name:/测量本机帧时/}).click({timeout:180000})
  const link=page.locator('#benchmark a[download]')
  await link.waitFor({state:'visible',timeout:150000})
  const report=await link.evaluate(async a=>(await fetch(a.href)).json())
  if(JSON.stringify(before)!==JSON.stringify(displayProfile()))throw Error('Power plan or display refresh rate changed during measurement')
  report.browserVersion=browser.version()
  report.selectAndOrbitMs=interactiveMs
  report.platform=os.type()+' '+os.release()
  report.cpu=os.cpus()[0].model
  report.profile='Built static site, desktop headless Chrome, 10 Mbps, 100 ms, cold cache'
  Object.assign(report,await buildIdentity())
  await mkdir(dir,{recursive:true})
  await writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  console.log(output,'First frame (ms)',report.firstFrameMs,'Select and orbit (ms)',interactiveMs,
    'Startup bytes',report.startupBytes,'P95 (ms)',report.runs.map(r=>r.p95Ms))
  // The light startup budget only applies to the explicit lite/auto profiles.
  const startupFailed=report.quality==='high'
    ? report.detailReadyMs==null||report.detailReadyMs>report.firstFrameMs
    : report.startupBytes>4500000||interactiveMs>5000
  if(startupFailed||report.runs.some(r=>r.p95Ms>20))process.exitCode=1
} finally {
  await browser?.close()
  await server.close()
}
