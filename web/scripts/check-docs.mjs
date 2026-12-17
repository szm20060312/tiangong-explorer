import {existsSync} from 'node:fs'
import {basename, dirname, join, relative, resolve, sep} from 'node:path'
import {documentFiles,root,guides,wiki,text} from './documents.mjs'
import {parseTopic} from '../src/knowledge/library.ts'

const titleId = title => title.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu,'').replaceAll(' ','-')

export function checkDocs() {
  const problems = []
  const {publicFiles,englishFiles,sources}=documentFiles()
  const page = text(join(wiki,'README.md'))
  const ids = new Set()
  const sections = new Map()
  let entries = 0, links = 0, translations = 0
  for (const file of [...publicFiles,...englishFiles]) {
    const id = basename(file,'.md')
    const en = dirname(file) !== guides
    if(!en)ids.add(id)
    if (!/^[a-z][a-z0-9-]*$/.test(id)) problems.push('主题 ID 需用小写英文、数字或连字符 ' + id)
    if (!en&&(!page.includes('web/knowledge/'+id+'.md)') || !page.includes('?guide='+id+'`')))
      problems.push('未在知识库首页登记 ' + id)
    const article = text(file)
    if (/^#(?!#) /gm.test(article.slice(article.indexOf('\n'))) || /^###|^\s*<|!?(?:\[[^\]]+\]\()|^\s*\|/m.test(article))
      problems.push('含阅读器不支持的 Markdown 结构 ' + id)
    try {
      const topic = parseTopic(id,article)
      if(en){
        if(sections.get(id)!==topic.entries.length)problems.push('中英文条目数量不一致 '+id)
        if(/[\u3400-\u9fff]/.test(article))problems.push('英文文章含未翻译文本 '+id)
        translations += topic.entries.length
      }else{
        entries += topic.entries.length
        sections.set(id,topic.entries.length)
      }
      if (new Set(topic.entries.map(e => e.title)).size !== topic.entries.length) problems.push('条目标题重复 ' + id)
    } catch (error) { problems.push(String(error)) }
  }
  for(const id of ids)if(!englishFiles.includes(join(guides,'en',id+'.md')))problems.push('缺少英文文章 '+id)
  for (const [,id] of page.matchAll(/\?guide=([a-z0-9-]+)/g)) {
    if (!ids.has(id)) problems.push('主题不存在 ' + id)
  }
  for (const source of sources) {
    const markdown = text(source).replace(/^```[^\n]*\n[\s\S]*?^```/gm,'').replace(/`[^`\n]+`/g,'')
    for (const [,href] of markdown.matchAll(/!?\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
      if (/^(?:[a-z]+:|\/\/)/i.test(href)) continue
      const [path,anchor] = decodeURIComponent(href).split('#')
      const target = path ? resolve(dirname(source),path) : source
      const location = relative(root,source) + ' → ' + href
      links++
      if (relative(root,target).startsWith('..'+sep) || !existsSync(target)) problems.push('链接失效 ' + location)
      else if (anchor && target.endsWith('.md')) {
        const titles = [...text(target).matchAll(/^#+ (.+)$/gm)].map(match => titleId(match[1]))
        if (!titles.includes(anchor)) problems.push('标题锚点不存在 ' + location)
      }
    }
  }
  return {documents:sources.length, links, articles:publicFiles.length, entries, translations, problems}
}

if (import.meta.main) {
  const report=checkDocs()
  console.log('文档 %d 篇 · 本地链接 %d 条 · 站内知识库 %d 个主题 · 中文 %d 条 · 英文 %d 条',
    report.documents,report.links,report.articles,report.entries,report.translations)
  if (report.problems.length) {
    console.error(report.problems.join('\n'))
    process.exitCode=1
  }
}
