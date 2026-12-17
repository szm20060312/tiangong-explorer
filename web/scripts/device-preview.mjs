// Temporary phone QA for a compiled static build only. No source tree, uploads
// or remote callbacks. Bind one LAN address, serve a fixed read-only snapshot.
import {createServer} from 'node:http'
import {readFile,readdir} from 'node:fs/promises'
import {randomBytes} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {extname,relative,resolve} from 'node:path'

const ip=process.argv[2]
const allowed=Object.values(networkInterfaces()).flat().some(n=>n.address===ip&&n.family==='IPv4')
if(!allowed||!/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\.|^127\.0\.0\.1$/.test(ip))throw Error('请指定本机局域网 IPv4 地址')
const root=resolve('dist')
const port=Number(process.env.PREVIEW_PORT??5192)
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('无效预览端口')
const key=process.env.PREVIEW_KEY??randomBytes(12).toString('base64url')
if(!/^[A-Za-z0-9_-]{16}$/.test(key))throw Error('无效预览路径')
const prefix='/'+key+'/'
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8','.glb':'model/gltf-binary',
  '.json':'application/json','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'}
const files=new Map()
async function snapshot(dir,route){
  for(const file of await readdir(dir,{recursive:true,withFileTypes:true})){
    if(!file.isFile())continue
    const path=resolve(file.parentPath,file.name)
    const type=types[extname(path)]
    if(!type)continue
    const key=relative(dir,path).replaceAll('\\','/')
    files.set(route+key,{data:await readFile(path),type})
  }
  files.set(route,files.get(route+'index.html'))
}
const compare=process.argv.includes('--compare')
const v3=process.argv.includes('--v3')
const walkOnly=process.argv.includes('--walk')
async function addWalk(example){
  const walk=await readFile(new URL('./device-walk.html',import.meta.url))
  files.set(prefix+'walk/',{data:walk,type:types['.html']})
  files.set(prefix+'double-wentian.json',{data:await readFile(example),type:types['.json']})
}
if(walkOnly){
  await snapshot(root,prefix+'candidate/')
  await addWalk(new URL('../tests/support/double-wentian.json',import.meta.url))
}else if(v3){
  await snapshot(root,prefix+'viewer/')
  const landing=await readFile(new URL('./phone-v3.html',import.meta.url))
  files.set(prefix,{data:landing,type:types['.html']})
}else if(compare){
  await snapshot(resolve('../演示版本/v1.1.0-preview.1/dist'),prefix+'original/')
  const rc=resolve('../演示版本/v2.0.0-rc.2')
  await snapshot(process.argv.includes('--current')?root:resolve(rc,'dist'),prefix+'candidate/')
  await addWalk(resolve(rc,'double-wentian.json'))
  const landing=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>天宫 · 手机验收</title>
  <style>body{max-width:36rem;margin:2rem auto;padding:0 1.25rem;font:1rem/1.65 system-ui;color:#ecf5ff;background:#101721}
  h1{font-size:1.4rem}a{color:#b8e5ff;display:block;min-height:44px;font-weight:600}li{margin-bottom:.8rem}</style>
  <h1>中国空间站 · 手机验收</h1>
  <p>连接同一 Wi-Fi，固定刷新率和电源模式。两次均保持竖屏。请在设备型号和测试条件栏填写能确认的项目。</p>
  <a href="./walk/">只补操作记录 · 已测过帧时可直接进入</a>
  <ol><li><a href="./original/?benchmark=1">测量原高清版</a>首屏模型约 66.6 MB。点“测量本机帧时”，保持前台 90 秒。下载记录并保存为“高清版.json”。</li>
  <li><a href="./candidate/?benchmark=1&amp;quality=auto">测量新版自动画质</a>保持相同条件，重复测量，下载为“新版.json”。</li>
  <li><a href="./candidate/">验证横竖屏操作</a>双指缩放、播放并跳过一次历史事件。返回构型预览，复制 T 字到自由建造。分离问天并接入前向口，再从天和选择前向口，打开两侧门进入问天。</li>
  <li><a href="./double-wentian.json" download="double-wentian.json">下载电脑导出的双问天方案</a>在新版的自由建造里打开“方案管理 → 导入”。确认有两座问天，第一座接在第二座的自定义接口上。</li></ol>
  <p>测试页不上传结果。请将两份记录及操作情况发回原对话。完成后可关闭本页。</p></html>`
  files.set(prefix,{data:Buffer.from(landing),type:types['.html']})
}else await snapshot(root,prefix)
const server=createServer((req,res)=>{
  const file=files.get(req.url.split('?')[0])
  if(!file||!['GET','HEAD'].includes(req.method)){
    res.writeHead(404);res.end();return
  }
  res.writeHead(200,{'Content-Type':file.type,'Content-Length':file.data.length,'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'})
  res.end(req.method==='HEAD'?undefined:file.data)
})
server.listen(port,ip,()=>console.log('http://'+ip+':'+port+prefix+(walkOnly?'walk/':compare||v3?'':'?benchmark=1')))
setTimeout(()=>server.close(),(v3?720:90)*60000).unref()
