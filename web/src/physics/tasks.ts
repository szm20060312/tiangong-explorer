import {Matrix4,Vector3} from 'three'
import {pose,preset,type Frames} from '../layout.ts'
import {addPart,emptyLayout,fromV1,join,portFrame,resolveLayout,instance,type LayoutV2} from '../workspace.ts'
import {day,geodetic,period} from '../orbit/earth.ts'
import {vector} from './trajectory.ts'
import type {SimulationState} from './contracts.ts'
import {faulty} from './resources.ts'

export type Mission={name:string;intro:string;hint:string;timeLimit:number;required:string[]}
export const missions:Mission[]=[
  {name:'自由运行',intro:'从任意方案出发，设置初始状态，观察或干预运行。',hint:'可随时暂停、保存或恢复。',timeLimit:Infinity,required:[]},
  {name:'空间站建设',intro:'从天和开始，使用来访实验舱组成 T 字。',hint:'分别引导问天和梦天对接对应侧口，保持滚转角 0°。',timeLimit:7200,required:['问天就位','梦天就位']},
  {name:'来访任务',intro:'将来访神舟飞船停靠到天和前向口。',hint:'在相对运动面板选择前向口与神舟主对接口，启动自动接近。',timeLimit:3600,required:['载人船接合']},
  {name:'在轨轮换',intro:'新飞船进站后，安排原飞船离站。',hint:'先对接前向口，再选择径向口撤离原船。',timeLimit:7200,required:['载人船接合','原船撤离']},
  {name:'货物补给',intro:'把货运飞船的物资送入天和。',hint:'检查物资通路，转移至少 50 kg 水或食物。',timeLimit:3600,required:['补给完成']},
  {name:'能源管理',intro:'保持一个轨道周期不断电。',hint:'检查太阳翼展开和对日跟踪，优先保障基本负载。',timeLimit:9000,required:['安全运行一圈']},
  {name:'轨道维持',intro:'将半长轴提高约 500 m，保持在目标 ±100 m。',hint:'在机动面板比较前后结果，再执行。任务采用二体轨道。',timeLimit:7200,required:['达到目标半长轴']},
  {name:'机械臂作业',intro:'将气闸教学工位的载荷移到舱外安装座。',hint:'暂停并打开机械臂，抓取实验载荷，选择舱外安装座并执行转移。',timeLimit:7200,required:['抓取载荷','安装载荷']},
  {name:'巡天维护',intro:'让共轨光学舱停靠，转入维护再撤离。',hint:'对接到前向口，转移至少 1 kg 备件到巡天，再撤离。',timeLimit:14400,required:['巡天接合','维护补给','巡天离站']},
  {name:'设备异常',intro:'通信正常时处理制氧器故障。',hint:'在设备页选中天和制氧器，使用备件维修，再恢复运行。',timeLimit:900,required:['恢复制氧']},
  {name:'长期驻留',intro:'保持三人驻留 30 个模拟日，确保基本供电和资源不断。',hint:'定期补给水和食品，检查热控、氧气和供电。可使用高倍率与检查点。',timeLimit:31*day,required:['驻留三十日']}
]
const anchor=pose(new Matrix4())
export function missionLayout(index:number,frames:Frames){
  const single:LayoutV2={...emptyLayout(),instances:[{id:'Tianhe',name:'天和核心舱',model:'Tianhe',ports:[]}],roots:{Tianhe:anchor}}
  let layout=[1,7].includes(index)?single:fromV1(preset('tee'))
  if(index===3)layout=fromV1(preset('beforeArrival'))
  function add(model:'Wentian'|'Mengtian'|'Shenzhou15'|'Tianzhou5'|'Xuntian',slot:string,remaining:number){
    const far=addPart(layout,model,pose(new Matrix4().makeTranslation(110,70,80)))
    const id=far.instances.at(-1)!.id,host='Tianhe/'+slot
    const attached=join(far,host,id+'/dock',0,frames)
    if(!remaining){layout=attached;return}
    const transform=resolveLayout(attached,frames).get(id)!
    const dir=new Vector3(0,0,1).transformDirection(portFrame(layout,host,frames))
    transform.setPosition(new Vector3().setFromMatrixPosition(transform).addScaledVector(dir,remaining))
    far.roots[id]=pose(transform)
    layout=far
  }
  if(index===1){add('Wentian','wentianSide',15);add('Mengtian','mengtianSide',15)}
  if(index===2||index===3)add('Shenzhou15','forward',22)
  if(index===4||index===10)add('Tianzhou5','aft',0)
  if(index===8)add('Xuntian','forward',30)
  return layout
}
export function mark(s:SimulationState,label:string){
  const task=s.mission
  if(missions[task.index].required[task.steps.length]===label)task.steps.push(label)
}
export function progress(s:SimulationState){
  const m=s.mission,task=missions[m.index]
  if(!m.index||m.result!=='进行中')return
  // These objectives require a current attachment, not just a past event.
  const docked=(model:string,slot:string)=>s.layout.links.some(l=>
    l.host==='Tianhe/'+slot&&instance(s.layout,l.guest.split('/')[0]).model===model)
  if(m.index===1){
    m.steps.length=0
    if(docked('Wentian','wentianSide'))mark(s,'问天就位')
    if(docked('Mengtian','mengtianSide'))mark(s,'梦天就位')
  }
  if(m.index===3&&!docked('Shenzhou15','forward'))m.steps.length=0
  if(m.index===8&&m.steps.length<task.required.length&&!docked('Xuntian','forward'))m.steps.length=0
  const body=s.bodies[s.reference]
  if(m.index===5&&s.elapsed>=(m.target??period(vector(body.position),vector(body.velocity)))&&s.powerLoss<=.1)mark(s,'安全运行一圈')
  if(m.index===9&&!faulty(s,'Tianhe','oxygen')&&s.stores.Tianhe.devices.oxygen?.state==='正常')mark(s,'恢复制氧')
  if(m.index===10&&s.elapsed>=30*day&&s.powerLoss<1)mark(s,'驻留三十日')
  let failure=''
  if(s.integrity<=0)failure='已离开轨道模型的适用高度'
  else if(s.elapsed>task.timeLimit)failure='超过任务时限'
  else if(m.index===5&&s.powerLoss>.1||m.index===10&&s.powerLoss>=1)failure='供电中断累计 '+s.powerLoss.toFixed(2)+' s'
  else if(m.index===10){
    const cabin=Object.entries(s.stores).find(([,r])=>r.crew&&(r.food<=0||r.water<=0||r.oxygen<=0))
    if(cabin){
      const [id,r]=cabin
      failure=instance(s.layout,id).name+'的'+(r.water<=0?'水':r.food<=0?'食物':'氧气')+'已耗尽'
    }
  }
  if(failure){
    m.result='失败';m.summary=failure+'，可从检查点恢复。'
  }else if(m.steps.length===task.required.length){
    const height=geodetic(vector(body.position),s.utc).height
    const used=Object.values(s.stores).reduce((sum,r)=>sum+r.fuelSpent,0)
    m.result='完成';m.summary='已完成 '+m.steps.length+' 个目标 · 模拟用时 '+s.elapsed.toFixed(1)+' s · 高度 '+
      (height/1000).toFixed(1)+' km · 消耗推进剂 '+used.toFixed(3)+' kg'
  }else return
  s.playing=false;s.pausedBy=m.summary
  s.log.push({time:s.elapsed,level:m.result==='完成'?'complete':'failure',message:m.summary})
}
