import { Matrix4, Quaternion, Vector3 } from 'three'
import { collides } from './collision.ts'
import { isCraft, names, owner, portNames, preset, setCraftVisible, solve,
  type CraftId, type Frames, type Layout, type Link, type ModuleId, type Port, type PresetId } from './layout.ts'

type Kind = 'transfer' | 'arrive' | 'depart' | 'align'
export type Step = {
  kind: Kind
  id: ModuleId
  port: Port
  reverse: boolean
  before: Layout
  after: Layout
  poses: Map<ModuleId, Matrix4>
  start: Matrix4
  end: Matrix4
  seconds: number
  date: string
  summary: string
}

export const point = (m:Matrix4) => new Vector3().setFromMatrixPosition(m)
export function ease(t:number, a=0, b=1) {
  const u = Math.max(0, Math.min(1, (t-a)/(b-a)))
  return u*u*u*(10+u*(6*u-15))
}
const forward:Port = 'Tianhe/forward'
const side = (id:ModuleId):Port => id==='Wentian' ? 'Tianhe/wentianSide' : 'Tianhe/mengtianSide'
const dock = (id:ModuleId, host:Port):Link => ({
  host, guest:(id+'/dock') as Port, twistDeg:host!==forward ? 0 : id==='Wentian' ? -90 : 90,
})
const mounted = (layout:Layout,id:ModuleId) => layout.links.find(l=>owner(l.guest)===id)
const same = (a:Matrix4,b:Matrix4) => a.elements.every((x,i)=>Math.abs(x-b.elements[i])<1e-6)

export function makeStep(before:Layout,after:Layout,frames:Frames,kind:Kind,id:ModuleId,port:Port,date:string):Step {
  const poses=solve(before,frames)
  const start=poses.get(id),end=solve(after,frames).get(id)
  const verb=kind==='transfer'?'转至':kind==='depart'?'撤离':kind==='align'?'复位至':'对接'
  return {kind,id,before,after,port,poses,start:(start??end)!,end:(end??start)!,
    reverse:kind==='depart'||kind==='transfer' && port===forward,
    seconds:kind==='transfer'?12:8,date,summary:names[id]+verb+portNames[port]}
}

function pathIsClear(step:Step,frames:Frames) {
  const moving=new Set([step.id])
  const count=Math.max(120,Math.ceil(point(step.start).distanceTo(point(step.end))*24))
  if(count>2400)return false
  for(let i=0;i<=count;i++){
    const frame=sampleStep(step,i/count,frames)
    if(collides(frame.poses,moving,frame.wing))return false
  }
  return true
}

export type CraftChange = {craft:CraftId; visible:boolean; after:Layout; step:Step|null}

export function planCraftChange(before:Layout,craft:CraftId,visible:boolean,frames:Frames):CraftChange {
  const after=setCraftVisible(before,craft,visible,frames)
  if(visible && collides(solve(after,frames),new Set([craft])))
    throw new Error('停靠位置与现有模型相交，请先移开遮挡的舱段')
  const dock:Port=`${craft}/dock`
  const edge=(visible?after:before).links.find(l=>l.guest===dock || l.host===dock)
  const port=edge && (edge.guest===dock?edge.host:edge.guest)
  // No release stroke for a ship already detached in the editor.
  let step:Step|null=null
  if(after!==before && port){
    step=makeStep(before,after,frames,visible?'arrive':'depart',craft,port,'')
    if(!before.presetId && !pathIsClear(step,frames))
      throw new Error((visible?'接近':'撤离')+'路径受阻，请先移开遮挡的舱段')
  }
  return {craft,visible,after,step}
}

