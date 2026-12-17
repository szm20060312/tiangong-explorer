import * as i18n from '../i18n/ui.ts'
import {Quaternion,Vector3} from 'three'
import type {Telemetry} from '../physics/contracts.ts'
import {el,fmt,span} from './controls.ts'

const canvas=(id:string)=>el(id) as HTMLCanvasElement
const colors=['#64e3c7','#ffc276','#91bfff']
const lines=['#70ccff','#ffc276']
type Picker=(row:Telemetry)=>number
type Graph={rows:Telemetry[];pick:Picker[];selected?:number;left:number;right:number;labels:HTMLElement[]}
const graphs=new Map<HTMLCanvasElement,Graph>()
const clamp=(v:number,low:number,high:number)=>Math.min(high,Math.max(low,v))
export function resetPlots(){
  for(const g of graphs.values()){g.rows=[];g.selected=undefined}
}

// Find the actual nearest sample even when time acceleration changed between
// samples. The original telemetry is always used for the cursor readout.
function nearest(rows:Telemetry[],time:number){
  let lo=0,hi=rows.length-1
  while(hi-lo>1){
    const mid=Math.floor((lo+hi)/2)
    if(rows[mid].time<time)lo=mid
    else hi=mid
  }
  return Math.abs(rows[lo].time-time)<=Math.abs(rows[hi].time-time)?lo:hi
}
function connect(node:HTMLCanvasElement){
  const labels=Array.from(node.parentElement!.querySelectorAll<HTMLElement>('figcaption span'))
  const graph:Graph={rows:[],pick:[],left:0,right:1,labels:labels.map(label=>{
    const number=document.createElement('strong')
    label.append(number)
    return number
  })}
  graphs.set(node,graph)
  node.tabIndex=0
  node.setAttribute('role','slider')
  node.setAttribute('aria-valuemin','0')
  i18n.attr(node, 'aria-description', '滑动或使用方向键查看采样，按 End 返回最新值。')
  i18n.attr(node, 'title', '滑动或用方向键查看历史采样')
  const select=(index?:number)=>{
    if(!graph.rows.length)return
    graph.selected=index===undefined?undefined:clamp(index,0,graph.rows.length-1)
    draw(node,graph)
  }
  const read=(e:PointerEvent)=>{
    const rows=graph.rows
    if(!rows.length)return
    const x=e.clientX-node.getBoundingClientRect().left
    const progress=clamp((x-graph.left)/(graph.right-graph.left),0,1)
    const time=rows[0].time+progress*(rows.at(-1)!.time-rows[0].time)
    select(nearest(rows,time))
  }
  node.onpointerdown=read
  node.onpointermove=e=>{if(e.pointerType==='mouse'||e.buttons)read(e)}
  node.onpointerleave=e=>{if(e.pointerType==='mouse')select()}
  node.onpointercancel=node.onblur=()=>select()
  node.onkeydown=e=>{
    const current=graph.selected??graph.rows.length-1
    if(e.key==='Home')select(0)
    else if(e.key==='End'||e.key==='Escape')select()
    else if(e.key==='ArrowLeft'||e.key==='ArrowDown')select(current-1)
    else if(e.key==='ArrowRight'||e.key==='ArrowUp')select(current+1)
    else return
    e.preventDefault()
  }
  return graph
}
function draw(node:HTMLCanvasElement,graph:Graph){
  const {rows,pick}=graph
  const width=node.clientWidth,height=node.clientHeight,scale=Math.min(devicePixelRatio,2)
  if(!rows.length||width<90||!height)return
  const pen=node.getContext('2d')!
  if(node.width!==Math.round(width*scale)||node.height!==Math.round(height*scale)){
    node.width=Math.round(width*scale);node.height=Math.round(height*scale)
  }
  pen.setTransform(scale,0,0,scale,0,0)
  pen.clearRect(0,0,width,height)
  const top=16,bottom=height-26
  const start=rows[0].time,end=rows.at(-1)!.time
  const index=clamp(graph.selected??rows.length-1,0,rows.length-1)
  const sample=rows[index]
  const labels=pick.map((fn,i)=>{
    const label=graph.labels[i],value=fmt(fn(sample),2)
    if(i18n.source(label)!==value)i18n.text(label, value)
    return i18n.source(label.parentElement!)
  })
  node.setAttribute('aria-valuemax',String(rows.length-1))
  node.setAttribute('aria-valuenow',String(index))
  i18n.attr(node, 'aria-valuetext', span(sample.time)+' · '+labels.join('，'))
  pen.font='12px system-ui'
  if(end===start){
    pen.textAlign='center'
    pen.fillStyle='#adc1d1'
    pen.fillText(i18n.t('运行或单步后显示变化曲线'),width/2,height/2+4,width-12)
    return
  }
  let high=-Infinity,low=Infinity
  for(const row of rows)for(const fn of pick){
    const n=fn(row)
    if(Number.isFinite(n)){high=Math.max(high,n);low=Math.min(low,n)}
  }
  if(!Number.isFinite(high))return
  const padding=Math.max(.01,(high-low)*.09)
  high+=padding;low=Math.max(0,low-padding)
  const digits=high-low>200?0:high-low>10?1:2
  const left=graph.left=Math.max(40,Math.ceil(pen.measureText(fmt(high,digits)).width)+15)
  const right=graph.right=width-11
  const x=(time:number)=>left+(time-start)*(right-left)/(end-start)
  const y=(n:number)=>bottom-(n-low)*(bottom-top)/(high-low)
  pen.textAlign='right'
  pen.fillStyle='#a5b8ce'
  for(const value of [low,(low+high)/2,high]){
    const at=y(value)
    pen.fillText(fmt(value,digits),left-8,at+4)
    pen.strokeStyle='#24384e';pen.lineWidth=1;pen.beginPath();pen.moveTo(left,at);pen.lineTo(right,at);pen.stroke()
  }
  if(graph.selected===undefined){
    pen.fillText(i18n.t(span(end)),right,height-6)
    pen.textAlign='left';pen.fillText(i18n.t(span(start)),left,height-6)
  }else{
    const axisLabel='T+'+span(sample.time)
    const half=pen.measureText(axisLabel).width/2
    pen.textAlign='center';pen.fillStyle='#e9f6ff'
    pen.fillText(i18n.t(axisLabel),clamp(x(sample.time),half+4,width-half-4),height-6)
    pen.beginPath();pen.moveTo(x(sample.time),top);pen.lineTo(x(sample.time),bottom)
    pen.strokeStyle='#98b0c8';pen.lineWidth=1;pen.stroke()
  }
  for(const [i,fn] of pick.entries()){
    pen.strokeStyle=pen.fillStyle=lines[i];pen.lineWidth=1.9
    pen.setLineDash(i?[5,3]:[])
    pen.beginPath()
    // Keep every extremum in dense segments instead of skipping short spikes.
    const step=Math.max(1,Math.ceil(rows.length/(width*2)))
    for(let k=0;k<rows.length;k+=step){
      let min=k,max=k
      for(let j=k+1;j<k+step&&j<rows.length;j++){
        if(fn(rows[j])<fn(rows[min]))min=j
        if(fn(rows[j])>fn(rows[max]))max=j
      }
      const add=(pos:number)=>pen.lineTo(x(rows[pos].time),y(fn(rows[pos])))
      add(Math.min(min,max))
      if(min!==max)add(Math.max(min,max))
    }
    pen.lineTo(x(end),y(fn(rows.at(-1)!)))
    pen.stroke();pen.setLineDash([])
    pen.beginPath();pen.arc(x(sample.time),y(fn(sample)),3.3,0,Math.PI*2);pen.fill()
  }
}
export function curve(id:string,rows:Telemetry[],pick:Picker[]){
  const node=canvas(id+'-chart')
  const graph=graphs.get(node)??connect(node)
  graph.rows=rows;graph.pick=pick
  draw(node,graph)
}

