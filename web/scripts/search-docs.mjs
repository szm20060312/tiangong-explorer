import {basename, relative, sep} from 'node:path'
import {parseArgs} from 'node:util'
import {searchTopics} from '../src/knowledge/library.ts'
import {documentFiles,root,text} from './documents.mjs'

// Developer notes stay local. Only web/knowledge is imported by the website.
function indexFile(file) {
  const topic = {id:relative(root,file).split(sep).join('/'), title:basename(file,'.md'), entries:[]}
  let fenced=false
  const lines=text(file).split(/\r?\n/)
  for(const [line,raw] of lines.entries()){
    if(raw.trimStart().startsWith('```'))fenced=!fenced
    if(fenced||!raw.trim())continue
    const title=raw.match(/^(#+)\s+(.+)$/)
    if(title){
      if(title[1]==='#')topic.title=title[2]
      topic.entries.push({title:title[2],line:line+1,paragraphs:[]})
    }else if(topic.entries.length)topic.entries.at(-1).paragraphs.push(raw)
  }
  return topic
}

export function searchDocs(query,all=false) {
  const {current,references}=documentFiles()
  const find=(files,section)=>searchTopics(files.map(indexFile),query).map(({topic,entry})=>({
    path:topic.id, line:entry.line, title:entry.title, section,
  }))
  const results=find(current,'当前')
  if(all)results.push(...find(references,'专题与归档'))
  return results
}

if(import.meta.main) {
  const {values,positionals}=parseArgs({options:{all:{type:'boolean'},help:{type:'boolean'}},allowPositionals:true})
  if(values.help||!positionals.length) {
    console.log('用法 npm run docs:search -- 关键词 [关键词] [--all]')
    console.log('同时匹配多个词。--all 追加版本专题与归档，路径相对于仓库根目录。')
  } else {
    const results=searchDocs(positionals.join(' '),values.all)
    for(const hit of results)console.log('['+hit.section+'] '+hit.title+'  '+hit.path+'#L'+hit.line)
    console.log('命中 '+results.length+' 个章节'+(!values.all?'。加 --all 可包含版本专题与归档。':'。'))
  }
}