// Stable layouts belong to the editor. Intermediate layouts and poses are private
// to the player, so nobody can walk through a hatch halfway through a transfer.
export function planTransition(from:Layout, target:PresetId, frames:Frames):Step[]|null {
  const goal = preset(target)
  const steps:Step[]=[]
  let state=from
  function add(kind:Kind,id:ModuleId,next:Layout,port:Port,date='') {
    steps.push(makeStep(state,next,frames,kind,id,port,from.presetId?date:''))
    state=next
  }
  function place(id:ModuleId,port:Port|null,kind:Kind,date='') {
    const roots={...state.roots}
    delete roots[id]
    const links=state.links.filter(l=>owner(l.guest)!==id)
    const present=state.present.filter(x=>x!==id)
    if(port) { links.push(dock(id,port)); present.push(id) }
    add(kind,id,{...state,roots,links,present,presetId:null},port??forward,date)
  }
  const has=(id:ModuleId)=>state.present.includes(id)
  const wants=(id:ModuleId)=>goal.present.includes(id)
  const host=(id:ModuleId)=>mounted(state,id)?.host
  // A hand-built chain or an arbitrary roll has no validated transfer path.
  if(!from.presetId && (!same(solve(from,frames).get('Tianhe')!,new Matrix4()) ||
    host('Mengtian')===forward ||
    from.present.filter(isCraft).some(id=>{
      const edge=mounted(from,id),home=mounted(preset('afterArrival'),id)!
      return edge?.host!==home.host || edge.twistDeg%360!==0
    }) ||
    from.links.some(l=>{
      const id=owner(l.guest)
      return owner(l.host)!=='Tianhe' || (!isCraft(id) &&
        ((l.host!==forward && l.host!==side(id)) || (l.twistDeg-dock(id,l.host).twistDeg)%360!==0))
    }))) return null

  for(const id of ['Shenzhou15','Tianzhou5','Shenzhou14'] as const) {
    if(has(id) && (!wants(id) || id==='Shenzhou15' && !has('Mengtian'))) {
      add('depart',id,setCraftVisible(state,id,false,frames),host(id)!)
    }
  }
  // Detached modules may approach their destination directly if the entire
  // interpolated path clears the other bodies. Never invent a historical event.
  for(const id of ['Mengtian','Wentian'] as const) {
    if(!has(id) || host(id)) continue
    const port=mounted(goal,id)?.host??side(id)
    if(state.links.some(l=>l.host===port)) return null
    place(id,port,'align')
  }
  if(has('Mengtian') && !wants('Mengtian')) {
    if(host('Mengtian')!==forward) {
      if(host('Wentian')===forward) return null
      place('Mengtian',forward,'transfer')
    }
    place('Mengtian',null,'depart')
  }
  const wentianPort=mounted(goal,'Wentian')!.host
  if(host('Wentian')!==wentianPort) {
    place('Wentian',wentianPort,'transfer',wentianPort===forward?'':'2022-09-30')
  }
  if(wants('Mengtian')) {
    if(!has('Mengtian')) place('Mengtian',forward,'arrive','2022-11-01')
    if(host('Mengtian')===forward) place('Mengtian',side('Mengtian'),'transfer','2022-11-03')
  }
  for(const id of goal.present.filter(isCraft)) {
    if(!has(id)) add('arrive',id,setCraftVisible(state,id,true,frames),mounted(goal,id)!.host,
      id==='Shenzhou15'?'2022-11-30':'')
  }
  if(!from.presetId && !steps.every(step=>pathIsClear(step,frames)))return null
  return steps
}

export type Arm = { shoulder:Vector3; base:Vector3; mountGuide:Vector3; grip:number }
const shoulderReach=1.36
const armZ=-2.39
const zAxis=new Vector3(0,0,1)

// The base lies on the perpendicular bisector of the two shoulder locations.
// Its two joints describe a rigid link: rotating the shoulder about the base
// and counter-rotating the module gives clearance around the node.
function transfer(step:Step,u:number,grip:number) {
  const sign=step.id==='Mengtian'?1:-1
  const front=step.reverse?step.end:step.start
  const lateral=step.reverse?step.start:step.end
  const a=point(front).add(new Vector3(0,shoulderReach,armZ))
  const b=point(lateral).add(new Vector3(sign*shoulderReach,0,armZ))
  const base=a.clone().lerp(b,.5)
  const normal=b.clone().sub(a).setZ(0).normalize().applyAxisAngle(zAxis,sign*Math.PI/2)
  base.addScaledVector(normal,-.18)
  const start=a.clone().sub(base),end=b.clone().sub(base)
  const angle=Math.atan2(start.x*end.y-start.y*end.x,start.x*end.x+start.y*end.y)
  const shoulder=start.applyAxisAngle(zAxis,angle*u).add(base).setZ(a.z+(b.z-a.z)*u)
  // Counter-rotate the cabin sooner on release and later on capture. A
  // constant yaw rate sweeps the projecting petals sideways through the
  // opposite set, even with their final azimuths correctly staggered.
  const yaw=.30*u+.35*(1-(1-u)**6+u**6)
  const transform=new Matrix4().makeRotationZ(sign*(1-yaw)*Math.PI/2)
  const offset=new Vector3(sign*shoulderReach,0,armZ).applyMatrix4(transform)
  transform.setPosition(shoulder.clone().sub(offset))
  // Aim clear of the hub fittings. The end of the post and underside
  // of its mounting pad are cut to the actual hull, not to this point.
  const mountGuide=new Vector3(point(front).x+sign*.81,point(lateral).y+.64,-.97)
  return { transform:u===0?front:u===1?lateral:transform,arm:{shoulder,base,mountGuide,grip} }
}

// Nominal planes use the same port origins as solve(). The renderer
// offsets the face by the measured rise of the particular GLB rim.
export function dockingWindow(kind:Kind){
  return kind==='transfer'?{touch:.65,seated:.91}:{touch:.46,seated:.80}
}

