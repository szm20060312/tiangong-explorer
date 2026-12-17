import * as i18n from './i18n/ui.ts'
import {events, describe, type HistoryEvent} from './missions.ts'

const simplify = (text:string) => text.normalize('NFKC').toLowerCase()
  .replace(/(\d{4})[-年/.](\d{1,2})(?:[-月/.](\d{1,2}))?/g,
    (_,year:string,month:string,day?:string) => year + month.padStart(2,'0') + (day?.padStart(2,'0') ?? ''))
  .replace(/[\s·\-./年月日号]/g,'')
function searchable(event:HistoryEvent) {
  const aliases = event.id.startsWith('SZ') ? '神舟' + event.id.slice(2)
    : event.id.startsWith('TZ') ? '天舟' + event.id.slice(2) : ''
  const action = event.kind === 'transfer' ? '转位' : event.kind === 'relocate' ? '换口' : ''
  return [event.time.slice(0,10),event.id,aliases,action,describe(event),event.note ?? ''].map(simplify)
}
const index = events.map(searchable)
let englishIndex:string[][]|undefined
export function findEvents(query:string) {
  const terms = query.trim().normalize('NFKC').replace(/(神舟|天舟|shenzhou|tianzhou|sz|tz)[\s-]+(?=\d)/gi,'$1')
    .replace(/(\d)\s*([年月])\s*(?=\d)/g,'$1$2').replace(/(\d)\s+日/g,'$1日')
    .split(/\s+/).map(simplify).filter(Boolean)
  if (!terms.length) return []
  if (i18n.locale()==='en') englishIndex??=events.map((event,i)=>[...index[i],simplify(i18n.t(describe(event))),simplify(i18n.t(event.note??'')),simplify(i18n.t(event.kind==='transfer'?'转位':event.kind==='relocate'?'换口':''))])
  const rows=i18n.locale()==='en'&&englishIndex?englishIndex:index
  return rows.flatMap((fields,i) => terms.every(term => fields.some(field => field.includes(term))) ? [i] : [])
}

/** Search is local to the event index. Avoid preparing models until a hit is chosen. */
export function historySearch(jump:(i:number)=>void) {
  const input = document.querySelector<HTMLInputElement>('#time-search')!
  const toggle = document.querySelector<HTMLButtonElement>('#time-find')!
  const panel = document.getElementById('time-search-panel')!
  const count = document.getElementById('time-matches')!
  const results = document.getElementById('time-results')!
  const list = () => [...results.querySelectorAll('button')]
  function expand(show:boolean, focus = true) {
    panel.hidden = !show
    toggle.setAttribute('aria-expanded',String(show))
    if (show) {
      panel.parentElement!.scrollTop = 0
      input.focus()
      input.select()
      render()
    } else if (focus) toggle.focus()
  }
  function render() {
    const hits = findEvents(input.value)
    i18n.text(count, !input.value.trim() ? '可用日期、船名、端口或任务编号检索全部事件。' :
      hits.length ? '找到 ' + hits.length + ' 条。选择一条即可跳转。' : '未找到事件。试试“神舟15”或“转位”。')
    results.replaceChildren(...hits.map(i => {
      const li = document.createElement('li'), button = document.createElement('button')
      const date = document.createElement('time')
      date.dateTime = events[i].time
      i18n.text(date, events[i].time.slice(0,10))
      button.append(date,i18n.part(describe(events[i])))
      button.value = String(i)
      button.onclick = () => { expand(false); jump(i) }
      li.append(button)
      return li
    }))
    results.scrollTop = 0
  }
  toggle.onclick = () => expand(!!panel.hidden)
  input.oninput = render
  i18n.onLanguageChange(()=>{if(!panel.hidden)render()})
  panel.onkeydown = e => {
    if (e.isComposing) return
    const buttons = list()
    if (e.key === 'Escape') { e.preventDefault(); expand(false) }
    if (e.key === 'Enter' && e.target === input) { e.preventDefault(); buttons[0]?.click() }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = buttons.indexOf(e.target as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)
      if (next < 0) input.focus()
      else buttons[next]?.focus()
    }
  }
  return {close:() => expand(false,false)}
}
