import {DEG,day,eop,geodetic,mu,period} from '../orbit/earth.ts'
import {modelIds,isExtra,type ModelId} from '../catalog.ts'
import {instance,portList,peer,parentId,templates} from '../workspace.ts'
import {basis,orientation,readyToLock,rootOf} from '../physics/mechanics.ts'
import {initialState,elements,vector,sampleOrbit,readGP,type Vector} from '../physics/trajectory.ts'
import {commodityNames,faultNames,serviceDays,type Commodity,type Fault} from '../physics/resources.ts'
import {rates,type Command,type SimulationState,type Telemetry} from '../physics/contracts.ts'
import {telemetry} from '../physics/monitor.ts'
import {modes,type AttitudeMode} from '../physics/attitude.ts'
import {missions} from '../physics/tasks.ts'
import {parameter,units,type ParameterKey} from '../physics/properties.ts'
import {download,checkpoint,csv} from '../physics/records.ts'
import {decorate,icon,type Icon} from './icons.ts'
import {curve,instrument,resetPlots} from './plots.ts'
import {el,button,menu,set,fmt,field,choices,num,numbers,value,span,utc} from './controls.ts'
import panel from './panel.html?raw'
import bar from './bar.html?raw'
import './styles.css'

const keys:Record<ParameterKey,string>={dryMass:'干质量',propellant:'初始推进剂',volume:'密封容积',solarArea:'太阳翼面积',
  baseLoad:'基础负载',capacityKWh:'电池容量',radius:'等效半径',length:'等效长度',efficiency:'光电转换效率',cd:'阻力系数',isp:'比冲',
  activeFraction:'有效发电面积占比',chargeEfficiency:'充电效率',dischargeEfficiency:'放电效率',recovery:'冷凝水回收率',
  thermalCapacity:'等效比热容',oxygenPerDay:'人均耗氧',carbonPerDay:'人均产生二氧化碳',waterPerDay:'人均耗水',foodPerDay:'人均耗食物',
  vaporPerDay:'人均呼吸与排汗水量',crewHeat:'人体代谢热功率',oxygenProduction:'额定制氧能力',carbonRemoval:'额定吸收能力',
  condensation:'额定除湿能力',panelFlux:'太阳辐照度',cmgLimit:'组合体根陀螺容量',cmgTorque:'组合体根控制力矩'}