const capture=.11, buffer=.31, pull=.54, lock=.79
function stage(s:number){
  return s<capture?'对接环接触':s<buffer?'对接环捕获':s<pull?'缓冲':s<lock?'收拢':'锁紧'
}

function interpolate(a:Matrix4,b:Matrix4,u:number){
  if(u===0)return a
  if(u===1)return b
  const q=new Quaternion().setFromRotationMatrix(a).slerp(new Quaternion().setFromRotationMatrix(b),u)
  return new Matrix4().makeRotationFromQuaternion(q).setPosition(point(a).lerp(point(b),u))
}

export function sampleStep(step:Step,t:number,frames:Frames) {
  const {id,kind,reverse}=step
  const poses=new Map(step.poses)
  let phase:string,arm:Arm|undefined,pose:Matrix4,tilt=0,span=1
  const port=kind==='transfer' && t<.53?mounted(step.before,id)!.host:step.port
  const host=poses.get(owner(port))!.clone().multiply(frames[port])
  const guest=frames[(id+'/dock') as Port]
  const seat=step.end.clone().multiply(guest)
  const {touch,seated}=dockingWindow(kind)
  // Only departure plays the stroke backwards. Turning back to the
  // forward port still ends with a new, forward-running capture sequence.
  const u=kind==='depart'?1-t:t
  const s=(u-touch)/(seated-touch)
  const closure=.28*ease(s,buffer,pull)+.72*ease(s,pull,lock)
  let face:Matrix4
  if(kind==='transfer') {
    const travel=Math.max(0,Math.min(1,(t-.29)/(touch-.29)))
    // Stop just short of full rotation. A gimballed capture collar meets
    // the host while the rigid arm still has travel left for pull-in.
    const contactTurn=.972
    const turn=contactTurn*travel*travel*(3-2*travel)+(1-contactTurn)*closure
    const arc=reverse?1-turn:turn
    const grip=Math.max(0,Math.min(1,(t-.035)/.175,(.99-t)/(.99-seated)))
    const result=transfer(step,arc,grip)
    pose=result.transform
    arm=result.arm
    if(id==='Mengtian') tilt=1-ease(arc,.27,.83)
    face=interpolate(pose.clone().multiply(guest),seat,ease(t,touch-.055,touch))
    phase=t<.21?'转位臂抓接基座':t<.29?'原端口解锁':t<.355?'离开原端口':
      t<touch-.065?'平面转位':t<seated?'对准'+portNames[step.port]:t<.99?'转位臂收回':'转位完成'
  } else {
    const axis=zAxis.clone().transformDirection(host)
    const offset=(m:Matrix4,d:number)=>m.clone().setPosition(point(m).addScaledVector(axis,d))
    const stroke=.18*(1-closure)
    // Free flight ends when the leading face reaches the host. After
    // that the face stays still while the module and damper rods close up.
    const align=kind==='align'
    const clearance=align ? .4*(1-ease(u,.30,touch)):
      86*(1-ease(u,0,.295))+1.4*(1-ease(u,.29,touch))
    pose=offset(step.end,stroke+clearance)
    face=offset(seat,clearance)
    if(align){
      pose=interpolate(step.start,pose,ease(u,0,.30))
      face=interpolate(pose.clone().multiply(guest),face,ease(u,.30,.39))
    }else if(id==='Mengtian'){
      tilt=1
      span=.28+.72*ease(u,seated,.995)
    }
    if(kind==='depart'){
      phase=u>=seated && id==='Mengtian'?'收拢太阳翼':s>=lock?'对接环解锁':
        s>=buffer?'伸出对接环':s>=0?'释放捕获':'沿端口轴线撤离'
    }else{
      phase=u<.30?(align?'复位至':'接近')+portNames[port]:u<seated?'减速对准':
        id==='Mengtian'&&!align?'太阳翼二次展开':'对接完成'
    }
  }
  // Gate both the caption and the two sets of claws on actual concentric,
  // opposing mating frames, independently of the requested playback time.
  const source=kind==='transfer' && port!==step.port
  const touching=point(face).distanceToSquared(point(host))<1e-12 &&
    zAxis.clone().transformDirection(face).dot(zAxis.clone().transformDirection(host))<-1+1e-10
  const caught=source?1-ease(t,.25,.29):touching?ease(s,capture,buffer):0
  const locked=source?1-ease(t,.21,.25):touching?ease(s,lock,1):0
  if(kind!=='depart' && s>=0){
    if(!touching)phase='对准'+portNames[port]
    else if(u<seated)phase=stage(s)
  }
  poses.set(id,pose)
  const wing=new Matrix4().makeRotationX(tilt*Math.PI/6).scale(new Vector3(1,span,1))
  return {poses,wing,arm,ring:{face,caught,locked},port,host,phase}
}
export type MotionFrame = ReturnType<typeof sampleStep>
