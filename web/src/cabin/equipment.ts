import * as i18n from '../i18n/ui.ts'
import * as T from 'three'
import {baseSettings,devices,equipmentFor,interlock,type CabinState,type DeviceId,type DeviceBridge} from './devices.ts'
import {cabinAudio} from './audio.ts'

const at=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
const el=<E extends HTMLElement=HTMLElement>(id:string)=>document.getElementById('cabin-'+id) as E
const btn=(id:string)=>el<HTMLButtonElement>(id)
const axis=new T.Vector3(0,1,0)
type Model={root:T.Group;controls:Map<string,T.Object3D[]>;screen:T.CanvasTexture;face:T.Mesh;lamp:T.PointLight;
  deviceLight:T.MeshStandardMaterial;panelLights:T.MeshStandardMaterial[];indicatorLights:T.MeshStandardMaterial[];
  item:T.Group;target:T.Vector3;desc:string;rails:T.Vector3[];mode:'fixed'|'held'|'free';velocity:T.Vector3}
export function cabinEquipment(camera:T.Camera,ambient:T.HemisphereLight,key:T.DirectionalLight,spot:T.PointLight,
    note:HTMLOutputElement,opened:(id:string)=>boolean){
  const speaker=cabinAudio()
  let sound=false
  const hardware=new Map<string,Model>()
  let id='',name='',currentModel='',active:Model|undefined,bridge:DeviceBridge|undefined
  const mem=new Map<string,CabinState>()
  let scope='preview'
  function state():CabinState{
    return bridge?{...baseSettings,...bridge.read(id)}:{...baseSettings,...mem.get(scope+'/'+id)}
  }
  function write(k:string,value:number|boolean){
    if(bridge)bridge.write(id,k,value)
    else mem.set(scope+'/'+id,{...mem.get(scope+'/'+id),[k]:value})
  }
  function add(room:T.Object3D,model:string,key:string){
    const controls=new Map<string,T.Object3D[]>()
    const panelLights:T.MeshStandardMaterial[]=[],indicatorLights:T.MeshStandardMaterial[]=[]
    function register(k:string,o:T.Object3D){
      const items=controls.get(k)??[]
      items.push(o);controls.set(k,items)
      o.userData.rest=o.position.toArray()
    }
    room.traverse(o=>{
      if(o.userData.device)register(o.userData.device,o)
      if(o instanceof T.Mesh&&o.material instanceof T.MeshStandardMaterial){
        if(o.material.name==='lamp')panelLights.push(o.material)
        if(['cyan','amber','signal'].includes(o.material.name))indicatorLights.push(o.material)
      }
    })
    const root=new T.Group()
    room.add(root)
    const display=document.createElement('canvas')
    display.width=480;display.height=256
    const screen=new T.CanvasTexture(display)
    screen.colorSpace=T.SRGBColorSpace
    const face=new T.Mesh(new T.PlaneGeometry(.52,.278),new T.MeshBasicMaterial({map:screen}))
    face.position.set(1.286,.48,model==='Tianhe'?-3.62:model==='Mengtian'?-1.92:-8.22)
    face.rotation.y=-Math.PI/2
    if(model!=='Tianhe')face.position.set(1.08,.79,-1.64)
    root.add(face)
    const lamp=new T.PointLight(0xffdfba,0,3)
    lamp.position.set(-.92,.73,model==='Tianhe'?-3.5:-10.5)
    root.add(lamp)
    const indicator=new T.MeshStandardMaterial({color:0x27565f,emissive:0x47efff})
    const lights=new T.InstancedMesh(new T.SphereGeometry(.025,10,6),indicator,5)
    for(let i=0;i<5;i++)lights.setMatrixAt(i,new T.Matrix4().makeTranslation(face.position.x-.018,face.position.y-.19,face.position.z+.18-i*.09))
    root.add(lights)
    const item=new T.Group(),target=at(-.86,-.12,model==='Tianhe'?-10.95:-2)
    const bottle=new T.Mesh(new T.CylinderGeometry(.047,.045,.16,18),new T.MeshStandardMaterial({color:0xecebe0}))
    const cap=new T.Mesh(new T.CylinderGeometry(.038,.038,.035,16),new T.MeshStandardMaterial({color:0x2379ad}))
    cap.position.y=.095
    item.add(bottle,cap);item.position.copy(target);root.add(item)
    const rails:T.Vector3[]=[]
    for(let i=1;i<=(model==='Tianhe'?15:13);i++)for(const side of [-1,1]){
      rails.push(at(side*1.188,1.21,-i-.3),at(side*1.188,-1.22,-i-.3))
    }
    if(model==='Mengtian'||model==='Wentian'){
      const lid=new T.Group()
      lid.position.z=model==='Mengtian'?-13.89:-13.29
      const plate=new T.Mesh(new T.CylinderGeometry(.70,.7,.036,48).rotateX(Math.PI/2),new T.MeshStandardMaterial({color:0xc5d3db}))
      const wheel=new T.Mesh(new T.TorusGeometry(.22,.022,8,36),new T.MeshStandardMaterial({color:0x376783}))
      wheel.position.z=.077
      lid.add(plate,wheel);root.add(lid);register('airlock',lid)
    }
    hardware.set(key,{root,controls,screen,face,lamp,deviceLight:indicator,panelLights,indicatorLights,
      item,target,desc:'',rails,mode:'fixed',velocity:new T.Vector3()})
  }
  function updatePanel(){
    if(!active)return
    const s=state()
    const select=el<HTMLSelectElement>('device')
    const k=select.value as DeviceId
    i18n.text(btn('toggle'), s[k]?'关闭 / 收回':'开启 / 展开')
    btn('toggle').setAttribute('aria-pressed',String(!!s[k]))
    i18n.text(el('tip'), devices[k][1]+' · '+(s[k]?'已开':'已关'))
    for(const prop of ['brightness','resistance']){
      const field=el<HTMLInputElement>(prop)
      if(!field.matches(':active'))field.value=String(Number(s[prop])*100)
      i18n.text(el(prop+'-value'), field.value+'%')
      i18n.attr(field, 'aria-valuetext', field.value+'%')
    }
    el('training').hidden=currentModel!=='Tianhe'
    btn('sound').setAttribute('aria-pressed',String(sound))
    i18n.text(btn('sound'), sound?'关闭音效':'启用音效')
    btn('take').disabled=active.mode==='held'
    btn('drop').disabled=active.mode!=='held'
    i18n.text(el('object'), active.mode==='free'?'水瓶漂浮中':active.mode==='held'?'已拿起水瓶':'水瓶已固定')
    speaker.mix(sound&&!!s.power,!!s.fan,!!(s.experiment||s.exercise||s.heater||s.fluid))
  }
  function enter(key:string,model:string,label:string){
    id=key;currentModel=model;name=label
    active=hardware.get(id)!
    const select=el<HTMLSelectElement>('device')
    select.replaceChildren(...equipmentFor(model).map(k=>i18n.option(devices[k][0], k)))
    select.onchange=updatePanel
    updatePanel()
  }
  btn('toggle').onclick=()=>{
    const k=el<HTMLSelectElement>('device').value as DeviceId,s=state(),value=!s[k]
    const blocked=bridge?.blocked?.(id,k)??interlock(s,k,value,opened(id))
    if(blocked){i18n.text(el('tip'), blocked);return}
    if(k==='airlock'&&value&&currentModel==='Mengtian'&&!s.platform){
      i18n.text(el('tip'), '请先将载荷平台送到气闸端');return
    }
    write(k,value)
    speaker.click(k==='airlock');updatePanel()
  }
  for(const prop of ['brightness','resistance']){
    const input=el<HTMLInputElement>(prop)
    input.oninput=()=>{
      i18n.text(el(prop+'-value'), input.value+'%')
      i18n.attr(input, 'aria-valuetext', input.value+'%')
    }
    input.onchange=()=>write(prop,input.valueAsNumber/100)
  }
  btn('sound').onclick=()=>{
    sound=!sound
    if(sound)speaker.start()
    else speaker.stop()
    updatePanel()
  }
  btn('take').onclick=()=>{
    if(!active)return
    if(active.item.position.distanceTo(camera.position)>1.6){i18n.text(el('object'), '水瓶较远，先定位物品');return}
    active.mode='held';updatePanel()
  }
  btn('drop').onclick=()=>{
    if(!active)return
    active.mode='free'
    camera.getWorldDirection(active.velocity).multiplyScalar(.21);updatePanel()
  }
  btn('fix').onclick=()=>{
    if(!active)return
    active.mode='fixed';active.item.position.copy(active.target)
    active.item.rotation.set(0,0,0);active.velocity.setScalar(0);updatePanel()
  }
  function nearestRail(){
    if(!active)return
    return active.rails.reduce((a,b)=>camera.position.distanceTo(a)<camera.position.distanceTo(b)?a:b)
  }
  function render(dt:number){
    if(!active)return
    const s=state(),powered=!!s.power
    const level=powered&&s.lighting?Number(s.brightness):0
    ambient.intensity=.12+level*1.52;key.intensity=.08+level*1.14;spot.intensity=.48+level*3.2
    active.lamp.intensity=s.lamp&&powered?1.36:0
    active.panelLights.forEach(m=>m.emissiveIntensity=level)
    active.indicatorLights.forEach(m=>m.emissiveIntensity=powered ? .72 : 0)
    active.deviceLight.emissiveIntensity=powered&&s.screen ? .8 : 0
    const caption=powered&&s.screen?name+'\n'+(bridge?.info?.(id)??('通风 '+(s.fan?'运行':'停止')+'   照明 '+Math.round(level*100)+'%'))+
      '\n'+(s.heater?'加热器运行 ':s.exercise?'锻炼 '+Math.round(Number(s.resistance)*100)+'% ':s.experiment||s.fluid?'实验运行 ':'待机 ')+(s.water?'水箱监测开启':''):''
    const text=i18n.t(caption)
    if(text!==active.desc||!active.screen.version){
      active.desc=text
      const brush=active.screen.image.getContext('2d')!
      brush.fillStyle='#0c1e29';brush.fillRect(0,0,480,256)
      brush.font='26px system-ui'
      text.split('\n').forEach((line,i)=>{
        brush.fillStyle=i?'#85dce7':'#efcc87'
        brush.fillText(line,25,55+i*69,430)
      })
      active.screen.needsUpdate=true
    }
    for(const [tag,objects] of active.controls)for(const o of objects){
      const action=tag.startsWith('curtain')?'curtain':tag
      const setting=action==='pedal'?'exercise':action==='belt'?'restraint':action
      const amount=T.MathUtils.damp(o.userData.amount??0,s[setting]?1:0,6,dt)
      o.userData.amount=amount
      const initial=o.userData.rest as number[]
      if(action==='curtain')o.scale.z=1-amount*.93
      if(action==='belt')o.scale.y=.02+.98*amount
      if(action==='locker')o.position.x=initial[0]+amount*.21
      if(action==='platform')o.position.z=initial[2]-amount*.78
      if(action==='pedal'&&powered)o.rotation.x+=dt*amount*(6-4*Number(s.resistance))
      if(action==='sample'||action==='materials')o.position.y=initial[1]+amount*.16
      if(action==='glove')o.position.x=initial[0]-amount*.16
      if(action==='airlock')o.position.x=initial[0]+amount*1.53
    }
    const {item,velocity}=active
    if(active.mode==='held'){
      item.position.copy(at(.18,-.14,-.48).applyQuaternion(camera.quaternion)).add(camera.position)
      item.quaternion.copy(camera.quaternion)
    }else if(active.mode==='free'){
      item.position.addScaledVector(velocity,Math.min(.1,dt))
      item.rotateOnAxis(axis,dt*.5)
      for(const [k,min,max] of [['x',-.8,.8],['y',-.9,.9],['z',-12.7,-1]] as const){
        if(item.position[k]<min||item.position[k]>max){
          item.position[k]=T.MathUtils.clamp(item.position[k],min,max)
          velocity[k]*=-.75
        }
      }
    }
  }
  function leave(){
    if(active&&active.mode==='held')btn('fix').click()
    speaker.stop();sound=false;active=undefined
    for(const {screen} of hardware.values())screen.dispose()
    hardware.clear()
  }
  return {add,enter,render,leave,nearestRail,updatePanel,
    selectContext(key:string,adapter?:DeviceBridge){scope=key;bridge=adapter},
    door(key:string,open:boolean){
      const problem=bridge?.blocked?.(id,'hatch')
      if(problem||open&&state().airlock){i18n.text(note, problem??'先关闭外舱门');return false}
      speaker.click(true);bridge?.door?.(key,open);return true
    },
    locate(){
      if(!active)return
      const p=active.item.position
      camera.position.set(0,0,Math.max(-12,Math.min(-1.2,p.z+.48)))
      camera.lookAt(p)
    }}
}
