import {parseTopic, searchTopics, suggestedTopic, type Topic, type Entry} from './library.ts'
import {drawIcons} from '../interface.ts'
import * as i18n from '../i18n/ui.ts'
import template from './reader.html?raw'
import './reader.css'

const files = import.meta.glob<string>('../../knowledge/*.md', {eager:true, query:'?raw', import:'default'})
const english = import.meta.glob<string>('../../knowledge/en/*.md', {eager:true, query:'?raw', import:'default'})
const preferred = ['observe', 'history', 'build', 'cabin', 'simulate', 'experiment', 'evidence', 'files']
const rank = (topic: Topic) => preferred.includes(topic.id) ? preferred.indexOf(topic.id) : preferred.length
const chapters=(source:Record<string,string>)=>Object.entries(source)
  .map(([file,text])=>parseTopic(file.split('/').at(-1)!.slice(0,-3),text))
  .sort((a,b)=>rank(a)-rank(b))
const library={zh:chapters(files),en:chapters(english)}

// Only strong text, shortcut keys and lists are formatted. The Markdown and
// the user's search query are never interpreted as HTML or executable URLs.
function inline(parent: HTMLElement, text: string) {
  for (const token of text.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    const length = token.startsWith('**') ? 2 : token.startsWith('`') ? 1 : 0
    if (!length) { parent.append(token); continue }
    const part = document.createElement(length === 2 ? 'strong' : 'kbd')
    part.textContent = token.slice(length, -length)
    parent.append(part)
  }
}

function article(entry: Entry, group?: string) {
  const section = document.createElement('section'), title = document.createElement('h3')
  title.textContent = (group ? group + ' · ' : '') + entry.title
  section.append(title)
  for (const line of entry.paragraphs) {
    const marker = line.match(/^(-|\d+\.) /)
    if (marker) {
      const type = marker[1] === '-' ? 'ul' : 'ol'
      if (section.lastElementChild?.localName !== type) section.append(document.createElement(type))
      const li = document.createElement('li')
      inline(li, line.slice(marker[0].length))
      section.lastElementChild!.append(li)
    } else {
      const p = document.createElement('p')
      inline(p, line)
      section.append(p)
    }
  }
  return section
}

export function createReader(dialog: HTMLDialogElement) {
  const shell = document.getElementById('guide-body')!
  shell.replaceChildren()
  i18n.mount(shell,template)
  drawIcons(shell)
  const search = dialog.querySelector<HTMLInputElement>('#guide-search')!
  const list = dialog.querySelector<HTMLElement>('#guide-topics')!
  const body = dialog.querySelector<HTMLElement>('#guide-entries')!
  const count = dialog.querySelector<HTMLElement>('#guide-count')!
  const clear = dialog.querySelector<HTMLButtonElement>('#guide-clear')!
  let topics=library[i18n.locale()]
  let current: Topic = topics[0]
  function render() {
    const query = search.value.trim()
    const hits = query ? searchTopics(topics, query) : []
    for (const button of list.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(!query && button.value === current.id))
    }
    clear.hidden = !search.value
    const n=query?hits.length:current.entries.length
    count.textContent=i18n.locale()==='en'
      ? query ? n+(n===1?' match':' matches') : current.title+' · '+n+(n===1?' section':' sections')
      : query ? '找到 ' + n + ' 条' : current.title + ' · ' + n + ' 条'
    body.replaceChildren(...(query ? hits.map(({entry,topic}) => article(entry, topic.title)) :
      current.entries.map(entry => article(entry))))
    if (query && !hits.length) {
      const empty = document.createElement('p')
      empty.className = 'guide-empty'
      empty.textContent = i18n.t('没有找到相关条目。试试“对接”“轨道”或“存档”，也可以按主题浏览。')
      body.append(empty)
    }
    body.scrollTop = 0
  }
  function show(topic: Topic) {
    search.value = ''
    current = topic
    render()
    const button = list.querySelector<HTMLButtonElement>('[aria-pressed=true]')
    if (button) list.scrollLeft = button.offsetLeft - 9
  }
  function refreshDirectory(){
    topics=library[i18n.locale()]
    current=topics.find(topic=>topic.id===current.id)??topics[0]
    list.replaceChildren(...topics.map(topic=>{
      const button = document.createElement('button')
      button.value = topic.id
      button.textContent = topic.title
      button.setAttribute('aria-controls','guide-entries')
      button.onclick = () => show(topic)
      return button
    }))
    render()
  }
  refreshDirectory()
  i18n.onLanguageChange(refreshDirectory)
  search.oninput = render
  clear.onclick = () => { show(current); search.focus() }
  return (focusSearch = false, id?: string) => {
    const main = document.querySelector('main')!
    const context = id ?? suggestedTopic(main.dataset.mode, main.classList.contains('inside'), main.classList.contains('operating-arm'))
    show(topics.find(t => t.id === context) ?? topics[0])
    if (focusSearch) search.focus()
  }
}
