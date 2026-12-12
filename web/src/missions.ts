import records from './mission-events.json' with {type:'json'}
import {Matrix4} from 'three'
import {portNames,pose,type Frames,type Layout,type ModuleId,type Port} from './layout.ts'
import {emptyLayout,instance,parentId,type LayoutV2} from './workspace.ts'
import {makeStep} from './transition.ts'
import {isExtra} from './catalog.ts'

export type HistoryEvent={
  time:string;id:string;kind:'launch'|'dock'|'depart'|'transfer'|'relocate'|'test'
  port:string;src:string;portSource?:string;note?:string
}
export const events=records.events as HistoryEvent[]
const numerals=['','一','二','三','四','五','六','七','八','九','十']
export function shipName(id:string){
  if(id==='Tianhe')return '天和核心舱'
  if(id==='Wentian')return '问天实验舱'
  if(id==='Mengtian')return '梦天实验舱'
  const n=Number(id.slice(2))
  return (id.startsWith('SZ')?'神舟':'天舟')+(n<=10?numerals[n]:(n>=20?'二十':'十')+numerals[n%10])+'号'
}
function model(e:HistoryEvent):ModuleId{
  if(e.id.startsWith('SZ'))return e.port==='nadir'?'Shenzhou14':'Shenzhou15'
  if(e.id.startsWith('TZ'))return 'Tianzhou5'
  return e.id as ModuleId
}
export function describe(e:HistoryEvent){
  const action={launch:'发射入轨',dock:'对接',transfer:'转至',relocate:'换至',depart:'撤离',test:'试验后重接'}[e.kind]
  const port=portNames[('Tianhe/'+e.port) as Port]
  return shipName(e.id)+action+(port??'')
}
export function applyEvent(before:LayoutV2,e:HistoryEvent){
  const next=structuredClone(before)
  const port='Tianhe/'+e.port
  const guest=e.id+'/dock'
  const active=next.instances.find(p=>p.id===e.id)
  if(e.kind==='launch'||e.kind==='dock'){
    if(active)throw Error('任务重复到站 '+e.id)
    next.instances.push({id:e.id,model:model(e),name:shipName(e.id),ports:[]})
  }else{
    const edge=next.links.find(l=>l.guest===guest)
    if(!edge||!active)throw Error('尚未在站 '+e.id)
    if(e.kind==='depart'||e.kind==='test'){
      if(edge.host!==port)throw Error('原端口不符 '+e.id)
    }
    next.links.splice(next.links.indexOf(edge),1)
  }
  if(e.kind==='launch')next.roots[e.id]=pose(new Matrix4())
  else if(e.kind==='depart')next.instances=next.instances.filter(i=>i.id!==e.id)
  else{
    if(next.links.some(l=>l.host===port))throw Error('任务端口冲突 '+e.time)
    const twistDeg=e.port==='forward'?(e.id==='Wentian'?-90:e.id==='Mengtian'?90:0):0
    next.links.push({host:port,guest,twistDeg})
  }
  // The forward Mengtian stop uses the same demonstrated wing tilt as sampleStep.
  if(e.id==='Mengtian')instance(next,e.id).wingTilt=e.port==='forward'?30:0
  return next
}
export function timeline(){
  let state=emptyLayout()
  return events.map(event=>({event,layout:state=applyEvent(state,event)}))
}

// The transfer rig only needs the active pair. Other ships, including a
// second Tianzhou, remain at their independently solved instance poses.
export function eventSteps(before:LayoutV2,after:LayoutV2,event:HistoryEvent,frames:Frames){
  const id=event.id
  const source=instance(event.kind==='depart'?before:after,id).model
  if(isExtra(source))throw Error('概念型号不能加入历史时间线')
  const template:ModuleId=source
  function pair(state:LayoutV2):Layout{
    const edge=state.links.find(l=>parentId(l.guest)===id)
    return {schemaVersion:1,presetId:null,roots:{Tianhe:state.roots.Tianhe},
      present:edge?['Tianhe',template]:['Tianhe'],
      links:edge?[{host:edge.host as Port,guest:(template+'/dock') as Port,twistDeg:edge.twistDeg}]:[]}
  }
  const a=pair(before),b=pair(after),date=event.time.slice(0,10)
  const away=pair(emptyLayout())
  away.roots=a.roots
  const depart=()=>makeStep(a,away,frames,'depart',template,a.links[0].host,date)
  const arrive=()=>makeStep(away,b,frames,'arrive',template,b.links[0].host,date)
  if(event.kind==='transfer')return [makeStep(a,b,frames,'transfer',template,b.links[0].host,date)]
  if(event.kind==='relocate'||event.kind==='test')return [depart(),arrive()]
  return event.kind==='depart'?[depart()]:[arrive()]
}
