import * as i18n from '../i18n/ui.ts'
import type {Command,SimulationState} from '../physics/contracts.ts'
import {validateValue} from '../physics/engine.ts'
import {parameter,units,type ParameterKey,type ParameterSource} from '../physics/properties.ts'
import {instance} from '../workspace.ts'
import {button,el,field,menu,num,set,span,value} from './controls.ts'
import {icon} from './icons.ts'

// Field names stay identical to the physics model and the parameter download.
const fields:Record<ParameterKey,[group:string,label:string]>={
  dryMass:['舱体与结构','干质量'],
  volume:['舱体与结构','密封容积'],
  radius:['舱体与结构','等效半径'],
  length:['舱体与结构','等效长度'],
  propellant:['推进与姿态','初始推进剂'],
  isp:['推进与姿态','比冲'],
  cd:['推进与姿态','阻力系数'],
  cmgLimit:['推进与姿态','组合体根陀螺容量'],
  cmgTorque:['推进与姿态','组合体根控制力矩'],
  solarArea:['能源与电力','太阳翼面积'],
  activeFraction:['能源与电力','有效发电面积占比'],
  efficiency:['能源与电力','光电转换效率'],
  panelFlux:['能源与电力','太阳辐照度'],
  baseLoad:['能源与电力','基础负载'],
  capacityKWh:['能源与电力','电池容量'],
  chargeEfficiency:['能源与电力','充电效率'],
  dischargeEfficiency:['能源与电力','放电效率'],
  thermalCapacity:['环境与生命保障','等效比热容'],
  oxygenProduction:['环境与生命保障','额定制氧能力'],
  carbonRemoval:['环境与生命保障','额定吸收能力'],
  condensation:['环境与生命保障','额定除湿能力'],
  recovery:['环境与生命保障','冷凝水回收率'],
  oxygenPerDay:['乘员代谢','人均耗氧'],
  carbonPerDay:['乘员代谢','人均产生二氧化碳'],
  waterPerDay:['乘员代谢','人均耗水'],
  foodPerDay:['乘员代谢','人均耗食物'],
  vaporPerDay:['乘员代谢','人均呼吸与排汗水量'],
  crewHeat:['乘员代谢','人体代谢热功率']
}
const levels={A:'公开数据',B:'推导值',C:'工程估算',D:'用户修改'}
const allKeys=Object.keys(fields) as ParameterKey[]
const normalized=(text:string)=>text.normalize('NFKC').toLowerCase().trim()
const unit=(key:ParameterKey)=>units[key]==='1'?'':units[key]
const measure=(n:number,key:ParameterKey)=>[n,unit(key)].join(' ').trimEnd()
function modified(s:SimulationState,id:string,k:ParameterKey){
  return s.tuned?.[id]?.[k]!==undefined||s.config.overrides[id]?.[k]!==undefined
}
export function sourceFor(s:SimulationState,id:string,k:ParameterKey){
  const p=parameter(instance(s.layout,id).model,k,modified(s,id,k)?s.params[id][k]:undefined)
  const change=s.tuned?.[id]?.[k]
  if(change!==undefined)p.date=new Date(change).toISOString()
  return p
}
function provenance(defaults:ParameterSource,current:ParameterSource,k:ParameterKey){
  const details=el('reference-details')
  const row=(name:string,...values:(string|HTMLElement)[])=>{
    const p=document.createElement('p'),label=document.createElement('strong')
    i18n.text(label, name)
    p.append(label,...values.map(v=>typeof v==='string'?i18n.part(v):v))
    details.append(p)
  }
  details.replaceChildren()
  row('适用型号',defaults.appliesTo+' · '+k)
  const [url,...formula]=defaults.source.split(' · ')
  if(url.startsWith('https://')){
    const a=document.createElement('a')
    a.href=url
    i18n.text(a, url.includes('nasa.gov')?'NASA 技术报告':'中国载人航天工程网')
    a.rel='noopener';a.target='_blank'
    row('默认来源',a)
    if(formula.length)row('推导依据',formula.join(' · '))
  }else row('默认来源',defaults.source)
  row('收录日期',defaults.date)
  row('适用限制',defaults.uncertainty)
  if(current.grade==='D'){
    const source=current.date.includes('T')?new Date(current.date).toLocaleString(i18n.languageTag()):'任务初值'
    row('副本输入',source+' · '+current.uncertainty)
  }
}
function focusIn(section:string,id:string){
  el(section).scrollIntoView({block:'start'})
  field(id).focus({preventScroll:true})
}
type EditorContext={
  state:()=>SimulationState;id:()=>string;send:(c:Command)=>void
  select:(id:string)=>void;diagnostic:(id:string,key:ParameterKey,factor:number)=>void
}
export function instruments(ctx:EditorContext){
  const keyMenu=menu('key'),search=field('param-search'),custom=field('custom')
  const key=()=>value('key') as ParameterKey
  let onlyEdited=false,lastId='',logSignature='',limit=100
  const feedback=(text:string,problem=false)=>{
    set('edit-feedback',text)
    custom.setAttribute('aria-invalid',String(problem))
  }
  const editor=()=>{
    const id=ctx.id(),k=key()
    if(!id||!k)return
    const s=ctx.state(),entry=sourceFor(s,id,k)
    const baseline=parameter(instance(s.layout,id).model,k)
    for(const [title,p] of [['default',baseline],['current',entry]] as const){
      set(title+'-value',measure(p.value,k))
      set(title+'-grade',p.grade+' 级 · '+levels[p.grade])
      el(title+'-grade').dataset.grade=p.grade
    }
    provenance(baseline,entry,k)
    set('value-label',unit(k)?'副本数值 · '+unit(k):'副本数值 · 无量纲')
    const hint=k==='propellant'?'应用将同步设置当前推进剂库存。':''
    set('edit-hint',hint+'应用仅影响本次任务，来源记为 D 级。')
    custom.value=String(s.params[id][k])
    set('change','');feedback('')
  }
  function filter(preferred=key(),keepDraft=false){
    const prior=key()
    const id=ctx.id()
    if(!id)return
    const s=ctx.state(),q=normalized(search.value),groups=new Map<string,HTMLOptGroupElement>()
    const count=allKeys.filter(k=>modified(s,id,k)).length
    if(!count)onlyEdited=false
    button('only-edited').hidden=!count
    button('only-edited').setAttribute('aria-pressed',String(onlyEdited))
    set('only-edited',onlyEdited?'显示全部':'仅看自定义 · '+count)
    for(const k of allKeys){
      const [group,label]=fields[k]
      if(onlyEdited&&!modified(s,id,k))continue
      if(q&&!normalized([group,label,k,unit(k),i18n.t(group),i18n.t(label),i18n.t(unit(k))].join(' ')).includes(q))continue
      let node=groups.get(group)
      if(!node){
        node=document.createElement('optgroup')
        i18n.attr(node, 'label', group)
        groups.set(group,node)
      }
      node.append(i18n.option(label, k))
    }
    keyMenu.replaceChildren(...groups.values())
    const length=keyMenu.options.length
    if([...keyMenu.options].some(o=>o.value===preferred))keyMenu.value=preferred
    el('key-row').hidden=keyMenu.hidden=el('editor').hidden=length===0
    el('key-empty').hidden=length!==0
    set('key-count',length+' 项')
    // Filtering the list must not discard a pending edit to the same field.
    if(!keepDraft||prior!==key())editor()
  }
  const submit=()=>{
    const id=ctx.id(),k=key()
    if(!id||!k)return
    try{
      const n=num('custom')
      validateValue(k,n)
      if(k==='volume'&&!n&&ctx.state().stores[id].crew)throw Error('有乘员的舱段需保留密封容积')
      feedback('')
      ctx.send({type:'parameter',id,key:k,value:n})
    }catch(e){
      feedback((e as Error).message,true)
      custom.focus()
    }
  }
  button('find-parameter').onclick=()=>focusIn('parameters','param-search')
  search.oninput=()=>filter(key(),true)
  search.onkeydown=e=>{
    if(e.isComposing||keyMenu.hidden)return
    if(e.key==='Enter'||e.key==='ArrowDown'){
      e.preventDefault()
      keyMenu.focus()
    }
  }
  button('only-edited').onclick=()=>{onlyEdited=!onlyEdited;filter(key(),true)}
  keyMenu.onchange=editor
  button('fill-default').onclick=()=>{
    const k=key(),model=instance(ctx.state().layout,ctx.id()).model
    custom.value=String(parameter(model,k).value)
    feedback('已填入默认值。应用后仍标为 D 级。')
    custom.focus()
    custom.select()
  }
  custom.oninput=()=>feedback('')
  custom.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();submit()}}
  button('apply').onclick=submit
  button('minus').onclick=()=>ctx.diagnostic(ctx.id(),key(),.8)
  button('plus').onclick=()=>ctx.diagnostic(ctx.id(),key(),1.2)

  const logSearch=field('log-search')
  function selectParameter(id:string,k:ParameterKey){
    ctx.select(id)
    onlyEdited=false;search.value=''
    filter(k)
    focusIn('parameters','key')
  }
  function renderLog(){
    const s=ctx.state(),level=value('level'),q=normalized(logSearch.value)
    const signature=JSON.stringify([s.events,s.log.length,s.log.at(-1),level,q,limit])
    if(signature===logSignature)return
    logSignature=signature
    const history=s.log.slice().reverse().map(event=>{
      // Journal messages are preserved verbatim in exports. Link only known
      // fields when the logged module can be resolved without ambiguity.
      const match=/^(.+) · D 级参数 (\w+) = (.+)$/.exec(event.message)
      const k=match&&Object.hasOwn(fields,match[2])?match[2] as ParameterKey:undefined
      const label=k?fields[k][1]:''
      const group=k?'parameter':event.level==='complete'||event.level==='failure'?'result':event.level
      const time=span(event.time)
      return {event,match,k,label,group,time}
    }).filter(({event,label,group,time})=>(level==='all'||level===group)&&
      (!q||normalized([time,event.message,label,i18n.t(event.message),i18n.t(label)].join(' ')).includes(q)))
    const shown=history.slice(0,limit)
    const filtering=!!q||level!=='all'
    button('clear-log-filter').hidden=!filtering
    button('show-older').hidden=shown.length>=history.length
    set('log-count',history.length?(filtering?'匹配 ':'共 ')+history.length+' 条 · 最新在前':filtering?'没有匹配的事件':'暂无记录')
    el('events').replaceChildren(...shown.map(({event,match,k,label,time})=>{
      const li=document.createElement('li'),stamp=document.createElement('time')
      li.dataset.level=event.level
      i18n.text(stamp, time);stamp.dateTime='PT'+event.time+'S'
      li.append(stamp)
      if(match&&k){
        const items=s.layout.instances.filter(item=>item.name===match[1])
        if(items.length===1){
          const a=document.createElement('button')
          a.type='button';a.className='sim-log-link'
          const reading=unit(k)?match[3]:match[3].replace(/ 1$/,'')
          i18n.text(a, match[1]+' · '+label+' '+reading)
          a.append(icon('forward'))
          i18n.attr(a, 'aria-label', i18n.source(a)+'，查看当前参数')
          i18n.attr(a, 'title', '查看当前参数')
          a.onclick=()=>selectParameter(items[0].id,k)
          li.append(a)
          return li
        }
      }
      const text=document.createElement('span')
      i18n.text(text, event.message)
      li.append(text)
      return li
    }))
  }
  function lookup(){limit=100;renderLog()}
  button('find-event').onclick=()=>focusIn('log','log-search')
  menu('level').onchange=lookup
  logSearch.oninput=lookup
  button('clear-log-filter').onclick=()=>{
    menu('level').value='all';logSearch.value=''
    lookup();logSearch.focus()
  }
  button('show-older').onclick=()=>{limit+=100;renderLog()}
  return {
    refreshLanguage(){
      logSignature=''
      if(ctx.id()&&search.value)filter(key(),true)
    },
    reset(){
      search.value='';onlyEdited=false;lastId='';limit=100;logSignature=''
      menu('level').value='all';logSearch.value=''
      el('evidence').removeAttribute('open')
    },
    selection(){
      const id=ctx.id()
      if(id&&id!==lastId){
        lastId=id
        filter()
      }
    },
    applied(command:Extract<Command,{type:'parameter'}>){
      if(command.id!==ctx.id()||command.key!==key())return
      filter(command.key)
      feedback('已应用 · '+fields[command.key][1]+' '+measure(command.value,command.key))
    },
    renderLog
  }
}
