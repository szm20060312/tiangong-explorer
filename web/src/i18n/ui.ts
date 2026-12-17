/** Presentation only. IDs, form values, physics messages and persisted layouts
 * stay in the original format. Text and attribute bindings follow the lifetime
 * of their DOM nodes and can be repainted without replacing interactive nodes.
 */
export type Language = 'zh' | 'en'
const key = 'tiangong-language'
let current: Language = 'zh'
let english: ((value:string)=>string) | undefined
const originals = new WeakMap<Text,string>()
const attributes = new WeakMap<Element,Map<string,string>>()
const localAttributes = ['title','aria-label','aria-description','aria-valuetext','placeholder','label','data-port']
const listeners = new Set<() => void>()

export const locale = () => current
export const languageTag = () => current === 'en' ? 'en' : 'zh-CN'
export function onLanguageChange(action:()=>void) {
  listeners.add(action)
  return () => listeners.delete(action)
}

export function preferredLanguage(search:string, stored:string|null):Language {
  const explicit = new URLSearchParams(search).get('lang')?.toLowerCase().split('-')[0]
  if (explicit === 'zh' || explicit === 'en') return explicit
  return stored === 'en' ? 'en' : 'zh'
}

export function t(source:string) {
  return current === 'en' && english ? english(source) : source
}

export function source(node:Node):string {
  if (node.nodeType === Node.TEXT_NODE) return originals.get(node as Text) ?? node.textContent ?? ''
  if (!node.firstChild) return ''
  if (node.childNodes.length === 1) return source(node.firstChild)
  return [...node.childNodes].map(source).join('')
}

function bind(node:Text, value:string) {
  if (/[\u3400-\u9fff]/.test(value)) originals.set(node,value)
  else originals.delete(node)
  const translated = t(value)
  if (node.data !== translated) node.data = translated
}

export function text(node:Node, value:string) {
  const child=node.firstChild
  if (child instanceof Text && !child.nextSibling && (originals.get(child)??child.data)===value) return value
  // Preserve the viewer's textContent event contract for playback and status
  // observers. Repaint in place only when the language itself changes.
  node.textContent = t(value)
  if (node.firstChild instanceof Text && /[\u3400-\u9fff]/.test(value)) originals.set(node.firstChild,value)
  return value
}

export function part(value:string) {
  const node = document.createTextNode('')
  bind(node,value)
  return node
}

export function option(label:string, value:string) {
  const element = new Option('',value)
  text(element,label)
  return element
}

/** Keep an editable name exactly as the author typed it. Only the app's
 * generated Chinese placeholders have an English display form. */
export function defaultDesignName(name:string) {
  return /^(?:空间站方案|空白方案)(?: \d+)?(?: 副本)*$/.test(name) || name.startsWith('模拟副本 · ')
}

export function attr(node:Element, name:string, value:string) {
  let map = attributes.get(node)
  if (!map) { map=new Map(); attributes.set(node,map) }
  map.set(name,value)
  const translated = t(value)
  if (node.getAttribute(name) !== translated) node.setAttribute(name,translated)
}

export function sourceAttr(node:Element, name:string) {
  return attributes.get(node)?.get(name) ?? node.getAttribute(name) ?? ''
}

/** Bind trusted template text once. No scanning or rewriting of user input. */
function visit(root: Node, initial: boolean) {
  const walker = document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,{
    acceptNode(node){
      if (node instanceof Element && node.matches('script,style,noscript,template,[data-language-switch]'))
        return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    }
  })
  let node: Node | null
  while ((node=walker.nextNode())) {
    if (node instanceof Text) {
      const value = initial ? node.data : originals.get(node)
      if (value && /[\u3400-\u9fff]/.test(value)) bind(node,value)
    } else if (node instanceof Element) {
      if (initial) {
        for (const name of localAttributes) {
          const value = node.getAttribute(name)
          if (value && /[\u3400-\u9fff]/.test(value)) attr(node,name,value)
        }
      } else {
        attributes.get(node)?.forEach((value,name)=>{
          if (node instanceof Element && node.hasAttribute(name)) attr(node,name,value)
        })
      }
    }
  }
}

export function mount(parent:Element, markup:string) {
  const template = document.createElement('template')
  template.innerHTML = markup
  visit(template.content,true)
  for(const link of template.content.querySelectorAll<HTMLAnchorElement>('a[href$="/README.txt"]'))
    referenceLink(link,link.getAttribute('href')!)
  parent.append(template.content)
}

function syncControls() {
  const en = current === 'en'
  document.documentElement.lang = languageTag()
  for (const control of document.querySelectorAll<HTMLButtonElement>('[data-language-switch]')) {
    control.lang = en ? 'zh-CN' : 'en'
    control.textContent = en ? '中文' : 'EN'
    control.title = en ? '切换到中文' : 'Switch to English'
    control.setAttribute('aria-label',control.title)
  }
  // Keep the current event's fragment when changing language.
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-history-link]'))
    link.href = historyLink(link.hash)
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href$="/README.txt"], a[href$="/README.en.txt"]'))
    referenceLink(link,link.getAttribute('href')!)
}

export function referenceLink(link:HTMLAnchorElement,url:string){
  link.href=url.replace(/\/README(?:\.en)?\.txt$/,current==='en'?'/README.en.txt':'/README.txt')
}

export function historyLink(hash='') {
  return './tiangong/history'+(current === 'en'?'.en':'')+'.html'+hash
}

let pending = false
export async function changeLanguage(next:Language, explicit=true) {
  if (pending) return
  pending = true
  try {
    if (next === 'en' && !english) english=(await import('./english.ts')).translate
    current=next
    visit(document.body,false)
    visit(document.querySelector('title')!,false)
    const description = document.querySelector('meta[name="description"]')
    if (description) attr(description,'content',sourceAttr(description,'content'))
    syncControls()
    if (explicit) {
      try { localStorage.setItem(key,current) } catch { /* Private browsing. */ }
      const url = new URL(location.href)
      url.searchParams.set('lang',current)
      try { window.history.replaceState(window.history.state,'',url) } catch { /* Sandboxed embed. */ }
    }
    for (const update of listeners) update()
  } finally { pending=false }
}

export async function initializeLanguage() {
  let saved: string|null = null
  try { saved=localStorage.getItem(key) } catch { /* Use the URL or Chinese. */ }
  visit(document.body,true)
  visit(document.querySelector('title')!,true)
  const description=document.querySelector('meta[name="description"]')
  if (description) attr(description,'content',description.getAttribute('content')!)
  const toggle=document.querySelector<HTMLButtonElement>('#language-switch')!
  const report=() => {
    const message='English could not load. Check the connection and try again.'
    document.getElementById('language-error')!.textContent=message
  }
  document.addEventListener('click',event=>{
    if (!(event.target instanceof Element) || !event.target.closest('[data-language-switch]'))return
    document.getElementById('language-error')!.textContent=''
    void changeLanguage(current==='zh'?'en':'zh').catch(report)
  })
  await changeLanguage(preferredLanguage(location.search,saved),false).catch(report)
  toggle.disabled=false
}
