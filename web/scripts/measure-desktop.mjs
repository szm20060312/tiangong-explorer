import { chromium } from 'playwright'
import { preview } from 'vite'
import { writeFile, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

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
  await page.goto('http://127.0.0.1:5186/?benchmark=1',{waitUntil:'domcontentloaded'})
  await page.getByRole('button',{name:/测量本机帧时/}).click({timeout:180000})
  const link=page.locator('a[download]')
  await link.waitFor({state:'visible',timeout:150000})
  const report=await link.evaluate(async a=>(await fetch(a.href)).json())
  report.assets=await page.evaluate(()=>performance.getEntriesByType('resource')
    .filter(entry=>/\/assets\/.*\.js$|\/tiangong-t\.glb$/.test(entry.name))
    .map(entry=>({path:new URL(entry.name).pathname,transferBytes:entry.transferSize,
      decodedBytes:entry.decodedBodySize,durationMs:entry.duration})))
  report.platform=os.type()+' '+os.release()
  report.cpu=os.cpus()[0].model
  report.profile='Built static site, desktop headless Chrome, 10 Mbps, 100 ms, cold cache'
  const dir=path.resolve('../docs/qa')
  await mkdir(dir,{recursive:true})
  await writeFile(path.join(dir,'desktop-original.json'),JSON.stringify(report,null,2)+'\n')
  console.log('First frame (ms)',report.firstFrameMs,'P95 (ms)',report.runs.map(r=>r.p95Ms))
} finally {
  await browser?.close()
  await server.close()
}