const names={kepler:'二体解析',sgp4:'SGP4',numerical:'数值积分'}
const entries=(record:Record<string,string>)=>Object.entries(record)
const vectorFields=(key:string)=>[num(key+'0'),num(key+'1'),num(key+'2')] as Vector
const tuple=(a:number[],dp=2)=>a.map(n=>fmt(n,dp)).join(' / ')
const compact=(n:number)=>fmt(n,0)
const kw=(n:number)=>fmt(n/1000,2)+' kW'
const kwh=(n:number)=>fmt(n/3.6e6,2)+' kWh'
const pct=(value:number)=>fmt(value*100)+'%'
function dl(id:string,rows:Record<string,string>){
  const node=el(id)
  if(node.childElementCount!==Object.keys(rows).length*2)node.replaceChildren(...Object.keys(rows).flatMap(()=>[document.createElement('dt'),document.createElement('dd')]))
  Object.entries(rows).forEach(([k,v],i)=>{
    if(node.children[2*i].textContent!==k)node.children[2*i].textContent=k
    if(node.children[2*i+1].textContent!==v)node.children[2*i+1].textContent=v
  })
}
function quickReadings(data:Record<string,string>){
  const node=el('quick'),entries=Object.entries(data)
  if(node.childElementCount!==entries.length){
    node.replaceChildren(...entries.map(([label])=>{
      const pair=document.createElement('div'),term=document.createElement('dt')
      term.textContent=label
      pair.append(term,document.createElement('dd'))
      return pair
    }))
  }
  entries.forEach(([,val],i)=>{
    const field=node.children[i].lastElementChild!
    if(field.textContent!==val)field.textContent=val
  })
}
function list(id:string,rows:string[]){
  const target=el(id),signature=rows.join('\n')
  if(target.dataset.items===signature)return
  target.dataset.items=signature
  target.replaceChildren(...rows.map(text=>{const item=document.createElement('li');item.textContent=text;return item}))
}
export function sourceTable(s:SimulationState){
  return s.layout.instances.map(({id,name,model})=>({id,name,model,parameters:Object.fromEntries((Object.keys(units) as ParameterKey[]).map(k=>{
    const overridden=s.tuned?.[id]?.[k]!==undefined||s.config.overrides[id]?.[k]!==undefined
    const p=parameter(model,k,overridden?s.params[id][k]:undefined)
    if(s.tuned?.[id]?.[k]!==undefined)p.date=new Date(s.tuned[id][k]!).toISOString()
    return [k,p]
  }))}))
}
const pages:Record<string,Icon>={总览:'overview',轨道:'orbit',交会:'dock',能源:'power',物资:'stores',设备:'devices',构型:'layout',记录:'records'}
type Shortcut=[string,string,string?]
function nextStep(s:SimulationState):Shortcut|undefined{
  if(!s.reference)return ['添加首个舱船','构型']
  const goal=s.mission
  if(goal.result!=='进行中')return
  const stage=goal.steps.length
  const depart:Shortcut=['选择撤离舱船','交会','depart-heading']
  switch(goal.index){
    case 1:return [stage?'选择梦天接口':'选择问天接口','交会']
    case 2:return ['选择交会接口','交会']
    case 3:return stage?depart:['选择新飞船接口','交会']
    case 4:return ['转移补给物资','物资','stock-heading']
    case 5:return ['查看供电情况','能源']
    case 6:return ['计算轨道机动','轨道','maneuver']
    case 8:return !stage?['选择巡天接口','交会']:stage===1?['转入维护备件','物资','stock-heading']:depart
    case 9:return ['处理设备故障','设备']
    case 10:return ['查看驻留物资','物资']
  }
}
type Context={
  control:(command:Command)=>void;newRun:(restore?:boolean)=>void;exit:()=>void;save:(name:string)=>void
  select:(id:string)=>void;showMap:()=>void;arm:()=>void;enter:(id:string)=>void
  diagnostic:(id:string,key:ParameterKey,factor:number)=>void;exportRun:()=>ReturnType<typeof checkpoint>
}
export function dashboard(ctx:Context){
  document.getElementById('viewport')!.insertAdjacentHTML('beforeend',panel)
  document.querySelector('footer')!.insertAdjacentHTML('beforeend',bar)
  decorate({hide:'hide',room:'suit','open-arm':'arm','open-map':'map',ground:'map',checkpoint:'save',
    new:'newRun',show:'panel',back:'home',next:'forward',recover:'resume',save:'save'})
  const sections=[...document.querySelectorAll<HTMLElement>('[data-sim-page]')]
  const module=menu('module'),id=()=>module.value
  let s:SimulationState,rows:Telemetry[]=[],page='总览',last='',timeout=0,lastRender=0
  const body=()=>s.bodies[rootOf(s.layout,id())]
  const selected=()=>instance(s.layout,id())
  const which=()=>value('key') as ParameterKey
  const on=(name:string,fn:()=>void)=>{
    button(name).onclick=()=>{try{fn()}catch(e){notice((e as Error).message)}}
  }
  const send=ctx.control
  function notice(msg:string){
    clearTimeout(timeout)
    set('toast',msg);el('toast').hidden=!msg
    timeout=window.setTimeout(()=>el('toast').hidden=true,5200)
  }
  function expand(open:boolean){
    el('panel').hidden=!open
    button('show').setAttribute('aria-expanded',String(open))
    button('show').title=open?'收起仪表':'展开仪表'
    if(open)render()
  }
  function view(name:string){
    page=name
    sections.forEach(section=>section.hidden=section.dataset.simPage!==name)
    for(const t of el('sections').querySelectorAll('button'))t.setAttribute('aria-pressed',String(t.textContent===name))
    el('scroll').scrollTop=0
    el('panel').scrollTop=0
    expand(true)
  }
  for(const section of sections){
    const b=document.createElement('button'),name=section.dataset.simPage!
    section.id='sim-page-'+pages[name]
    section.setAttribute('aria-label',name)
    b.setAttribute('aria-controls',section.id)
    b.append(icon(pages[name]),name)
    b.onclick=()=>view(name)
    b.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
      const enabled=Array.from(el('sections').querySelectorAll<HTMLButtonElement>('button:enabled'))
      const current=enabled.indexOf(b)
      const target=e.key==='Home'?0:e.key==='End'?enabled.length-1:(current+(e.key==='ArrowLeft'?-1:1)+enabled.length)%enabled.length
      e.preventDefault()
      enabled[target].focus()
      enabled[target].click()
    }
    el('sections').append(b)
  }
  choices('rate',rates.map(r=>[String(r),r+'×']),'1')
  choices('mode',entries(modes));choices('fault',entries(faultNames));choices('key',entries(keys))
  choices('cargo',entries(commodityNames))
  choices('add-type',modelIds.map(k=>[k,templates[k].name]))
  numbers('dv',['X m/s','Y m/s','Z m/s'],[0,.3,0])
  numbers('turn',['ωx °/s','ωy °/s','ωz °/s'],[0,0,0])
  numbers('at',['X m','Y m','Z m'],[0,0,0])
  function source(){
    if(!id())return
    const k=which(),entry=sourceTable(s).find(row=>row.id===id())!.parameters[k]
    const fieldset=el('source')
    const text=entry.source.split(' · ')
    fieldset.replaceChildren()
    const code=document.createElement('strong')
    code.textContent=entry.grade+' 级 · '+entry.value+' '+entry.unit+' · '+entry.appliesTo
    const detail=document.createElement('p')
    if(text[0].startsWith('https://')){
      const link=document.createElement('a')
      link.href=text[0];link.textContent='公开资料';link.target='_blank';link.rel='noopener';detail.append(link,' '+text.slice(1).join(' '))
    }else detail.append(entry.source)
    detail.append(' · '+entry.date+' · '+entry.uncertainty)
    fieldset.append(code,detail)
    field('custom').value=String(s.params[id()][k]);set('change','')
  }
  function ports(){
    const ports=s.layout.instances.flatMap(p=>portList(p).filter(key=>!peer(s.layout,key.key))
      .map(t=>[t.key,p.name+' · '+t.name]))
    const host=ports.filter(([k])=>rootOf(s.layout,parentId(k))===s.reference)
    const arrival=s.layout.instances.find(i=>rootOf(s.layout,i.id)!==s.reference)
    const slot=s.mission.index===1?(arrival?.model==='Mengtian'?'mengtianSide':'wentianSide'):'forward'
    choices('host',host.length?host:ports,s.guidance?.host??('Tianhe/'+slot))
    const candidate=s.layout.instances.filter(i=>i.model==='Shenzhou14'||i.model==='Xuntian').map(i=>i.id)
    const links=s.layout.links.map(l=>{
      const host=instance(s.layout,parentId(l.host)),guest=instance(s.layout,parentId(l.guest))
      const port=portList(host).find(p=>p.key===l.host)?.name
      return [l.host,host.name+' · '+(port??l.host)+' ↔ '+guest.name]
    })
    choices('separate',links.length?links:[['','暂无连接']],s.layout.links.find(l=>candidate.includes(parentId(l.guest)))?.host)
    guests()
  }
  function guests(){
    const h=value('host')
    const others=s.layout.instances.filter(p=>h&&rootOf(s.layout,p.id)!==rootOf(s.layout,parentId(h)))
      .flatMap(p=>portList(p).filter(k=>!peer(s.layout,k.key)).map(k=>[k.key,p.name+' · '+k.name]))
    choices('guest',others.length?others:[['','暂无独立舱船']],s.guidance?.guest??others[0]?.[0])
    menu('guest').disabled=!others.length
    menu('separate').disabled=!value('separate')
    for(const k of ['approach','capture','monitor'])button(k).disabled=!others.length
    button('depart').disabled=!value('separate')
  }
  function selectedModule(){
    const active=!!id()
    button('room').disabled=!active||!templates[selected().model].interior
    if(active){
      menu('mode').value=body().mode
      button('wings').hidden=!isExtra(selected().model)
      source()
    }
    render();ctx.select(id())
  }
  function structure(reset:boolean){
    const opts=s.layout.instances.map(p=>[p.id,p.name])
    choices('module',opts,reset?s.reference:undefined)
    const truck=s.layout.instances.find(i=>['Tianzhou5','Logistics'].includes(i.model))
    const telescope=s.layout.instances.find(i=>i.model==='Xuntian')
    choices('from',opts,truck?.id??s.reference);choices('to',opts,telescope?.id??(truck?s.reference:opts[1]?.[0]))
    if(reset){
      menu('cargo').value=s.mission.index===8?'spares':'water'
      field('kg').value=s.mission.index===8?'1':'50'
      menu('fault').value=s.mission.index===9?'oxygen':'wing'
      field('delay').value=field('duration').value='0'
    }
    if(!s.config.mission)field('at0').value=s.reference?String(45*Object.keys(s.bodies).length):'0'
    ports()
    el('add-box').hidden=!!s.config.mission
    el('page-layout').classList.toggle('sim-blank',!s.reference)
    button('open-arm').disabled=button('arm').disabled=!s.layout.instances.some(p=>p.model==='Tianhe'||p.model==='Wentian')
    button('open-map').disabled=!s.reference
    for(const k of ['key','custom','apply','minus','plus'])field(k).disabled=!id()
    for(const b of el('sections').querySelectorAll('button'))b.disabled=!id()&&!['构型','总览','记录'].includes(b.textContent!)
    selectedModule()
  }
  function overview(){
    const mission=missions[s.mission.index],r=telemetry(s)
    set('mission',mission.name)
    set('result',s.mission.index?s.mission.result:s.playing?'运行中':s.elapsed?'已暂停':'待运行')
    el('result').dataset.state=s.mission.result
    const help=!s.reference?'先到“构型”页添加舱船，再启动模拟。':
      s.playing?'点选舱船后，切换仪表查看设备和物资。':'点击下方“运行”开始计时，或用“单步”推进一秒。'
    set('intro',s.mission.index?mission.intro:help)
    const next=nextStep(s)
    button('next').hidden=!next
    if(next)set('next-label',next[0])
    button('open-arm').classList.toggle('primary',s.mission.index===7&&s.mission.result==='进行中')
    list('steps',mission.required)
    for(const [i,li] of Array.from(el('steps').children).entries()){
      const status=i<s.mission.steps.length?'已完成':i===s.mission.steps.length?'当前':'待办'
      if(li.getAttribute('data-stage')!==status){
        li.setAttribute('data-stage',status)
        li.setAttribute('aria-label',status+' · '+mission.required[i])
        li.querySelector('svg')?.remove()
        if(status==='已完成')li.prepend(icon('normal'))
      }
    }
    set('conclusion',s.mission.summary)
    const limit=mission.timeLimit
    const constraint=s.mission.index===5?'，供电中断会失败':s.mission.index===10?'，停电累计 1 s 或水、食物、氧气耗尽会失败':''
    set('criteria',s.config.layout.instances.length+' 个初始舱船 · '+s.config.crew+' 人 · '+names[s.propagator]+
      (s.mission.target?' · 目标 '+fmt(s.mission.target)+(s.mission.index===6?' m':' s'):'')+
      (s.mission.index?' · 剩余 '+span(Math.max(0,limit-s.elapsed))+'。超时或离开有效轨道会失败'+constraint+'。':' · 自由运行不限时。'))
    set('tip',mission.hint)
    const warning=!!s.alarms.length
    if(el('alarm-box').dataset.warning!==String(warning)){
      el('alarm-box').dataset.warning=String(warning)
      el('alarm-title').replaceChildren(icon(warning?'alert':'normal'),'告警中心')
    }
    list('alerts',warning?s.alarms:['暂无告警'])
    if(!s.reference){el('quick').replaceChildren();return}
    quickReadings({'参考站高度':fmt(r.altitude/1000,2)+' km','太阳可见度':pct(r.light),'全场发电':kw(r.generation),
      '总质量':fmt(r.mass/1000,2)+' t','总推进剂':fmt(r.fuel)+' kg','总电量':pct(r.charge/r.capacity)})
  }
  function orbit(){
    const b=body(),p=vector(b.position),v=vector(b.velocity),a=elements(p,v),g=geodetic(p,s.utc)
    instrument(basis(b).invert().multiply(orientation(b)))
    set('orbit-name',instance(s.layout,b.id).name+' · '+modes[b.mode])
    dl('orbit',{'高度':fmt(g.height/1000,3)+' km','速度':fmt(v.length(),3)+' m/s','半长轴':fmt(a.a,2)+' m',
      '近 / 远地点':fmt(a.perigee/1000,2)+' / '+fmt(a.apogee/1000,2)+' km','周期':fmt(period(p,v)/60,3)+' min'})
    dl('elements-current',{'倾角':fmt(a.i,5)+'°','偏心率':fmt(a.e,7),'升交点赤经':fmt(a.node,3)+'°','近地点幅角':fmt(a.peri,3)+'°',
      '真近点角':fmt(a.anomaly,3)+'°','纬度 / 经度':fmt(g.lat,3)+'° / '+fmt(g.lon,3)+'°'})
    dl('spin',{'四元数 xyzw':tuple(b.q,5),'ω · °/s':tuple(b.angularVelocity.map(w=>w/DEG),5),
      'CMG · N·m·s':tuple(b.gyro),'控制力矩 N·m':tuple(b.torque),'总角动量':tuple(b.momentum)})
    const target=s.mission.index===6?s.mission.target:undefined
    set('target',target?'目标半长轴 '+fmt(target)+' ± 100 m':'维持量将半长轴调至初始值。')
    const burn=s.prediction??s.lastBurn
    const line=(i:number,digits=1)=>burn?fmt(burn.before[i],digits)+' → '+fmt(burn.after[i],digits):''
    dl('burn-data',burn?{[s.prediction?'预测':'上次执行']:burn.id,'Δv m/s':tuple(burn.dv,4),'推进剂':fmt(burn.cost,4)+' kg',
      '半长轴 m':line(0),'近地点 m':line(1),'远地点 m':line(2),'倾角 °':line(3,4)}:{})
    set('model',names[b.id!==s.reference&&s.propagator==='sgp4'?'numerical':s.propagator]+' · '+eop(s.utc).quality+' · 机动预测采用瞬时脉冲和密切轨道。')
    set('state-view','GCRF · m\n'+tuple(b.position,2)+'\nm/s\n'+tuple(b.velocity,3))
    const initial=s.config.initial
    if(initial.kind==='gp'){
      const gp=readGP(initial.data)
      set('reference',(initial.data===JSON.stringify(sampleOrbit.omm)?'CelesTrak · '+sampleOrbit.retrieved:'用户根数')+
        ' · NORAD '+gp.catalog+' · 历元 '+utc(gp.utc)+' UTC · 已相隔 '+fmt(Math.abs(s.utc-gp.utc)/day,2)+' 天。超过 7 天谨慎解读。')
    }else set('reference','自定义轨道，历元 '+utc(s.config.epoch)+' UTC。')
  }
  function rendezvous(){
    const d=s.approach
    el('phase').dataset.ready=String(!!d&&readyToLock(d))
    set('phase',d?s.guidance!.phase+' · '+(readyToLock(d)?'可以接合':'未满足捕获条件'):value('guest')?'选择两端接口并开始监视':'当前没有可接近的独立舱船')
    dl('relative',d?{'距离':fmt(d.distance,3)+' m','相对速度':fmt(d.speed,4)+' m/s','姿态偏差':fmt(d.angle,3)+'°',
      '相对角速度':fmt(d.spin,4)+'°/s','位置 m':tuple(d.relative,3),'速度 m/s':tuple(d.velocity,4)}:{})
    button('stop-guide').disabled=!s.guidance
  }
  function power(){
    const t=telemetry(s),r=s.stores[id()],p=s.params[id()]
    const served=Object.values(s.stores).reduce((n,v)=>n+v.served,0),net=t.demand-t.generation
    dl('totals',{'发电':kw(t.generation),'请求 / 供给':kw(t.demand)+' / '+kw(served),'储能':kwh(t.charge)+' / '+kwh(t.capacity),
      '电池余量':pct(t.charge/t.capacity),'当前负载估算':net>0?span(Object.entries(s.stores).reduce((n,[id,r])=>n+r.charge*s.params[id].dischargeEfficiency,0)/net):'净充电或平衡'})
    dl('solar',{'日照 / 自遮挡':pct(s.illumination)+' / '+pct(r.shade),'跟踪角':fmt(r.tracking/DEG)+'°','面积':fmt(p.solarArea)+' m²',
      '有效发电面积':fmt(p.solarArea*p.activeFraction)+' m²','转换效率':pct(p.efficiency),'发电 / 负载':kw(r.generation)+' / '+kw(r.served),'电池':kwh(r.charge)+' / '+kwh(r.capacity)})
    set('tracker',r.settings.tracker?'关闭跟踪':'开启跟踪');set('wings',selected().deployed===false?'展开太阳翼':'收拢太阳翼')
    curve('power',rows,[r=>r.generation/1000,r=>r.demand/1000])
    curve('soc',rows,[r=>100*r.charge/r.capacity])
  }
  function resources(){
    const r=s.stores[id()],p=s.params[id()]
    const days=(n:number,rate:number)=>fmt(n,2)+' kg · '+fmt(serviceDays(n,rate))+' 天'
    dl('air',p.volume?{'驻留乘员':r.crew+' 人','密封容积':fmt(p.volume)+' m³','总压':fmt(r.pressure/1000,2)+' kPa',
      '氧分压':fmt(r.oxygen*259.84*r.temperature/p.volume/1000,3)+' kPa',
      '二氧化碳':fmt(r.co2*188.92*r.temperature/p.volume/r.pressure*1e6,0)+' ppm','温度':fmt(r.temperature-273.15,2)+' °C','相对湿度':pct(r.humidity)}:{'密封容积':'无'})
    dl('stock',{'水':days(r.water,r.waterRate),'食物':days(r.food,r.foodRate),'氧气':days(r.oxygen,r.oxygenRate),
      '推进剂':days(r.propellant,r.fuelRate),'累计消耗':fmt(r.fuelSpent,3)+' kg','实验物资':fmt(r.science)+' kg','备件':fmt(r.spares)+' kg','废物':fmt(r.waste)+' kg'})
    curve('fuel',rows,[r=>r.fuel]);curve('air',rows,[r=>r.oxygen,r=>r.co2]);curve('ration',rows,[r=>r.water,r=>r.food])
  }
  function devices(){
    const r=s.stores[id()],arm=s.layout.arm
    set('master',r.settings.power?'关闭舱段电源':'接通舱段电源')
    set('joints',arm?arm.base+' · '+arm.angles.map((a,i)=>'J'+(i+1)+' '+fmt(a/DEG)+'°').join('  '):'尚未启用机械臂')
    const scheduled=s.faults.filter(f=>f.id===id()&&(f.end===null||f.end>s.elapsed))
    button('repair').classList.toggle('primary',scheduled.some(f=>!f.repaired&&f.start<=s.elapsed&&f.key===value('fault')))
    list('scheduled',scheduled.map(f=>faultNames[f.key]+' · '+(f.repaired?'维修中':f.start>s.elapsed?'T+'+span(f.start):'已触发')+(f.end?' 至 '+span(f.end):'')))
    const node=el('devices')
    for(const [k,d] of Object.entries(r.devices)){
      let row=document.getElementById('sim-device-'+k)
      if(!row){
        row=document.createElement('div');row.id='sim-device-'+k
        const b=document.createElement('button')
        b.onclick=()=>send({type:'device',id:id(),key:k,value:!s.stores[id()].settings[k]})
        row.append(document.createElement('span'),document.createElement('small'),b);node.append(row)
      }
      row.children[0].textContent=d.name
      row.children[1].textContent=d.state+' · '+compact(d.watts)+' W'
      const b=row.children[2] as HTMLButtonElement
      b.textContent=typeof r.settings[k]==='boolean'?(r.settings[k]?'关闭':'开启'):'自动'
      b.disabled=typeof r.settings[k]!=='boolean'||['故障','维修中'].includes(d.state)
      b.setAttribute('aria-label',b.textContent+' '+d.name)
      row.dataset.status=d.state
    }
  }
  function connections(){
    const node=el('links')
    const sig=JSON.stringify([s.layout.links,Object.values(s.buses).map(b=>[b.power,b.materials]),s.doors,s.layout.instances.map(p=>p.name)])
    const flux=(line:Element,key:string)=>{
      const b=s.buses[key],last=b.lastTransfer
      const display=(n:number,unit:string)=>Math.abs(n)<.005?'0 '+unit:(n>0?'→ ':'← ')+fmt(Math.abs(n),2)+' '+unit
      line.textContent=display((b.watts??0)/1000,'kW')+'   '+display((b.gas??0)*1000,'g/s')+
        (last?'   '+commodityNames[last.key]+display(last.kg,'kg')+' · '+span(last.time):'')
    }
    if(node.dataset.structure===sig){
      s.layout.links.forEach((l,i)=>flux(node.children[i].children[2],l.host))
      return
    }
    node.dataset.structure=sig;node.replaceChildren()
    for(const l of s.layout.links){
      const row=document.createElement('div'),title=document.createElement('strong'),flow=document.createElement('p')
      const line=document.createElement('div');line.className='sim-row'
      const a=instance(s.layout,parentId(l.host)),b=instance(s.layout,parentId(l.guest))
      title.textContent=a.name+' ↔ '+b.name
      const name=(k:string,p:typeof a)=>portList(p).find(port=>port.key===k)?.name??k
      flow.textContent=name(l.host,a)+' ↔ '+name(l.guest,b)
      flow.title=l.host+' ↔ '+l.guest
      const walk=portList(a).some(k=>k.key===l.host&&k.walkable)&&portList(b).some(k=>k.key===l.guest&&k.walkable)
      for(const route of ['power','materials','air'] as const){
        const item=document.createElement('button')
        const current=route==='air'?[l.host,l.guest].every(k=>s.doors.includes(k)):s.buses[l.host][route]
        item.disabled=route==='air'&&!walk
        item.textContent=item.disabled?'无通道':({power:'电力',materials:'物资',air:'舱门'}[route]+(current?' 通':' 断'))
        item.setAttribute('aria-pressed',String(current))
        item.onclick=()=>send(route==='air'?{type:'door',port:l.host,open:!current,paired:true}:{type:'bus',route,port:l.host,value:!current})
        line.append(item)
      }
      const net=document.createElement('output');flux(net,l.host)
      row.append(title,flow,net,line);node.append(row)
    }
    if(!s.layout.links.length)node.textContent='尚无连接'
  }
  function configuration(){
    connections()
    if(!id()){dl('mass',{});set('tensor','—');set('source','请先加入舱船');return}
    const b=body()
    dl('mass',{'组合体根':instance(s.layout,b.id).name,'总质量':fmt(b.mass,2)+' kg','质心 XYZ · m':tuple(b.center,3),'当前舱干质量':fmt(s.params[id()].dryMass)+' kg'})
    set('tensor',[0,1,2].map(i=>[0,3,6].map(k=>compact(b.inertia[i+k]).padStart(9)).join(' ')).join('\n'))
  }
  function records(){
    set('rows',rows.length+' 个采样点 · CSV 采用国际单位制。JSON 含初始条件、指令与当前快照。')
    const history=s.log.slice(-100).reverse()
    const signature=JSON.stringify(history)
    if(el('events').dataset.items===signature)return
    el('events').dataset.items=signature
    el('events').replaceChildren(...history.map(e=>{
      const li=document.createElement('li'),time=document.createElement('time'),message=document.createElement('span')
      time.textContent=span(e.time)
      time.dateTime='PT'+e.time+'S'
      message.textContent=e.message
      li.dataset.level=e.level
      li.append(time,message)
      return li
    }))
  }
  function render(){
    if(!s)return
    lastRender=performance.now()
    set('title',s.config.name===missions[s.mission.index].name?'运行仪表':s.config.name)
    set('elapsed','T+'+span(s.elapsed));set('utc',utc(s.utc).slice(0,19).replace('T',' ')+' UTC')
    set('play-label',s.playing?'暂停':'运行')
    el('bar').dataset.running=String(s.playing)
    el('bar').dataset.warning=String(!!s.alarms.length||s.mission.result==='失败')
    button('play').title=s.playing?'暂停运行':'开始或继续运行'
    set('status',s.playing?(s.guidance?.phase??(s.alarms.length?s.alarms[0]:'运行中')):s.pausedBy||'已暂停')
    el('status').title=el('status').textContent??''
    menu('rate').value=String(s.rate)
    button('step').disabled=s.playing||!s.reference;button('play').disabled=!s.reference
    if(el('panel').hidden)return
    if(page==='总览')overview()
    else if(page==='构型')configuration()
    else if(page==='记录')records()
    else if(id()){
      if(page==='轨道')orbit()
      if(page==='交会')rendezvous()
      if(page==='能源')power()
      if(page==='物资')resources()
      if(page==='设备')devices()
    }
  }
  new ResizeObserver(()=>{
    if(s&&!s.playing&&!el('panel').hidden&&['能源','物资'].includes(page))render()
  }).observe(el('scroll'))
  module.onchange=selectedModule;menu('host').onchange=guests;menu('key').onchange=source
  menu('fault').onchange=devices
  on('next',()=>{
    const next=nextStep(s)
    if(!next)return
    const [,target,anchor]=next
    view(target)
    const section=!s.reference?'add-box':'page-'+pages[target]
    const destination=anchor?el(anchor):el(section).querySelector('h3')!
    destination.tabIndex=-1
    destination.focus({preventScroll:true})
    if(anchor)destination.scrollIntoView({block:'start'})
  })
  menu('rate').onchange=()=>send({type:'warp',rate:num('rate')})
  on('show',()=>expand(!!el('panel').hidden))
  on('hide',()=>{expand(false);button('show').focus()})
  on('play',()=>send({type:s.playing?'pause':'play'}));on('step',()=>send({type:'step'}))
  on('reset',()=>{if(confirm('从起点重新运行？初始舱船的故障计划和已保存的检查点都会保留。'))send({type:'reset'})})
  on('back',ctx.exit);on('new',()=>ctx.newRun());on('recover',()=>ctx.newRun(true))
  on('room',()=>ctx.enter(id()));on('arm',ctx.arm);on('open-arm',ctx.arm)
  on('ground',ctx.showMap);on('open-map',ctx.showMap)
  on('save',()=>ctx.save(value('save-name')));on('checkpoint',()=>ctx.save(s.config.name+' · '+span(s.elapsed)))
  on('json',()=>download(s.config.name,ctx.exportRun()));on('csv',()=>download(s.config.name+'-遥测',csv(rows),'csv'))
  on('sources',()=>download(s.config.name+'-参数',sourceTable(s)))
  on('orient',()=>send({type:'mode',id:body().id,mode:value('mode') as AttitudeMode}))
  on('slew',()=>send({type:'attitude',id:body().id,rate:vectorFields('turn')}))
  on('forecast',()=>send({type:'predict',id:body().id,dv:vectorFields('dv')}))
  on('burn',()=>send({type:'burn',id:body().id,dv:vectorFields('dv')}))
  on('raise',()=>{
    const p=vector(body().position),v=vector(body().velocity),axes=basis(body()).invert()
    const local=v.applyQuaternion(axes),target=s.mission.index===6?s.mission.target!:initialAxis
    const speed=Math.sqrt(mu*(2/p.length()-1/target)-local.z**2-local.x**2)
    if(!Number.isFinite(speed))throw Error('当前半径无法通过沿轨脉冲达到目标')
    field('dv0').value=field('dv2').value='0';field('dv1').value=fmt(speed-local.y,6)
    button('forecast').click()
  })
  for(const type of ['monitor','capture','approach'] as const)on(type,()=>send({type,host:value('host'),guest:value('guest'),twist:num('twist')}))
  on('depart',()=>send({type:'depart',port:value('separate')}));on('stop-guide',()=>send({type:'cancelGuidance'}))
  on('transfer',()=>send({type:'transfer',from:value('from'),to:value('to'),key:value('cargo') as Commodity,kg:num('kg')}))
  on('trigger',()=>send({type:'fault',id:id(),key:value('fault') as Fault,delay:num('delay'),duration:num('duration')}))
  on('repair',()=>send({type:'repair',id:id(),key:value('fault') as Fault}))
  on('tracker',()=>send({type:'device',id:id(),key:'tracker',value:!s.stores[id()].settings.tracker}))
  on('master',()=>send({type:'device',id:id(),key:'power',value:!s.stores[id()].settings.power}))
  on('wings',()=>send({type:'wing',id:id(),deployed:selected().deployed===false}))
  on('add',()=>send({type:'insert',model:value('add-type') as ModelId,at:vectorFields('at')}))
  on('apply',()=>send({type:'parameter',id:id(),key:which(),value:num('custom')}))
  on('minus',()=>ctx.diagnostic(id(),which(),.8));on('plus',()=>ctx.diagnostic(id(),which(),1.2))
  let initialAxis=0
  return {module,notice,select(key:string){module.value=key;selectedModule()},
    active(flag:boolean){
      el('bar').hidden=!flag;el('panel').hidden=!flag;el('toast').hidden=true
      if(!flag)resetPlots()
    },
    show(state:SimulationState,samples:Telemetry[],reset:boolean,command?:Command){
      s=state;rows=samples
      const sig=JSON.stringify([s.layout.instances.map(i=>i.id),s.layout.links])
      if(reset){
        resetPlots()
        const initial=initialState(s.config.initial,s.config.epoch)
        initialAxis=elements(vector(initial.position),vector(initial.velocity)).a
        field('save-name').value=s.config.name+' · 检查点'
        set('local','自动检查点将保存在此浏览器。');field('twist').value=String(s.guidance?.twist??0)
        page=s.reference?'总览':'构型'
      }
      if(reset||last!==sig){last=sig;structure(reset)}
      if(reset)view(page)
      if(command?.type==='parameter')source()
      if(command?.type==='attitude')menu('mode').value='free'
      if(command||!s.playing||performance.now()-lastRender>(matchMedia('(pointer:coarse)').matches?350:160))render()
    }}
}
