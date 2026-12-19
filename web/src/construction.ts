import {Matrix4,Quaternion,Vector3} from 'three'
import {checkPath,Interference} from './clearance.ts'
import {join,members,parentId,peer,portFrame,portList,resolveLayout,verified,type LayoutV2} from './workspace.ts'
import {pose,type Frames} from './layout.ts'

export type TransformMap=Map<string,Matrix4>
export type DockCandidate={host:string;guest:string;angle:number;distance:number;start:Vector3;end:Vector3}
export const position=(m:Matrix4)=>new Vector3().setFromMatrixPosition(m)
export const forward=(m:Matrix4)=>new Vector3(0,0,1).transformDirection(m)
const spin=(m:Matrix4)=>new Quaternion().setFromRotationMatrix(m)
const unit=new Vector3(1,1,1)
export function selectedGroup(state:LayoutV2,selection:Iterable<string>){
  const group=new Set<string>()
  for(const key of selection)if(!group.has(key))for(const id of members(state,key))group.add(id)
  return group
}
export function moved(state:LayoutV2,frames:Frames,selection:Set<string>,active:string,target:Matrix4){
  const poses=resolveLayout(state,frames),origin=poses.get(active)!
  const delta=target.clone().multiply(origin.clone().invert())
  const roots={...state.roots}
  for(const id of selection)if(roots[id])roots[id]=pose(delta.clone().multiply(poses.get(id)!))
  return {...state,roots}
}
export function safeMove(start:LayoutV2,end:LayoutV2,frames:Frames,selection:Set<string>,active:string){
  verified(end,frames)
  const before=resolveLayout(start,frames),a=before.get(active)!,b=resolveLayout(end,frames).get(active)!
  checkPath(start,before,selection,position(a),position(b).sub(position(a)),spin(b).multiply(spin(a).invert()))
}
export function portsInSpace(state:LayoutV2,frames:Frames,poses=resolveLayout(state,frames)){
  const map=new Map<string,Matrix4>()
  for(const item of state.instances)for(const p of portList(item))
    map.set(p.key,poses.get(item.id)!.clone().multiply(portFrame(state,p.key,frames)))
  return map
}
export function offsetBetween(guest:string,host:string,positions:TransformMap):DockCandidate{
  const a=positions.get(guest)!,b=positions.get(host)!
  const start=position(a),end=position(b)
  return {host,guest,start,end,distance:start.distanceTo(end),angle:forward(a).angleTo(forward(b).negate())*180/Math.PI}
}
export function candidates(state:LayoutV2,frames:Frames,group:Set<string>){
  const space=portsInSpace(state,frames)
  const free=[...space.keys()].filter(key=>!peer(state,key))
  const options:DockCandidate[]=[]
  for(const a of free)if(group.has(parentId(a)))for(const b of free)if(!group.has(parentId(b))){
    const option=offsetBetween(a,b,space)
    if(option.distance<=2&&option.angle<=30)options.push(option)
  }
  return options.sort((a,b)=>a.distance-b.distance||a.angle-b.angle)
}

export function rollChoices(state:LayoutV2,frames:Frames,host:string,guest:string,preferred:number){
  const valid:{layout:LayoutV2;roll:number}[]=[],failures:Error[]=[]
  for(const shift of [0,90,-90,180]){
    const roll=((preferred+shift+540)%360)-180
    try{valid.push({layout:join(state,host,guest,roll,frames),roll})}
    catch(err){if(!(err instanceof Error))throw err;failures.push(err)}
  }
  return {valid,failures}
}
export function nearestSnap(state:LayoutV2,frames:Frames,group:Set<string>){
  let conflict:Error|undefined
  for(const pair of candidates(state,frames,group)){
    const {valid,failures}=rollChoices(state,frames,pair.host,pair.guest,0)
    conflict??=failures[0]
    for(const choice of valid){
      const id=parentId(pair.guest)
      const from=resolveLayout(state,frames),to=resolveLayout(choice.layout,frames)
      const rotation=spin(to.get(id)!).multiply(spin(from.get(id)!).invert())
      try{
        checkPath(state,from,group,position(from.get(id)!),position(to.get(id)!).sub(position(from.get(id)!)),rotation)
        return {pair,choice,rolls:valid.map(c=>c.roll)}
      }catch(e){if(e instanceof Interference)conflict=e;else throw e}
    }
  }
  if(conflict)throw conflict
}

