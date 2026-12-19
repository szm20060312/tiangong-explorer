import * as i18n from './i18n/ui.ts'
import * as T from 'three'
import type {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {instance,members,peer,portList,resolveLayout,parentId,templates,type LayoutV2} from './workspace'
import type {Frames,ModuleId} from './layout'
import {isExtra,isVehicle,catalog,type ModelId} from './catalog'
import {buildIcon} from './build-icons'
import {assetsFor} from './quality'
import {type DockCandidate,forward,position,portsInSpace,offsetBetween} from './construction'
import {Interference,obstacles} from './clearance'
import './workbench.css'

const el=<E extends HTMLElement=HTMLElement>(id:string)=>document.getElementById('build-'+id) as E
const menu=(id:string)=>el<HTMLSelectElement>(id)
const btn=(id:string)=>el<HTMLButtonElement>(id)
const states={
  open:['空闲','M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M8 12h8m-4-4v8'],
  own:['已选','M4 4h16v16H4zM8 12l3 3 5-6'],
  suggested:['推荐','M3 12h16m-5-5 5 5-5 5M3 5v14'],
  full:['占用','M6 10h12v10H6zM9 10V7a3 3 0 0 1 6 0v3'],
  blocked:['冲突','M12 3 2 20h20zM12 9v4m0 3v.1']
}
export function readPreference<T>(key:string,initial:T):T{
  try{return JSON.parse(localStorage.getItem('tiangong-v3/'+key)??'null')??initial}catch{return initial}
}
export function remember(key:string,value:unknown){
  try{localStorage.setItem('tiangong-v3/'+key,JSON.stringify(value));return true}catch{return false}
}
export function toggle(b:HTMLButtonElement,on?:boolean){
  const next=on??(b.getAttribute('aria-pressed')!=='true')
  b.setAttribute('aria-pressed',String(next))
  return next
}
const label=(s:LayoutV2,k:string)=>instance(s,parentId(k)).name+' · '+portList(instance(s,parentId(k))).find(p=>k===p.key)!.name
function icon(state:keyof typeof states){
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+states[state][1]+'"/></svg>'
}
function drawLine(parent:T.Group,start:T.Vector3,end:T.Vector3,color:number){
  const geo=new T.BufferGeometry().setFromPoints([start,end])
  const line=new T.Line(geo,new T.LineDashedMaterial({color,dashSize:.18,gapSize:.09,depthTest:false,transparent:true}))
  line.computeLineDistances()
  line.renderOrder=20;parent.add(line)
}
function clean(parent:T.Group){
  for(const node of parent.children){
    if(node instanceof T.Line||node instanceof T.Mesh){node.geometry.dispose();node.material.dispose()}
  }
  parent.clear()
}
export function overlays(scene:T.Scene,canvas:HTMLCanvasElement,frames:Frames,
  choose:(key:string)=>void,invalidate:()=>void){
  const plane=el('markers'),sheet=el('port-index'),measure=el('readout')
  const guide=new T.Group(),warning=new T.Group(),ruler=new T.Group()
  scene.add(guide,warning,ruler)
  const dots=new Map<string,{button:HTMLButtonElement;point:T.Vector3}>()
  const touch=matchMedia('(pointer:coarse)')
  const caption=document.createElement('span')
  caption.id='build-port-label'
  caption.hidden=true
  let hovered:HTMLButtonElement|undefined
  const alignCaption=(x:number,y:number)=>{
    caption.style.left=T.MathUtils.clamp(x,92,canvas.clientWidth-92)+'px'
    caption.style.top=(y<70?y+25:y-25)+'px'
    caption.style.transform=y<70?'translateX(-50%)':'translate(-50%,-100%)'
  }
  const badge=(key:string,state:keyof typeof states,title:string)=>{
    const b=document.createElement('button')
    b.type='button';b.className='port-symbol '+state
    b.innerHTML=icon(state)
    i18n.attr(b, 'title', title+' · '+states[state][0])
    i18n.attr(b, 'aria-label', i18n.sourceAttr(b, 'title'))
    b.onclick=()=>choose(key)
    return b
  }
  function line(pair?:DockCandidate){
    clean(guide)
    i18n.text(el('offset'), pair?pair.distance.toFixed(3)+' m · 偏差 '+pair.angle.toFixed(1)+'°':'')
    if(pair)drawLine(guide,pair.start,pair.end,0x67eaff)
    invalidate()
  }
  function refresh(state:LayoutV2,own:string,target:string,preferred?:string,blocked:string[]=[]){
    dots.clear();plane.replaceChildren();sheet.replaceChildren()
    hovered=undefined;caption.hidden=true
    plane.append(caption)
    const keys=portsInSpace(state,frames)
    const linked=own?members(state,parentId(own)):new Set<string>()
    const options=[...keys.keys()].filter(k=>own&&!linked.has(parentId(k))&&!peer(state,k)&&!peer(state,own))
      .map(k=>offsetBetween(own,k,keys)).sort((a,b)=>a.distance-b.distance)
    const best=preferred??options.find(p=>p.distance<=2&&p.angle<=30)?.host
    for(const [k,frame] of keys){
      const other=peer(state,k)
      const kind=blocked.includes(k)?'blocked':k===own?'own':other?'full':k===best?'suggested':'open'
      const text=label(state,k)
      const dir=forward(frame).toArray().map(n=>(Math.abs(n)<.0001?0:n).toFixed(2)).join(' / ')
      const note=(other?'已连接 '+label(state,other):'空闲')+' · 法向 '+dir
      const b=badge(k,kind,text+' · '+note),row=badge(k,kind,text+' · '+note)
      row.dataset.port=b.dataset.port=k
      const show=()=>{
        hovered=b;i18n.text(caption, text+' · '+(other?'占用':states[kind][0]));caption.hidden=false
        const point=b.getBoundingClientRect(),ref=plane.getBoundingClientRect()
        alignCaption(point.x+point.width/2-ref.x,point.y+point.height/2-ref.y)
      }
      const hide=()=>{if(hovered===b){hovered=undefined;caption.hidden=true}}
      b.onpointerenter=show;b.onpointerleave=hide;b.onfocus=show;b.onblur=hide
      const info=document.createElement('span'),description=document.createElement('small')
      i18n.text(info, text);i18n.text(description, note)
      info.append(description);row.append(info)
      sheet.append(row)
      plane.append(b);dots.set(k,{button:b,point:position(frame)})
    }
    plane.hidden=btn('marks').getAttribute('aria-pressed')!=='true'
    line(own&&target&&keys.has(own)&&keys.has(target)&&!peer(state,own)&&!linked.has(parentId(target))?
      offsetBetween(own,target,keys):undefined)
  }
  function project(camera:T.Camera){
    if(plane.hidden||!dots.size)return
    camera.updateWorldMatrix(true,false)
    const w=canvas.clientWidth,h=canvas.clientHeight
    const diameter=touch.matches?44:34,radius=diameter/2,padding=radius+4
    const viewport=canvas.getBoundingClientRect()
    const reserved=[el('notice'),document.getElementById('camera-tools')!]
      .filter(node=>!node.hidden)
      .map(node=>node.getBoundingClientRect())
    plane.style.setProperty('--port-diameter',diameter+'px')
    plane.style.top=canvas.offsetTop+'px';plane.style.left=canvas.offsetLeft+'px';plane.style.width=w+'px';plane.style.height=h+'px'
    const placed:{x:number;y:number}[]=[]
    for(const {button,point} of dots.values()){
      const ndc=point.clone().project(camera)
      button.hidden=Math.abs(ndc.x)>1||Math.abs(ndc.y)>1||Math.abs(ndc.z)>1
      if(button.hidden){if(hovered===button)caption.hidden=true;continue}
      const cx=(ndc.x+1)*w/2,cy=(1-ndc.y)*h/2
      let x=cx,y=cy
      for(let step=0;step<65;step++){
        const r=step?Math.ceil(step/8)*(diameter+5):0
        x=T.MathUtils.clamp(cx+r*Math.cos(step*Math.PI/4),padding,w-padding)
        y=T.MathUtils.clamp(cy+r*Math.sin(step*Math.PI/4),padding,h-padding)
        if(reserved.some(b=>viewport.left+x>b.left-padding&&viewport.left+x<b.right+padding&&
          viewport.top+y>b.top-padding&&viewport.top+y<b.bottom+padding))continue
        if(!placed.some(p=>Math.hypot(p.x-x,p.y-y)<diameter+3))break
      }
      placed.push({x,y})
      if(hovered===button)alignCaption(x,y)
      button.style.transform='translate('+(x-radius)+'px,'+(y-radius)+'px)'
      button.style.setProperty('--leader',Math.hypot(cx-x,cy-y)+'px')
      button.style.setProperty('--direction',Math.atan2(cy-y,cx-x)+'rad')
    }
  }
  function conflict(error?:unknown){
    clean(warning)
    invalidate()
    if(!(error instanceof Interference))return
    for(const {box} of error.regions){
      const mesh=new T.Mesh(new T.BoxGeometry(...box.halfSize.clone().multiplyScalar(2).toArray()),
        new T.MeshBasicMaterial({color:0xff384e,transparent:true,opacity:.48,depthTest:false,depthWrite:false}))
      mesh.position.copy(box.center);mesh.quaternion.setFromRotationMatrix(new T.Matrix4().setFromMatrix3(box.rotation))
      mesh.renderOrder=21;warning.add(mesh)
    }
  }
  let anchor:T.Vector3|undefined
  function distance(p:T.Vector3){
    if(!anchor){clean(ruler);anchor=p.clone();i18n.text(measure, '再点一个表面点');return false}
    drawLine(ruler,anchor,p,0xfcc76a)
    i18n.text(measure, anchor.distanceTo(p).toFixed(3)+' m')
    anchor=undefined;invalidate();return true
  }
  function size(state:LayoutV2,ids:Set<string>){
    const poses=resolveLayout(state,frames),bounds=new T.Box3()
    for(const item of state.instances)if(!ids.size||ids.has(item.id)){
      for(const {box} of obstacles(item,poses.get(item.id)!)){
        for(let i=0;i<8;i++){
          const p=box.halfSize.clone().multiply(new T.Vector3(i&1?1:-1,i&2?1:-1,i&4?1:-1))
          bounds.expandByPoint(p.applyMatrix3(box.rotation).add(box.center))
        }
      }
    }
    i18n.text(measure, 'XYZ · '+bounds.getSize(new T.Vector3()).toArray().map(n=>n.toFixed(2)).join(' × ')+' m')
    return bounds
  }
  return {project,refresh,line,conflict,distance,size,
    visible(active:boolean){guide.visible=warning.visible=ruler.visible=active;plane.hidden=!active||btn('marks').getAttribute('aria-pressed')!=='true'},
    clearMeasure(){clean(ruler);anchor=undefined;i18n.text(measure, '');invalidate()},
    clear(){clean(guide);clean(warning);clean(ruler);anchor=undefined;i18n.text(measure, '');dots.clear();plane.replaceChildren();sheet.replaceChildren();invalidate()}}
}

type Bookmark={name:string;eye:number[];aim:number[];up:number[];ortho:boolean}
export function projections(camera:T.PerspectiveCamera,controls:OrbitControls,cut:()=>void,invalidate:()=>void){
  const flat=new T.OrthographicCamera()
  let ortho=false
  let bookmarks:Bookmark[]=[]
  let id=''
  const set=(value:boolean)=>{ortho=toggle(btn('ortho'),value);invalidate()}
  function sceneCamera(){
    if(!ortho)return camera
    const y=camera.position.distanceTo(controls.target)*Math.tan(camera.fov*Math.PI/360)
    flat.top=y;flat.bottom=-y;flat.right=y*camera.aspect;flat.left=-flat.right
    flat.near=camera.near;flat.far=camera.far
    flat.position.copy(camera.position);flat.quaternion.copy(camera.quaternion)
    flat.updateProjectionMatrix();flat.updateMatrixWorld()
    return flat
  }
  function direction(mode:string){
    const d=Math.max(2,camera.position.distanceTo(controls.target))
    const axis=mode==='front'?new T.Vector3(0,0,-1):mode==='side'?new T.Vector3(1,0,0):new T.Vector3(0,1,1e-5)
    camera.position.copy(controls.target).addScaledVector(axis,d)
    camera.lookAt(controls.target);cut();invalidate()
  }
  const list=menu('views')
  function populate(){
    list.replaceChildren(i18n.option('已存视角', ''),...bookmarks.map((b,i)=>i18n.option(b.name, String(i))))
  }
  function reset(key:string){
    if(key!==id){
      id=key;bookmarks=readPreference<Bookmark[]>('view/'+key,[])
      populate()
    }
  }
  function save(){
    const name=el<HTMLInputElement>('view-name').value.trim()||'视角 '+(bookmarks.length+1)
    bookmarks.push({name,eye:camera.position.toArray(),aim:controls.target.toArray(),up:camera.up.toArray(),ortho})
    populate();list.value=String(bookmarks.length-1)
    return remember('view/'+id,bookmarks)
  }
  function restore(){
    if(!list.value)return
    const b=bookmarks[Number(list.value)]
    controls.target.fromArray(b.aim)
    camera.position.fromArray(b.eye);camera.up.fromArray(b.up)
    camera.lookAt(controls.target);set(b.ortho);cut();invalidate()
  }
  return {sceneCamera,reset,save,restore,direction,flip:()=>set(!ortho),exit:()=>set(false),
    remove(){if(list.value){bookmarks.splice(Number(list.value),1);populate();remember('view/'+id,bookmarks)}}}
}

export function structure(state:LayoutV2,selection:Set<string>,pick:(id:string,multi:boolean)=>void){
  const tree=el('tree')
  tree.replaceChildren()
  const seen=new Set<string>()
  function branch(id:string,info=''){
    seen.add(id)
    const item=instance(state,id)
    const li=document.createElement('li'),row=document.createElement('button')
    row.type='button';row.className='station-tree-node'
    i18n.text(row, item.name)
    row.setAttribute('aria-pressed',String(selection.has(id)))
    row.onclick=e=>pick(id,e.shiftKey||e.ctrlKey||e.metaKey)
    li.append(row)
    if(info){
      const small=document.createElement('small')
      i18n.text(small, info);li.append(small)
    }
    const children=document.createElement('ul')
    for(const edge of state.links){
      const a=parentId(edge.host),b=parentId(edge.guest)
      const other=id===a?b:id===b?a:null
      if(!other||seen.has(other))continue
      const names=(port:string)=>portList(instance(state,parentId(port))).find(p=>p.key===port)!.name
      children.append(branch(other,names(id===a?edge.host:edge.guest)+' → '+names(id===a?edge.guest:edge.host)))
    }
    if(children.childElementCount)li.append(children)
    return li
  }
  for(const root of Object.keys(state.roots))tree.append(branch(root))
  i18n.text(el('summary'), state.instances.length?state.instances.length+' 个舱船 · '+state.links.length+' 处连接 · 已选 '+selection.size:'空白构型。请从模型库添加舱船。')
}

export function library(renderer:T.WebGLRenderer,models:Record<ModuleId,T.Object3D>,
  prepare:(id:ModelId)=>Promise<void>,choose:(id:ModelId)=>void){
  const list=el('catalog'),query=el<HTMLInputElement>('search'),filter=menu('category')
  const likes=new Set(readPreference<ModelId[]>('favorites',[]))
  let recent=readPreference<ModelId[]>('recent',[])
  const images=new Map<ModelId,HTMLCanvasElement>()
  const pending=new Set<ModelId>()
  const root=new T.Scene(),eye=new T.PerspectiveCamera(36,1,.1,300)
  const ambient=new T.HemisphereLight(0xfffbf2,0x9eb6dc,2.8),key=new T.DirectionalLight(0xffffff,2.5)
  const rim=new T.DirectionalLight(0xa7d8ff,2.1)
  key.position.set(5,3,-6);rim.position.set(-4,0,5)
  root.add(ambient,key,rim)
  function thumb(id:ModelId){
    const canvas=images.get(id)??document.createElement('canvas')
    if(images.has(id))return canvas
    images.set(id,canvas)
    const n=180
    canvas.width=canvas.height=n
    canvas.setAttribute('aria-hidden','true')
    canvas.dataset.state='loading'
    const ctx=canvas.getContext('2d')!
    async function render(){
      if(pending.has(id))return
      pending.add(id)
      try{
        await prepare(id)
        const model=assetsFor(models,id).clone()
        model.visible=true;model.position.setScalar(0);model.quaternion.identity()
        model.updateMatrixWorld(true)
        const box=new T.Box3().setFromObject(model,true),center=box.getCenter(new T.Vector3())
        const size=box.getSize(new T.Vector3())
        const axis=new T.Vector3(.38,.50,-1).normalize()
        eye.position.copy(center).addScaledVector(axis,size.length()*2)
        eye.lookAt(center)
        eye.rotateZ(-.55)
        const right=new T.Vector3(1,0,0).applyQuaternion(eye.quaternion)
        const up=new T.Vector3(0,1,0).applyQuaternion(eye.quaternion)
        const tan=Math.tan(eye.fov*Math.PI/360)*.94
        let distance=0
        model.traverse(object=>{
          if(!(object instanceof T.Mesh))return
          const points=object.geometry.getAttribute('position')
          if(!points)return
          const v=new T.Vector3()
          const stride=Math.max(1,Math.floor(points.count/1800))
          for(let i=0;i<points.count;i+=stride){
            v.fromBufferAttribute(points,i).applyMatrix4(object.matrixWorld).sub(center)
            distance=Math.max(distance,v.dot(axis)+Math.max(Math.abs(v.dot(right)),Math.abs(v.dot(up)))/tan)
          }
        })
        eye.position.copy(center).addScaledVector(axis,distance||size.length()*1.5)
        root.add(model)
        const target=new T.WebGLRenderTarget(n,n,{samples:2})
        target.texture.colorSpace=T.SRGBColorSpace
        const old=renderer.getRenderTarget(),color=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha()
        try{
          renderer.setRenderTarget(target);renderer.setClearColor(0x000000,0);renderer.render(root,eye)
          const data=new Uint8Array(n*n*4),im=ctx.createImageData(n,n)
          renderer.readRenderTargetPixels(target,0,0,n,n,data)
          for(let y=0;y<n;y++)im.data.set(data.subarray(y*n*4,(y+1)*n*4),(n-1-y)*n*4)
          ctx.putImageData(im,0,0)
          canvas.dataset.state='ready'
        }finally{
          model.removeFromParent()
          model.traverse(node=>{if(node instanceof T.InstancedMesh)node.dispose()})
          renderer.setRenderTarget(old);renderer.setClearColor(color,alpha);target.dispose()
        }
      }catch{
        canvas.dataset.state='retry'
        ctx.fillStyle='#bed6ec';ctx.font='23px sans-serif';ctx.fillText(i18n.t('点此重试'),42,90)
        canvas.onclick=e=>{e.stopPropagation();canvas.onclick=null;void render()}
      }finally{pending.delete(id)}
    }
    void render()
    return canvas
  }
  function draw(){
    list.replaceChildren()
    const ids=Array.from(menu('kind').options,o=>o.value as ModelId)
    const term=query.value.trim().replace(/仓/g,'舱').toLowerCase()
    for(const id of filter.value==='recent'?recent.filter(id=>ids.includes(id)):ids){
      const name=templates[id].name
      if(![name,i18n.t(name),id].some(label=>label.toLowerCase().includes(term)))continue
      const type=isVehicle(id)?'craft':'cabin'
      if(filter.value==='favorites'?!likes.has(id):filter.value&&filter.value!=='recent'&&filter.value!==type)continue
      const card=document.createElement('div'),add=document.createElement('button'),fav=document.createElement('button')
      add.type=fav.type='button'
      add.dataset.model=id
      add.setAttribute('aria-describedby','build-shelf-help')
      i18n.attr(add, 'title', isExtra(id)?catalog[id].description:'选择'+name+'并预览')
      const title=document.createElement('span')
      i18n.text(title, name)
      const grip=document.createElement('i')
      grip.className='build-grip'
      grip.innerHTML=buildIcon('move')
      add.append(thumb(id),title,grip)
      add.onclick=()=>choose(id)
      i18n.attr(fav, 'aria-label', '收藏 '+name)
      i18n.attr(fav, 'title', (likes.has(id)?'取消收藏 ':'收藏 ')+name)
      fav.setAttribute('aria-pressed',String(likes.has(id)))
      fav.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 6.5 7 1.2-5 5 1.2 7.2L12 18.4l-6.2 3.5L7 14.7l-5-5 7-1.2Z"/></svg>'
      fav.onclick=e=>{
        const index=Array.from(list.children).indexOf(card)
        if(likes.has(id))likes.delete(id);else likes.add(id)
        remember('favorites',[...likes]);draw()
        if(e.detail===0){
          const next=list.children[Math.min(index,list.children.length-1)]?.querySelectorAll('button')[1]
          ;(next??filter).focus()
        }
      }
      card.append(add,fav);list.append(card)
    }
    if(!list.childElementCount){
      const empty=document.createElement('p')
      i18n.text(empty, query.value.trim()?'没有找到匹配的型号。请尝试更短的关键词。':
        filter.value==='favorites'?'点模型右上角的星标，即可收藏常用舱船。':'添加过的舱船会显示在这里。')
      list.append(empty)
    }
  }
  query.oninput=filter.onchange=draw
  i18n.onLanguageChange(()=>{if(query.value)draw()})
  return {draw,used(id:ModelId){recent=[id,...recent.filter(k=>k!==id)].slice(0,12);remember('recent',recent);draw()}}
}
