import * as i18n from './i18n/ui.ts'
const icons:Record<string,string>={
  book:'<path d="M3 4.5q5-1.6 9 1.5 4-3.1 9-1.5v15q-5-1.6-9 1-4-2.6-9-1zM12 6v14.5"/>',
  ruler:'<path d="M3 7h18v10H3zM7 7v5m3-5v3m4-3v5m3-5v3"/>',
  clean:'<path d="M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M5 12q7-10 14 0-7 10-14 0Z"/><circle cx="12" cy="12" r="1.7"/>',
  axes:'<path d="M12 3v10l8 5m-8-5-8 5M9 6l3-3 3 3M8 19l-4-1 1-4m14 0 1 4-4 1"/>',
  search:'<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>',
  orbit:'<circle cx="12" cy="12" r="7.5"/><path d="M5.3 10C2 12 1 14.6 1.6 16.3c1.1 2.8 7.2 1.7 12.7-.9 6.1-2.9 9.2-6.2 8-8.1-.8-1.1-2.6-1.3-5.2-.8"/>',
  history:'<path d="M3 6v5h5M3 11a9 9 0 1 1 1.8 6M12 7v5l3.5 2.1"/>',
  build:'<path d="m12 2 8 4.5V16L12 21l-8-5V6.5zM4.1 6.7 12 11.4l8-4.7M12 11.4V21M8 4.3l8 4.9"/>',
  cube:'<path d="m12 2.5 8 4.6v9.5l-8 4.7-8-4.7V7.1zM4 7.1l8 4.7 8-4.7M12 11.8v9.5"/>',
  activity:'<path d="M2.5 12h5L11 3l4.2 18 3.1-9H22"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="m6 5 1.6 4 3-.2L12 11l3 .5 1.3 2.6-2.5 2.3-1.4 4.6M3.5 10l4.9 3.6.9 3M14 3.2l-.9 3.9 3.4 1.1 1.5-3M18 12l3-.5"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.2 9a2.8 2.8 0 1 1 4.2 2.4c-1 .6-1.4.9-1.4 2.2M12 16.8h.01"/>',
  fullscreen:'<path d="M3 9V4h6m6 0h6v5M3 15v5h6m6 0h6v-5"/>',
  exitFull:'<path d="M9 4v5H3m12-5v5h6M3 15h6v5m6 0v-5h6"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M7.5 3v4M16.5 3v4M7 14h2m3 0h2m-7 3h2"/>',
  enter:'<path d="M12 3h5.5A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5H12M3 12h11M9.5 7.5 14 12l-4.5 4.5"/>',
  down:'<path d="m6 9 6 6 6-6"/>',right:'<path d="m9 5 7 7-7 7"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',plus:'<path d="M5 12h14M12 5v14"/>',
  minus:'<path d="M5 12h14"/>',reset:'<path d="M4 10a8.4 8.4 0 1 1 .9 7M4 4v6h6"/>',
  focus:'<path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5"/><circle cx="12" cy="12" r="3.8"/>',
  move:'<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
  label:'<path d="M3 4h8l10 10-7 7L3 10.5z"/><circle cx="7.5" cy="8" r="1.2"/>',
  inline:'<path stroke-width="3" d="M4 12h6m4 0h6"/><path d="M12 10v4M2 8v8m20-8v8"/>',
  elbow:'<path stroke-width="3" d="M7 4v10m3 3h10"/><path d="M3 3h8m10 10v8M6 16v2h2"/>',
  tee:'<path stroke-width="3" d="M4 7h6m4 0h6m-8 3v10"/><path d="M2 3v8m20-8v8M9 21h6"/>',
  crew:'<path d="M9 5h6v14H9zM9 9h6m-6 5h6M11 5V2h2v3M10 19l-1 3h6l-1-3M9 12H7m8 0h2M2 8h5v8H2zm15 0h5v8h-5z"/>',
  cargo:'<path d="M8 7l2-3V2h4v2l2 3v12H8zM8 8h8m-8 5h8m-8 3h8m-7 3-1 3h8l-1-3M8 13H6m10 0h2M2 8h4v10H2zm16 0h4v10h-4z"/>',
  tools:'<path d="m6 20-2 1-1-1 1-2 7-7a6 6 0 0 1 7-8l-4 4 3 3 4-4a6 6 0 0 1-7 8z"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2.2"/><path d="M5 16H4a1.5 1.5 0 0 1-1.5-1.5V5A2.5 2.5 0 0 1 5 2.5h9.5A1.5 1.5 0 0 1 16 4v1"/>',
  mouse:'<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 2v8H5"/>',
  wheel:'<rect x="5" y="2" width="14" height="20" rx="7"/><path stroke-width="2.5" d="M12 6v5"/>',
  quality:'<path d="M3.5 7h5m4 0h8M3.5 17h9m4 0h4"/><circle cx="10.5" cy="7" r="2.2"/><circle cx="14.5" cy="17" r="2.2"/>',
  play:'<path d="m6 3 14 9-14 9z"/>',pause:'<path stroke-width="3" d="M8 4v16m8-16v16"/>',
  previous:'<path d="M5 5v14M19 5 9 12l10 7z"/>',next:'<path d="M19 5v14M5 5l10 7-10 7z"/>',
  external:'<path d="M13 4h7v7M20 4 9 15M9 5H5v14h14v-4"/>',
  list:'<path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11"/>',
  hide:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'
}
export function drawIcon(node:Element,id:string){
  node.innerHTML='<svg class="ui-glyph" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[id]+'</svg>'
}
export function drawIcons(root:ParentNode=document){
  for(const icon of root.querySelectorAll<HTMLElement>('i[data-ico]')){
    const name=icon.dataset.ico!
    if(Object.hasOwn(icons,name)){drawIcon(icon,name);icon.setAttribute('aria-hidden','true')}
  }
}
const el=(key:string)=>document.getElementById(key)!
export function workspaceUI(){
  const doc=document.documentElement
  el('skip-to-view').onclick=event=>{event.preventDefault();el('view').focus({preventScroll:true})}
  const help=el('help-panel') as HTMLDialogElement
  const full=el('full-view')
  function fullLabel(){
    const active=!!document.fullscreenElement
    i18n.attr(full, 'title', active?'退出全屏':'进入全屏')
    i18n.attr(full, 'aria-label', i18n.sourceAttr(full, 'title'))
    drawIcon(full,active?'exitFull':'fullscreen')
  }
  full.hidden=!document.fullscreenEnabled
  full.onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen()
      else await doc.requestFullscreen()
    }catch{i18n.attr(full, 'title', '浏览器未允许全屏')}
    fullLabel()
  }
  document.addEventListener('fullscreenchange',fullLabel)
  let reader:ReturnType<typeof import('./knowledge/reader').createReader>|undefined
  let opening=0
  async function openGuide(search=false,topic?:string){
    const ticket=++opening
    help.showModal()
    try{
      const {createReader}=await import('./knowledge/reader')
      if(!help.open||ticket!==opening)return
      reader??=createReader(help)
      reader(search,topic)
    }catch{
      if(ticket!==opening)return
      i18n.text(el('guide-body'), '暂时无法载入知识库。请检查连接并重新打开，也可以使用下方资料。')
    }
  }
  el('help-open').onclick=()=>void openGuide()
  const guide=new URL(location.href).searchParams.get('guide')
  if(guide!==null)void openGuide(false,guide)
  help.onclose=()=>{
    const url=new URL(location.href)
    if(url.searchParams.has('guide')){
      url.searchParams.delete('guide')
      history.replaceState(history.state,'',url)
    }
  }
  el('help-close').onclick=()=>help.close()
  help.addEventListener('click',e=>{
    const r=help.getBoundingClientRect()
    if(e.target===help&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))help.close()
  })
  el('assembly-close').onclick=()=>el('tools').click()
  drawIcons()
  document.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||e.target instanceof HTMLElement&&e.target.matches('input,select,textarea,[contenteditable]'))return
    if((e.key==='?'||e.key==='/')&&!e.isComposing&&!document.querySelector('dialog[open]')){
      e.preventDefault()
      void openGuide(e.key==='/')
    }
    if(e.key==='Escape'&&!document.querySelector('dialog[open]')){
      const orbit=document.getElementById('orbit-panel')
      if(orbit&&!orbit.hidden)el('sky-close').click()
      else if(!el('camera-pad').hidden)el('camera-move').click()
    }
  })
}

export function overviewStatus(raw:string){
  const target=el('status'),match=raw.match(/^(\d{4}-\d\d-\d\d) · (.+)$/)
  const free=raw.startsWith('自由拼装')
  const title=document.createElement('strong')
  i18n.text(title, match?match[2].replace(' · 主舱段','构型').replace('神舟十五号对接前 · ','').replace('神舟十五号对接后 · ',''):free?'自由拼装':'构型提示')
  target.replaceChildren(title)
  if(match||raw!==i18n.source(title)){
    const detail=document.createElement('span')
    i18n.text(detail, match?match[1]:free?raw.slice(4).replace(/^ · /,''):raw)
    target.append(detail)
  }
  target.classList.toggle('problem',!free&&!match)
  target.classList.toggle('custom',free)
}
