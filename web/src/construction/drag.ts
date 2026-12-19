import {Matrix4, Vector3} from 'three'
import {isVehicle, type ModelId} from '../catalog.ts'
import {Interference,obstacles} from '../clearance.ts'
import {forward, moved, planApproach, portsInSpace, position, rollChoices, safeMove, selectedGroup} from '../construction.ts'
import {pose, type Frames} from '../layout.ts'
import {
  addPart, instance, members, parentId, peer, portList, resolveLayout, split, verified,
  type LayoutV2, type ModuleInstance,
} from '../workspace.ts'
import {planAttachment, preferredRoll} from './attach.ts'

export type PortPoint = {key:string; point:Vector3; direction:Vector3; name:string; label:string}
export type Snap = {host:string; guest?:string}
export type Placement = {
  layout:LayoutV2
  dock?:{host:string; guest:string; roll:number}
  attachment?:ReturnType<typeof planAttachment>
  error?:Error
}

// A separated model should be within reach of the station and clear its
// outermost wing. Use the actual oriented boxes, including custom ports.
function extents(part:ModuleInstance, world:Matrix4) {
  let min=Infinity, max=-Infinity
  for(const {box} of obstacles(part,world)) {
    const m=box.rotation.elements, s=box.halfSize
    const radius=Math.abs(m[0])*s.x+Math.abs(m[3])*s.y+Math.abs(m[6])*s.z
    min=Math.min(min,box.center.x-radius)
    max=Math.max(max,box.center.x+radius)
  }
  return {min,max}
}
export function stagePart(state:LayoutV2, frames:Frames, model:ModelId, copy?:ModuleInstance) {
  const next=addPart(state,model,pose(new Matrix4()),copy)
  if(!state.instances.length)return next
  const world=resolveLayout(state,frames), added=next.instances.at(-1)!
  const edge=Math.max(...state.instances.map(p=>extents(p,world.get(p.id)!).max))
  const x=edge+6-extents(added,new Matrix4()).min
  next.roots[added.id].translation[0]=x
  return next
}

/** One pointer gesture owns one temporary layout. Only its successful drop
 * can enter history. A docked visitor can leave its berth without first
 * detaching the station or writing an intermediate disconnected save. */
export function dragPlan(saved:LayoutV2, frames:Frames, id:string, selection:Set<string>, addition?:LayoutV2) {
  let base=addition??saved
  const part=instance(base,id)
  const connected=portList(part).filter(p=>peer(base,p.key))
  const release=!addition&&selection.size===1&&isVehicle(part.model)&&connected.length===1
    ? connected[0].key : undefined
  const oldHost=release&&peer(base,release)
  if(release)base=split(base,release,frames)
  const mobile=selectedGroup(base,selection)
  const world=resolveLayout(base,frames), start=world.get(id)!
  const hosts:PortPoint[]=[], guests:PortPoint[]=[]
  if(mobile.size<base.instances.length&&members(base,id).size===mobile.size) {
    const ports=portsInSpace(base,frames,world)
    for(const item of base.instances)for(const p of portList(item)) {
      if(peer(base,p.key))continue
      const m=ports.get(p.key)!
      const entry={key:p.key, point:position(m), direction:forward(m), name:p.name, label:item.name+' · '+p.name}
      if(mobile.has(item.id))guests.push(entry)
      else hosts.push(entry)
    }
    guests.sort((a,b)=>Number(parentId(b.key)===id)-Number(parentId(a.key)===id))
    if(!guests.length)hosts.length=0
  }
  let lastClear=base
  const solutions=new Map<string,Placement|Error>()
  function solve(host:string, guest:string):Placement {
    if(host===oldHost&&guest===release) {
      const link=saved.links.find(l=>l.guest===release||l.host===release)!
      return {layout:saved,dock:{host,guest,roll:link.twistDeg}}
    }
    if(addition) {
      const attachment=planAttachment(saved,frames,part.model,host,guest,part)
      return {layout:attachment.layout,attachment,dock:{host,guest,roll:attachment.roll}}
    }
    // Validate the actual approach, independently of the pointer's depth.
    // The raw cursor position can lie inside the hull when aiming at a port.
    const {valid,failures}=rollChoices(base,frames,host,guest,preferredRoll(base,host,guest))
    let error:unknown=failures[0]
    for(const {layout,roll} of valid) {
      try {
        planApproach(base,layout,frames,host,guest)
        return {layout,dock:{host,guest,roll}}
      } catch(e) {error=e}
    }
    throw error??Error('未找到有净空的接合姿态')
  }
  function translated(shift:Vector3) {
    const target=start.clone().setPosition(position(start).add(shift))
    return moved(base,frames,mobile,id,target)
  }
  function checkDrag(next:LayoutV2,shift:Vector3) {
    // Sweep each leg, so a hand-drawn detour around a wing is possible
    // while even a single large pointer jump cannot tunnel through it.
    try {safeMove(lastClear,next,frames,mobile,id)}
    catch(error) {
      if(!(error instanceof Interference)||error.fraction===undefined||!oldHost||lastClear!==base)throw error
      // An oblique pull can clip the socket during the first centimetres.
      // Back straight out before translating sideways, then move to depth.
      const axis=hosts.find(p=>p.key===oldHost)!.direction
      const out=translated(axis.clone().multiplyScalar(1.5))
      const across=translated(shift.clone().addScaledVector(axis,1.5-shift.dot(axis)))
      safeMove(base,out,frames,mobile,id)
      safeMove(out,across,frames,mobile,id)
      safeMove(across,next,frames,mobile,id)
    }
    lastClear=next
  }
  function place(shift:Vector3, snap?:Snap):Placement {
    try {
      if(snap) {
        const key=snap.host+'|'+(snap.guest??'')
        const known=solutions.get(key)
        if(known instanceof Error)throw known
        if(known)return known
        const order=snap.guest?guests.filter(p=>p.key===snap.guest):guests
        let problem:unknown
        for(const p of order) {
          try {
            const choice=solve(snap.host,p.key)
            solutions.set(key,choice)
            return choice
          } catch(e) {problem??=e}
        }
        if(problem instanceof Error)solutions.set(key,problem)
        throw problem??Error('未找到有净空的接合姿态')
      }
      const next=translated(shift)
      if(addition)verified(next,frames)
      else checkDrag(next,shift)
      return {layout:next}
    } catch(error) {
      if(!(error instanceof Error))throw error
      return {layout:translated(shift),error}
    }
  }
  return {id,part,base,start,mobile,hosts,guests,place,release,added:!!addition}
}
export type DragPlan=ReturnType<typeof dragPlan>