// Project the body-fixed longitude grid and three axes into a tilted
// orthographic view of the local orbital frame, hiding the far hemisphere.
export function instrument(attitude:Quaternion){
  const node=canvas('ball'),pen=node.getContext('2d')!
  const center=node.width/2,radius=center*.78
  pen.clearRect(0,0,node.width,node.height)
  pen.save();pen.translate(center,center)
  const view=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),-1.23)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),-.35)).multiply(attitude)
  const light=pen.createRadialGradient(-38,-57,7,0,0,radius)
  light.addColorStop(0,'#365977');light.addColorStop(1,'#0a192a')
  pen.fillStyle=light;pen.strokeStyle='#668bab';pen.lineWidth=2
  pen.beginPath();pen.arc(0,0,radius,0,Math.PI*2);pen.fill();pen.stroke()
  for(let k=0;k<18;k++){
    const b=k*Math.PI/12
    pen.strokeStyle=k===15?'#d2f9ff':'#799cbf80';pen.lineWidth=k===15?3:1.5
    let draw=false
    pen.beginPath()
    for(let t=0;t<=144;t++){
      const a=t*Math.PI/72,h=(k-15)*Math.PI/6
      const p=(k<12?new Vector3(Math.cos(b)*Math.cos(a),Math.sin(b)*Math.cos(a),Math.sin(a)):
        new Vector3(Math.cos(a)*Math.cos(h),Math.sin(a)*Math.cos(h),Math.sin(h))).applyQuaternion(view)
      if(p.z>=0){if(!draw)pen.moveTo(p.x*radius,-p.y*radius);else pen.lineTo(p.x*radius,-p.y*radius)}
      draw=p.z>=0
    }
    pen.stroke()
  }
  pen.font='bold 24px system-ui';pen.textAlign='center';pen.textBaseline='middle'
  for(let i=0;i<3;i++){
    const p=new Vector3().setComponent(i,1).applyQuaternion(view)
    pen.strokeStyle=pen.fillStyle=colors[i];pen.lineWidth=4;pen.setLineDash(p.z<0?[7,6]:[])
    pen.beginPath();pen.moveTo(0,0);pen.lineTo(p.x*radius,-p.y*radius);pen.stroke()
    pen.fillText('XYZ'[i],p.x*(radius+20),-p.y*(radius+20))
  }
  pen.restore()
}
