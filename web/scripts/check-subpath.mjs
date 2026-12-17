// Exercise the compiled site below a project path, as on repository Pages.
// Serve the unmodified relative-path build so accidental root URLs fail.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {preview} from 'vite'
import {buildIdentity} from './qa-report.mjs'

const host='127.0.0.1', base='/tiangong-explorer/'
const server=await preview({configFile:false,base,appType:'mpa',
  build:{outDir:'dist'},preview:{host,port:0,open:false}})
try {
  const {port}=server.httpServer.address()
  const url='http://'+host+':'+port+base
  const response=await fetch(url)
  if(!response.ok)throw Error('子目录首页未加载，状态码 '+response.status)
  const {entrySHA256}=await buildIdentity()
  console.log('本地子目录',url,'入口 SHA-256',entrySHA256)
  const cli=fileURLToPath(import.meta.resolve('@playwright/test/cli'))
  const child=spawn(process.execPath,[cli,'test',...process.argv.slice(2)],{
    env:{...process.env,TEST_SITE_URL:url},stdio:'inherit',windowsHide:true,
  })
  const [exitCode]=await once(child,'close')
  process.exitCode=exitCode??1
} finally {
  await server.close()
}
