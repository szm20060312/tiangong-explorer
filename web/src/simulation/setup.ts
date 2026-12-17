import * as i18n from '../i18n/ui.ts'
import {preset,type Frames} from '../layout.ts'
import {emptyLayout,fromV1,type SaveFile} from '../workspace.ts'
import {timeline,describe} from '../missions.ts'
import {missionLayout,missions} from '../physics/tasks.ts'
import {archive,restore} from '../physics/records.ts'
import {validateConfig} from '../physics/engine.ts'
import {sampleOrbit,readGP,type Vector,type InitialOrbit} from '../physics/trajectory.ts'
import type {RunConfig,SimulationSave} from '../physics/contracts.ts'
import {eop,day} from '../orbit/earth.ts'
import {button,choices,el,field,fmt,menu,num,numbers,set,span,utc,value} from './controls.ts'
import {decorate} from './icons.ts'
import {preview} from './preview.ts'
import {initialChoices,type SimulationOrigin} from './origin.ts'
import {initialReadings,startEpoch} from './initial.ts'
import markup from './setup.html?raw'

type Restored=ReturnType<typeof restore>
export function setup(frames:Frames,files:ReturnType<typeof archive>,plans:()=>Promise<SaveFile[]>,
  start:(config:RunConfig,restore?:Restored)=>Promise<void>){
  i18n.mount(document.body, markup)
  decorate({heading:'simulation',dismiss:'cancel',resume:'resume',import:'import',remove:'remove',more:'settings',create:'forward'})
  const dialog=el('setup') as HTMLDialogElement
  const records=timeline()
  const sample=JSON.stringify(sampleOrbit.omm)
  const initial=readGP(sample)
  let options:SaveFile[]=[],saved:SimulationSave[]=[],source:SimulationOrigin|undefined
  let preferredPropagator='numerical'
  const task=()=>Number(value('task'))
  const epoch=()=>Date.parse(value('epoch')+'Z')/1000
  const chooseLayout=()=>{
    if(task())return missionLayout(task(),frames)
    const origin=value('origin')
    if(origin==='blank')return emptyLayout()
    if(origin==='history')return structuredClone(records[num('history')].layout)
    if(source&&source.kind!=='history'&&origin===source.kind)return structuredClone(source.layout)
    if(origin==='standard')return fromV1(preset('tee'))
    return structuredClone(options[num('origin')].layout)
  }
  const report=(e:unknown)=>{
    set('error',e instanceof SyntaxError?'无法读取 JSON，请检查文件格式。':e instanceof Error?e.message:String(e))
  }
  const safe=async(fn:()=>void|Promise<void>)=>{
    set('error','')
    try{await fn()}catch(e){report(e)}
  }
  function model(){
    const kind=value('kind'),mode=value('propagator')
    el('gp-box').hidden=kind!=='gp'
    el('elements').hidden=kind!=='elements';el('state').hidden=kind!=='state'
    menu('propagator').options[1].disabled=!['sample','gp'].includes(kind)
    if(mode==='sgp4'&&menu('propagator').options[1].disabled)menu('propagator').value='numerical'
    el('forces').hidden=value('propagator')!=='numerical'
    set('more-label',el('forces').hidden?'模型与数据说明':'摄动设置与数据说明')
    const date=epoch()
    set('validity',Number.isFinite(date)?eop(date).quality+' · '+({sgp4:'机动或对接后使用数值积分。独立来访飞船采用数值积分。',
      numerical:'摄动按所选项启用。大气为静态估算，长时间外推误差会累积。',kepler:'仅含地球中心引力，便于解析对照。'}[value('propagator')]??''):'请选择 UTC 起始时间')
    if(['sample','gp'].includes(kind)){
      try{
        const gp=kind==='gp'?readGP(value('gp')):initial
        const offset=Math.abs(date-gp.utc)/day
        set('epoch-note',(kind==='sample'?'CelesTrak · 更新于 '+sampleOrbit.retrieved:'文件首组根数')+
          ' · NORAD '+gp.catalog+' · 历元 '+utc(gp.utc).replace('T',' ')+' UTC。距历元 '+fmt(offset,2)+' 天。建议在历元前后 7 天内作演示，未给出误差保证。')
        if(kind==='sample'){
          const link=document.createElement('a');link.href=sampleOrbit.source;i18n.text(link, '样例来源');link.target='_blank';link.rel='noopener'
          el('epoch-note').append(' ',link)
        }
      }catch{set('epoch-note','请提供可解析的地心 TEME 根数，TLE 需含校验位。')}
    }else set('epoch-note','参考系 GCRF，位置和速度采用国际单位制。此处输入的初始状态与上方时间对应。')
    orbitPreview()
  }
  let suggestedName=''
  function layout(resetName=false){
    const index=task(),mission=missions[index]
    el('origin-row').hidden=!!index
    el('history-row').hidden=!!index||value('origin')!=='history'
    field('crew').disabled=index===10
    if(index===10)field('crew').value='3'
    const selector=menu('propagator')
    if(index===6){
      if(!selector.disabled)preferredPropagator=selector.value
      selector.value='kepler'
    }else if(selector.disabled)selector.value=preferredPropagator
    selector.disabled=index===6
    set('brief',mission.intro+(index?' 时限 '+span(mission.timeLimit)+'。':''))
    set('advice',index?'练习任务使用预设构型。含工程估算，仅供研究与科普。':
      value('origin')==='history'?'仅复制历史构型，轨道起始时间按 UTC 设置。含工程估算，仅供研究与科普。':
      '使用构型副本，不影响原方案。含工程估算，仅供研究与科普。')
    const updateName=resetName||value('name')===suggestedName||!value('name').trim()
    const selectedSource=menu(value('origin')==='history'?'history':'origin')
    const design=source?.kind==='direct'&&value('origin')==='direct'?source.name:undefined
    const fromDesign=design&&i18n.locale()==='en'?(i18n.defaultDesignName(design)?i18n.t(design):design):undefined
    suggestedName=(index?i18n.t(mission.name):fromDesign??selectedSource.selectedOptions[0].text).slice(0,66)
    if(updateName)field('name').value=suggestedName
    try{
      const chosen=chooseLayout()
      const count=chosen.instances.length
      el('plan').hidden=!count
      set('structure',count?'舱船 '+count+' · 连接 '+chosen.links.length:'空白工程场景')
      set('summary',count?chosen.instances.map(i=>i.name).join('、'):'创建任务后，可在构型页添加首个舱船。')
      preview(el('plan') as HTMLCanvasElement,chosen,frames)
    }catch(e){report(e)}
    model()
  }
  const input=():InitialOrbit=>{
    const six=(id:string)=>Array.from({length:6},(_,i)=>num(id+i))
    if(value('kind')==='elements')return {kind:'elements',values:six('elements')}
    if(value('kind')==='state'){
      const v=six('state')
      return {kind:'state',position:v.slice(0,3) as Vector,velocity:v.slice(3) as Vector}
    }
    return {kind:'gp',data:value('kind')==='sample'?sample:value('gp')}
  }
  function orbitPreview(){
    try{
      const data=initialReadings(input(),epoch())
      set('altitude',fmt(data.height/1000,1)+' km')
      set('speed',fmt(data.speed/1000,3)+' km/s')
      set('period',fmt(data.period/60,2)+' min')
      set('initial-note',data.warning)
    }catch(error){
      for(const id of ['altitude','speed','period'])set(id,'—')
      set('initial-note',error instanceof SyntaxError?'请提供有效的根数文件或粘贴完整数据。':(error as Error).message)
    }
  }
  async function launch(restored?:Restored){
    const config:RunConfig=restored?.state.config??{layout:chooseLayout(),name:value('name').trim(),mission:task(),crew:num('crew'),
      initial:input(),epoch:epoch(),propagator:value('propagator') as RunConfig['propagator'],overrides:{},
      forces:{j2:field('j2').checked,drag:field('drag').checked,thirdBody:field('thirdBody').checked,radiation:field('radiation').checked}}
    if(!restored)config.epoch=startEpoch(config.initial,config.epoch)
    validateConfig(config,frames)
    el('start').setAttribute('aria-busy','true')
    button('remove').disabled=true
    button('create').disabled=button('resume').disabled=button('import').disabled=button('dismiss').disabled=true
    set('error','正在装入构型和轨道数据…')
    try{
      await start(config,restored);set('error','');dialog.close()
    }finally{
      el('start').removeAttribute('aria-busy')
      button('remove').disabled=!saved.length
      button('create').disabled=button('import').disabled=button('dismiss').disabled=false
      button('resume').disabled=!saved.length
    }
  }
  function checkpointDetails(){
    const file=saved[Number(value('files'))]
    set('file-info',file&&Number.isFinite(file.state?.elapsed)?'模拟用时 '+span(file.state.elapsed)+' · '+new Date(file.updatedAt).toLocaleString(i18n.languageTag()):'')
  }
  function focusFiles(){
    const target=saved.length?menu('files'):button('import')
    target.focus({preventScroll:true})
    el('checkpoints').scrollIntoView({block:'nearest'})
  }
  menu('files').onchange=checkpointDetails
  button('to-files').onclick=focusFiles
  async function list(){
    saved=[]
    try{saved=await files.list();set('storage','')}
    catch(e){set('storage',(e as Error).message)}
    choices('files',saved.length?saved.map((f,i)=>[String(i),f.name+' · '+new Date(f.updatedAt).toLocaleString(i18n.languageTag())]):[['','暂无检查点']],'0')
    const loading=button('create').disabled
    button('resume').disabled=button('remove').disabled=menu('files').disabled=loading||!saved.length
    el('file-actions').hidden=!saved.length
    button('to-files').disabled=false
    checkpointDetails()
  }
  numbers('elements',['半长轴 m','偏心率','倾角 °','升交点赤经 °','近地点幅角 °','真近点角 °'],[6768137,.0005,41.5,37,0,0])
  numbers('state',['X m','Y m','Z m','Vx m/s','Vy m/s','Vz m/s'],[6768137,0,0,0,5748,5100])
  choices('task',missions.map((m,i)=>[String(i),(i?String(i).padStart(2,'0')+'  ':'')+m.name]))
  choices('history',records.map(({event},i)=>[String(i),event.time.slice(0,10)+' · '+describe(event)]),String(records.length-1))
  field('epoch').value=utc(initial.utc)
  for(const id of ['origin','task','history'])menu(id).onchange=()=>layout()
  for(const id of ['kind','propagator','epoch','gp'])field(id).onchange=model
  for(const id of ['elements','state','gp','epoch'])el(id).addEventListener('input',orbitPreview)
  button('adopt').onclick=()=>void safe(()=>{field('epoch').value=utc(readGP(value('gp')).utc);model()})
  field('orbit-file').onchange=()=>void safe(async()=>{
    const f=field('orbit-file').files?.[0]
    if(f){if(f.size>2e6)throw Error('请选择单个航天器的根数文件');field('gp').value=await f.text();button('adopt').click()}
  })
  el('start').onsubmit=e=>{e.preventDefault();void safe(()=>launch())}
  button('dismiss').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(button('create').disabled)e.preventDefault()}
  button('import').onclick=()=>field('import-file').click()
  field('import-file').onchange=()=>void safe(async()=>{
    const file=field('import-file').files?.[0];field('import-file').value=''
    if(file)await launch(restore(JSON.parse(await file.text()),frames))
  })
  button('resume').onclick=()=>void safe(()=>launch(restore(saved[num('files')],frames)))
  button('remove').onclick=()=>void safe(async()=>{
    const file=saved[num('files')]
    if(confirm(i18n.t('从本机删除检查点“'+file.name+'”？'))){await files.remove(file.id);await list()}
  })
  return async(origin?:SimulationOrigin,focusRestore=false,valid=()=>true)=>{
    if(dialog.open)return
    const available=await plans()
    if(!valid()||dialog.open)return
    source=origin;options=available
    const selection=initialChoices(source,options)
    choices('origin',selection.options,selection.selected)
    if(source?.kind==='history'&&records[source.index])menu('history').value=String(source.index)
    menu('task').value='0';set('error','')
    menu('files').disabled=button('resume').disabled=button('remove').disabled=button('to-files').disabled=true
    set('file-info','')
    choices('files',[['','正在读取检查点…']])
    el('file-actions').hidden=true
    el('advanced').removeAttribute('open')
    layout(true);dialog.showModal()
    el('setup-body').scrollTop=0
    await list()
    if(focusRestore&&dialog.open)focusFiles()
  }
}