export type Travel={origin:TransformMap;mobile:Set<string>;id:string;waypoints:Matrix4[];duration:number}
export function alongRoute(route:Travel,t:number){
  const {origin,id,waypoints,mobile}=route
  const u=Math.min(1,Math.max(0,t))*(waypoints.length-1)
  const i=Math.min(waypoints.length-2,Math.floor(u)),s=u-i
  const a=waypoints[i],b=waypoints[i+1]
  const f=s*s*(3-2*s)
  const pivot=new Matrix4().compose(position(a).lerp(position(b),f),spin(a).slerp(spin(b),f),unit)
  const delta=pivot.multiply(origin.get(id)!.clone().invert())
  return new Map([...mobile].map(key=>[key,delta.clone().multiply(origin.get(key)!)]))
}
// Manual selection may require backing away from the old port first.
// Try a direct motion, then routes with increasing stand-off at both ends.
export function planApproach(state:LayoutV2,aligned:LayoutV2,frames:Frames,host:string,guest:string){
  const id=parentId(guest),mobile=members(state,id)
  const origin=resolveLayout(state,frames),end=resolveLayout(aligned,frames)
  const initial=origin.get(id)!,final=end.get(id)!
  const launch=forward(initial.clone().multiply(portFrame(state,guest,frames))).negate()
  const approach=forward(end.get(parentId(host))!.clone().multiply(portFrame(state,host,frames)))
  const offset=(m:Matrix4,n:Vector3,d:number)=>m.clone().setPosition(position(m).addScaledVector(n,d))
  const cleared=(a:Matrix4,b:Matrix4)=>{
    const delta=a.clone().multiply(initial.clone().invert()),poses=new Map(origin)
    for(const key of mobile)poses.set(key,delta.clone().multiply(origin.get(key)!))
    checkPath(state,poses,mobile,position(a),position(b).sub(position(a)),spin(b).multiply(spin(a).invert()))
  }
  let distance=1.2,reason:unknown
  for(;distance>.15;distance-=.1){
    try{cleared(final,offset(final,approach,distance));break}catch(e){reason=e}
  }
  if(distance<=.15)throw reason
  const last=offset(final,approach,distance)
  const route=(waypoints:Matrix4[])=>{
    const travel:Travel={id,origin,mobile,waypoints,duration:waypoints.length>2?4:1.3}
    return {distance,travel}
  }
  for(const range of [0,3,10,24,45,80]){
    const points=[initial]
    if(range){
      const out=offset(initial,launch,range),away=offset(final,approach,range)
      points.push(out,final.clone().setPosition(position(out)),away)
    }
    points.push(last)
    try{
      if(!range){cleared(initial,last);return route(points)}
      const [,out,turned,away]=points
      cleared(initial,out)
      cleared(out,turned)
      cleared(away,last)
      try{cleared(turned,away);return route(points)}catch(e){reason=e}
      // Opposite ports on a station cannot be reached by a straight line
      // between the two stand-off points, regardless of the stand-off range.
      // Try a lateral bypass, checking all three extra legs independently.
      if(range<10)continue
      const side=launch.clone().cross(approach)
      if(side.lengthSq()<1e-8)side.set(0,0,1).projectOnPlane(launch)
      if(side.lengthSq()<1e-8)side.set(1,0,0).projectOnPlane(launch)
      side.normalize()
      for(const d of [range,-range]){
        const a=offset(turned,side,d),b=offset(away,side,d)
        try{
          cleared(turned,a);cleared(a,b);cleared(b,away)
          return route([initial,out,turned,a,b,away,last])
        }catch(e){reason=e}
      }
    }catch(e){reason=e}
  }
  throw reason
}
