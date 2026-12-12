// Device controls are scoped by module instance; the simulation adapter can
// override their effective state when a device has failed or is load-shed.
export type Setting=number|boolean
export type CabinState=Record<string,Setting>
export type CabinStore=Record<string,CabinState>
export type DeviceBridge={
  read:(id:string)=>CabinState|undefined
  write:(id:string,device:string,value:Setting)=>void
  door?:(key:string,open:boolean)=>void
  blocked?:(id:string,device:string)=>string|undefined
  info?:(id:string)=>string
}
export const baseSettings:CabinState={power:true,lighting:true,brightness:.85,fan:true,screen:true,
  curtain:false,restraint:true,locker:false,heater:false,exercise:false,resistance:.4,glove:false,
  sample:false,experiment:false,materials:false,fluid:false,platform:false,airlock:false,
  lamp:false,water:true,tracker:true}
export const devices={
  power:['舱段电源','控制本舱的普通用电设备。应急照明单独供电。'],
  screen:['状态屏','查看电源、通风和运行状态。'],
  lighting:['主照明','开关舱顶照明，亮度可单独调节。'],
  fan:['通风机','维持本舱通风并产生低频气流声。'],
  lamp:['阅读灯','睡眠区局部补光。'],
  curtain:['睡眠隔帘','打开或收拢隔帘。'],
  restraint:['固定带','展开或收起蓝色寝具上的固定带。'],
  locker:['储物柜','拉出或推回食品储物软包。'],
  heater:['食品加热器','开启时增加本舱用电和散热。'],
  water:['水箱状态','切换水箱状态显示。'],
  exercise:['脚踏训练器','启动踏板。阻力越高，转动越慢。'],
  glove:['手套箱','将操作袖套送到工作位。'],
  sample:['样品架','抽出样品前请停止实验。'],
  experiment:['实验柜','样品架就位后可启动实验。'],
  materials:['材料科学柜','升起或收回样品筒。'],
  fluid:['流体实验柜','切换流体设备与状态指示灯。'],
  platform:['载荷平台','平台移到气闸后才可打开教学外舱门。'],
  airlock:['气闸外门','舱内双侧通道关闭后才可操作外门。']
} as const
export type DeviceId=keyof typeof devices
const common:DeviceId[]=['power','screen','lighting','fan']
export function equipmentFor(model:string):DeviceId[]{
  if(model==='Tianhe')return [...common,'lamp','curtain','restraint','locker','heater','water','exercise']
  if(model==='Wentian')return [...common,'lamp','curtain','glove','sample','experiment','airlock']
  if(model==='Mengtian')return [...common,'materials','fluid','experiment','platform','airlock']
  return [...common,'locker','water']
}
export function interlock(state:CabinState,k:DeviceId,opening:boolean,doorsOpen:boolean){
  if(k!=='power'&&!state.power&&!['restraint','curtain','locker'].includes(k))return '请先接通舱段电源'
  if(k==='sample'&&opening&&state.experiment)return '实验正在进行，先停止实验'
  if(k==='experiment'&&opening&&state.sample)return '先收回样品架'
  if(k==='platform'&&!opening&&state.airlock)return '先关闭外舱门'
  if(k==='airlock'&&opening&&doorsOpen)return '请关闭本舱所有通道门'
}
