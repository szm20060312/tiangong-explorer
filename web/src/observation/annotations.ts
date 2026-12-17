import * as i18n from '../i18n/ui.ts'
import {Vector3,type Object3D,type PerspectiveCamera} from 'three'
import {cabinIds,names,type ModuleId} from '../layout.ts'
import {parameter} from '../physics/properties.ts'

const el=(key:string)=>document.getElementById(key)!
type Callout={node:HTMLButtonElement;line:SVGPolylineElement;marker:SVGCircleElement}
const corePoints={Tianhe:[0,5.2,-.5],Wentian:[-7.5,0,0],Mengtian:[7.5,0,0]}
export function annotations(camera:PerspectiveCamera,canvas:HTMLCanvasElement,groups:Record<ModuleId,Object3D>,invalidate:()=>void){
  const root=el('module-names'),button=el('label-toggle')
  const style=el('annotation-style') as HTMLSelectElement
  const menu=el('module-select') as HTMLSelectElement
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('aria-hidden','true')
  const marks=new Map<string,Callout>()
  root.append(svg)
  for(const id of cabinIds){
    const line=document.createElementNS(ns,'polyline'),marker=document.createElementNS(ns,'circle')
    const node=document.createElement('button')
    node.className='module-callout'
    i18n.text(node, names[id])
    const note=document.createElement('small')
    i18n.text(note, '舱长 '+parameter(id,'length').value+' m')
    node.append(note)
    i18n.attr(node, 'aria-label', '选择'+names[id])
    node.onclick=()=>{menu.value=id;menu.dispatchEvent(new Event('change',{bubbles:true}));invalidate()}
    marker.setAttribute('r','4.1')
    svg.append(line,marker);root.append(node)
    marks.set(id,{node,line,marker})
  }
  let previous='dimensions'
  try{
    const saved=localStorage.getItem('tiangong-annotations')
    if(saved&&['dimensions','on','off'].includes(saved))style.value=saved
  }catch{/* Preferences can be ephemeral. */}
  function sync(){
    const enabled=style.value!=='off'
    if(enabled)previous=style.value
    root.dataset.style=style.value
    button.setAttribute('aria-pressed',String(enabled))
    i18n.attr(button, 'title', enabled?'隐藏舱段标注':'显示舱段标注')
    for(const {node} of marks.values()){
      if(style.value==='dimensions')i18n.attr(node, 'aria-description', i18n.source(node.querySelector('small')!)!)
      else node.removeAttribute('aria-description')
    }
    invalidate()
  }
  sync()
  function change(){
    sync()
    try{localStorage.setItem('tiangong-annotations',style.value)}catch{/* The active setting still applies. */}
  }
  style.onchange=change
  button.onclick=()=>{
    style.value=style.value==='off'?previous:'off'
    change()
  }
  const point=new Vector3()
  function update(visible:boolean){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!visible||style.value==='off'||w<=670||h<335){root.hidden=true;return}
    root.hidden=false
    camera.updateMatrixWorld()
    const occupied:{x:number;y:number}[]=[]
    for(const id of cabinIds){
      const {node,line,marker}=marks.get(id)!
      const hide=(flag:boolean)=>{
        node.hidden=flag
        line.style.display=marker.style.display=flag?'none':''
      }
      const obj=groups[id]
      if(!obj.visible){hide(true);continue}
      obj.localToWorld(point.fromArray(corePoints[id]))
      if(point.distanceTo(camera.position)<32){hide(true);continue}
      point.project(camera)
      const x=(point.x+1)*w*.5,y=(1-point.y)*h*.5
      if(Math.abs(point.x)>.83||Math.abs(point.y)>.8||point.z<0||point.z>1){hide(true);continue}
      const side=id==='Tianhe'?1:point.x<0?-1:1
      const labelWidth=100
      const offset=Math.min(w*.31,h*.535)
      let edge=side>0?Math.min(w-190,Math.max(w/2+offset*.82,x+68)):
        Math.max(126,Math.min(w/2-offset*.82,x-68))
      if(id==='Tianhe')edge=Math.min(w-190,x+Math.min(h*.41,.3*w))
      if((edge-x)*side<40){hide(true);continue}
      const lift=Math.min(57,h*.078),cy=y+(id==='Tianhe'?lift*.52:-lift)
      if(cy<54||cy>h-75||cy<195&&edge<330||occupied.some(p=>Math.abs(p.x-edge)<128&&Math.abs(p.y-cy)<54)){hide(true);continue}
      occupied.push({x:edge,y:cy})
      hide(false)
      const selected=menu.value===id
      node.dataset.side=side>0?'right':'left'
      node.setAttribute('aria-pressed',String(selected))
      node.style.transform='translate3d('+Math.round(side>0?edge:edge-labelWidth)+'px,'+Math.round(cy-(style.value==='dimensions'?24:20))+'px,0)'
      marker.setAttribute('cx',String(x));marker.setAttribute('cy',String(y))
      const corner=x+side*Math.min(Math.abs(edge-x)*.58,lift)
      line.setAttribute('points',x+','+y+' '+corner+','+cy+' '+edge+','+cy)
    }
  }
  return update
}
