/** Small, text-only convention shared by the repository and the in-app reader. */
export type Topic = {id: string; title: string; entries: Entry[]}
export type Entry = {title: string; paragraphs: string[]}
export type SearchHit = {topic: Topic; entry: Entry; score: number}

export function parseTopic(id: string, text: string): Topic {
  const [heading, ...lines] = text.trim().split(/\r?\n/)
  if (!/^# .+/.test(heading)) throw Error(id + ' 缺少主题标题')
  const entries: Entry[] = []
  for (const line of lines.map(s => s.trim()).filter(Boolean)) {
    if (line.startsWith('## ')) entries.push({title:line.slice(3), paragraphs:[]})
    else if (entries.length) entries.at(-1)!.paragraphs.push(line)
    else throw Error(id + ' 请先写二级标题')
  }
  if (!entries.length || entries.some(e => !e.title || !e.paragraphs.length)) throw Error(id + ' 有空条目')
  return {id, title:heading.slice(2), entries}
}

const normal = (str: string) => str.normalize('NFKC').toLowerCase().replace(/[*`\s·]/g,'')
export function searchTopics(topics: Topic[], query: string) {
  const words = [...new Set(query.trim().split(/\s+/).map(normal).filter(Boolean))]
  if (!words.length) return []
  const hits: SearchHit[] = []
  for (const topic of topics) for (const entry of topic.entries) {
    const title = normal(entry.title), group = normal(topic.title), body = normal(entry.paragraphs.join('\n'))
    const weights = words.map(w => title.includes(w) ? 4 : group.includes(w) ? 2 : body.includes(w) ? 1 : 0)
    if (weights.every(Boolean)) hits.push({topic, entry, score:weights.reduce<number>((a,b) => a+b,0)})
  }
  return hits.sort((a,b) => b.score - a.score)
}

export function suggestedTopic(mode: string | undefined, inside: boolean, usingArm: boolean) {
  if (inside || usingArm) return 'cabin'
  if (mode === 'simulation') return 'simulate'
  if (mode === 'history' || mode === 'build') return mode
  return 'observe'
}
