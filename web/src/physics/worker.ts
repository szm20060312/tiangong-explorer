import {matrix,type Frames} from '../layout.ts'
import {Simulation} from './engine.ts'
import {telemetry} from './monitor.ts'
import {compareOrbits} from './comparison.ts'
import type {WorkerRequest,WorkerReply} from './contracts.ts'

const send=(response:WorkerReply)=>self.postMessage(response)
let run:Simulation|undefined
self.onmessage=({data:req}:MessageEvent<WorkerRequest>)=>{
  try{
    if(req.type==='initialize'){
      const frames=Object.fromEntries(Object.entries(req.frames).map(([k,v])=>[k,matrix(v)])) as Frames
      run=new Simulation(req.config,frames,req.state)
    }
    if(!run)throw Error('请先创建模拟任务')
    if(req.type==='comparison'){
      send({type:'comparison',request:req.request,result:compareOrbits(req.input)})
      return
    }
    if(req.type==='diagnostic'){
      send({type:'diagnostic',text:run.diagnostic(req.id,req.key,req.factor)})
      return
    }
    let seconds=0
    if(req.type==='control')run.command(req.command)
    if(req.type==='advance'&&run.s.playing){
      const last=structuredClone(run.s)
      try{seconds=run.advance(req.seconds)}
      catch(error){
        run=new Simulation(last.config,run.frames,last)
        throw error
      }
    }
    const s=run.s,record=req.type!=='advance'||!s.playing||s.elapsed-s.sampleTime>=Math.max(.5,s.rate/5)
    if(record)s.sampleTime=s.elapsed
    send({type:'state',state:s,initialized:req.type==='initialize',command:req.type==='control'?req.command:undefined,
      record:record?telemetry(s):undefined,simSeconds:seconds})
  }catch(e){
    if(req.type==='comparison'){
      send({type:'comparison',request:req.request,error:(e as Error).message})
      return
    }
    send({type:'error',message:(e as Error).message,initializing:req.type==='initialize'})
  }
}
