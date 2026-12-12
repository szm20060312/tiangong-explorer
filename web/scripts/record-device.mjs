// Copy only measurement data. Do not follow paths or URLs from a report.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const [source,slug]=process.argv.slice(2)
assert.match(slug??'',/^[a-z0-9-]+$/)
const bytes=await readFile(source)
const report=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))
const number=n=>Number.isFinite(n)&&n>=0
const text=value=>typeof value==='string'?value.slice(0,320):null
const pick=(object,fields)=>Object.fromEntries(fields.map(key=>[key,object[key]]))
assert.equal(report.schemaVersion,2)
assert.equal(report.runs.length,3)
assert.ok(number(report.firstFrameMs)&&number(report.startupBytes))
const output=pick(report,['schemaVersion','date','device','browser','gpu','orientation','quality','width','height','pixelRatio','firstFrameMs','startupBytes','detailReadyMs'])
for(const key of ['device','browser','gpu','orientation','quality','date'])output[key]=text(report[key])
for(const key of ['width','height','pixelRatio'])assert.ok(number(output[key]))
output.conditions=Object.fromEntries(['refreshHz','power','network','cache','revision'].map(k=>[k,text(report.conditions?.[k])]))
output.assets=report.assets.map(a=>{
  const path=a.path.match(/\/(?:assets|tiangong)\/[A-Za-z0-9._/-]+$/)?.[0]??(a.path==='/favicon.ico'?a.path:null)
  if(!path)return null
  const entry=pick(a,['transferBytes','decodedBytes','durationMs','startMs'])
  assert.ok(Object.values(entry).every(number))
  return {path,...entry}
}).filter(Boolean)
output.runs=report.runs.map(r=>{
  const run=pick(r,['frames','p95Ms','draws','triangles','geometries','textures'])
  assert.ok(Object.values(run).every(number)&&run.frames>0&&run.p95Ms>0)
  return run
})
output.originalSha256=createHash('sha256').update(bytes).digest('hex')
const folder=resolve('../docs/qa/mobile')
await mkdir(folder,{recursive:true})
await writeFile(resolve(folder,slug+'.json'),JSON.stringify(output,null,2)+'\n',{flag:'wx'})
console.log(slug,output.firstFrameMs,output.startupBytes,output.runs.map(r=>+r.p95Ms.toFixed(2)),
  output.assets.find(a=>a.path.endsWith('.js'))?.path,output.runs.every(r=>r.p95Ms<=33.3)?'P95 PASS':'P95 FAIL')
