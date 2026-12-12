// Temporary phone QA for a compiled static build only. No source tree, uploads
// or remote callbacks. Bind one LAN address, serve a fixed read-only snapshot.
import {createServer} from 'node:http'
import {readFile,readdir} from 'node:fs/promises'
import {randomBytes} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {extname,relative,resolve} from 'node:path'

const ip=process.argv[2]
const allowed=Object.values(networkInterfaces()).flat().some(n=>n.address===ip&&n.family==='IPv4')
if(!allowed||!/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(ip))throw Error('请指定本机局域网 IPv4 地址')
const root=resolve('dist')
const prefix='/'+randomBytes(12).toString('base64url')+'/'
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8','.glb':'model/gltf-binary',
  '.json':'application/json','.png':'image/png','.svg':'image/svg+xml'}
const files=new Map()
for(const file of await readdir(root,{recursive:true,withFileTypes:true})){
  if(!file.isFile())continue
  const path=resolve(file.parentPath,file.name)
  const type=types[extname(path)]
  if(!type)continue
  const key=relative(root,path).replaceAll('\\','/')
  files.set(prefix+key,{data:await readFile(path),type})
}
files.set(prefix,files.get(prefix+'index.html'))
const server=createServer((req,res)=>{
  const file=files.get(req.url.split('?')[0])
  if(!file||!['GET','HEAD'].includes(req.method)){
    res.writeHead(404);res.end();return
  }
  res.writeHead(200,{'Content-Type':file.type,'Content-Length':file.data.length,'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'})
  res.end(req.method==='HEAD'?undefined:file.data)
})
server.listen(5192,ip,()=>console.log('http://'+ip+':5192'+prefix+'?benchmark=1'))
setTimeout(()=>server.close(),90*60000).unref()
