import {Quaternion,Vector3} from 'three'
import type {Telemetry} from '../physics/contracts.ts'
import {el,fmt,span} from './controls.ts'

const canvas=(id:string)=>el(id) as HTMLCanvasElement
const colors=['#64e3c7','#ffc276','#91bfff']
export function curve(id:string,points:Telemetry[],getters:((sample:Telemetry)=>number)[]){
  const node=canvas(id+'-chart')
  if(!points.length||!node.clientWidth)return
  const width=node.clientWidth,height=node.clientHeight,scale=Math.min(devicePixelRatio,2)
  node.width=width*scale;node.height=height*scale
  const pen=node.getContext('2d')!
  pen.scale(scale,scale)
  const left=54,right=width-9,top=14,bottom=height-24
  // Keep the complete export data, reducing only the displayed curves.
  if(points.length>width*6){
    const stride=Math.ceil(points.length/(width*2))
    points=points.filter((_,k)=>k%stride===0||k===points.length-1)
  }
  const series=getters.map(fn=>points.map(fn))
  const values=series.flat()
  let high=Math.max(...values),low=Math.min(...values)
  if(high===low){high+=1;low=Math.max(0,low-1)}
  const start=points[0].time,end=points.at(-1)!.time
  pen.font='11px system-ui';pen.fillStyle='#adc1d1'
  for(let i=0;i<=2;i++){
    const y=top+(bottom-top)*i/2,n=high-(high-low)*i/2
    pen.fillText(fmt(n,high>999?0:2),5,y+4)
    pen.strokeStyle='#304356';pen.beginPath();pen.moveTo(left,y);pen.lineTo(right,y);pen.stroke()
  }
  pen.fillText(span(start),left,height-5)
  pen.textAlign='right';pen.fillText(span(end),right,height-5)
  series.forEach((path,i)=>{
    pen.strokeStyle=colors[i];pen.lineWidth=1.8;pen.beginPath()
    path.forEach((n,k)=>{
      const x=left+(points[k].time-start)*(right-left)/Math.max(1e-8,end-start)
      const y=bottom-(n-low)*(bottom-top)/(high-low)
      if(k===0)pen.moveTo(x,y)
      pen.lineTo(x+(path.length===1?2:0),y)
    })
    pen.stroke()
  })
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
