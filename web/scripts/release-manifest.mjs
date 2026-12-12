// Canonical local release, optionally followed by a read-only public comparison.
import {createHash} from 'node:crypto'
import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {request} from 'playwright'
const version=process.argv[2]
assert.match(version??'',/^v\d+\.\d+\.\d+(?:-rc\.\d+)?$/)
const folder=path.resolve('../演示版本',version),root=path.join(folder,'dist')
const commit=(await readFile(path.join(folder,'commit.txt'),'utf8')).trim()
const sha=b=>createHash('sha256').update(b).digest('hex')
const manifest={version,commit,bytes:0,files:[]}
const names=(await readdir(root,{recursive:true,withFileTypes:true})).filter(f=>f.isFile())
  .map(f=>path.relative(root,path.join(f.parentPath,f.name)).split(path.sep).join('/')).sort()
for(const name of names){
  const body=await readFile(path.join(root,name))
  manifest.files.push({name,bytes:body.length,sha256:sha(body)})
  manifest.bytes+=body.length
}
const hash=sha(Buffer.from(manifest.files.map(f=>f.sha256+'  ./'+f.name+'\n').join('')))
manifest.treeSha256=hash
const html=await readFile(path.join(root,'index.html'),'utf8')
for(const [,file] of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g))assert.ok(names.includes(file),file)
for(const required of ['orbit/hyg.json','orbit/overview.webp','orbit/HYG-LICENSE.txt','orbit/SATELLITE-LICENSE.txt','orbit/TSOFA-LICENSE.txt',
  'tiangong/LICENSES/CC-BY-4.0.txt','tiangong/LICENSES/MIT.txt','tiangong/README.txt','tiangong/extensions/README.txt'])
  assert.ok(names.includes(required),required)
assert.equal(names.filter(x=>x.endsWith('.jpg')).length,5)
assert.equal(names.filter(x=>x.endsWith('.glb')).length,32)
const reports=path.resolve('../docs/qa',version)
await mkdir(reports,{recursive:true})
await writeFile(path.join(reports,'manifest.json'),JSON.stringify(manifest,null,2)+'\n')
console.log(version,names.length,'files',manifest.bytes,'bytes',hash)
if(process.env.TEST_SITE_URL){
  const base=new URL(process.env.TEST_SITE_URL)
  assert.equal(base.protocol,'https:')
  assert.ok(base.href.endsWith('/'))
  const http=await request.newContext({baseURL:base.href,extraHTTPHeaders:{'Cache-Control':'no-cache'}})
  const live={url:base.href,date:new Date().toISOString(),commit,checked:[]}
  try{
    const sample=manifest.files.filter(f=>/^assets\//.test(f.name)||f.name.endsWith('.txt')||
      ['index.html','tiangong/lite/tiangong-t.glb','tiangong/history.html','orbit/hyg.json','orbit/overview.webp','tiangong/extensions/Xuntian-lite.glb'].includes(f.name))
    for(const file of sample){
      const res=await http.get((file.name==='index.html'?'./':file.name)+'?release='+commit.slice(0,12),{timeout:120000,maxRetries:2})
      assert.ok(res.ok(),file.name+' HTTP '+res.status())
      const digest=sha(await res.body())
      assert.equal(digest,file.sha256,file.name)
      live.checked.push(file.name)
      await res.dispose()
    }
    await writeFile(path.join(reports,'public-hash.json'),JSON.stringify(live,null,2)+'\n')
    console.log(live.checked.length,'public hashes match')
  }finally{await http.dispose()}
}
