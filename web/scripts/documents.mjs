import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

export const root=fileURLToPath(new URL('../../',import.meta.url))
export const docs=join(root,'docs'), wiki=join(docs,'知识库'), guides=join(root,'web','knowledge')
export const text=file=>readFileSync(file,'utf8').replace(/^\uFEFF/,'')
const names=dir=>readdirSync(dir).filter(name=>name.endsWith('.md')).sort().map(name=>join(dir,name))

export function documentFiles(){
  const publicFiles=names(guides)
  const englishFiles=names(join(guides,'en'))
  const current=[
    ...names(wiki), ...publicFiles, ...englishFiles,
    ...['README.md','README.en.md','PRODUCT.md','docs/开发手册.md','docs/操作指南.md','docs/重构记录.md'].map(name=>join(root,name)),
  ]
  const references=names(docs).filter(path=>!current.includes(path))
  return {publicFiles,englishFiles,current,references,sources:[...current,...references]}
}
