import {test,expect} from '@playwright/test'
import {readdir,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import path from 'node:path'

test('全套静态资产与署名逐文件一致',async({request,baseURL})=>{
  const root=path.resolve('public/tiangong')
  const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
  for(const file of await readdir(root,{recursive:true,withFileTypes:true})){
    if(!file.isFile())continue
    const local=path.join(file.parentPath,file.name)
    const relative=path.relative(root,local).split(path.sep).join('/')
    const response=await request.get(new URL('tiangong/'+relative,baseURL).href)
    expect(response.ok(),relative).toBe(true)
    expect(hash(await response.body()),relative).toBe(hash(await readFile(local)))
  }
})
