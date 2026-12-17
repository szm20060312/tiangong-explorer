import type {Pose} from '../layout.ts'
import type {LayoutV2,LayoutV3} from '../workspace.ts'
import type {Body,AttitudeMode} from './attitude.ts'
import type {ResourceNetwork,Commodity,Fault} from './resources.ts'
import type {InitialOrbit,ForceModel,Vector} from './trajectory.ts'
import type {ParameterKey} from './properties.ts'
import type {Comparison,ComparisonInput} from './comparison.ts'

export const rates=[.1,1,5,10,60,600,3600]
export type RunConfig={
  layout:LayoutV2;name:string;epoch:number;initial:InitialOrbit;forces:ForceModel
  propagator:'kepler'|'sgp4'|'numerical';crew:number;mission:number
  incidents?:{id:string;key:Fault;start:number;duration:number}[]
  overrides:Record<string,Partial<Record<ParameterKey,number>>>
}
export type Guidance={host:string;guest:string;twist:number;capture:boolean;phase:string}
export type LogEntry={time:number;level:'info'|'alarm'|'failure'|'complete';message:string}
export type MissionState={index:number;result:'进行中'|'完成'|'失败';steps:string[];summary:string;startedAt:number;target?:number}
export type BodyState=Record<string,Body>
export type SimulationState=ResourceNetwork&{
  config:RunConfig;utc:number;bodies:BodyState;reference:string;illumination:number;mission:MissionState
  rate:number;playing:boolean;pausedBy:string;log:LogEntry[];alarms:string[]
  propagator:RunConfig['propagator'];guidance?:Guidance;integrity:number;powerLoss:number;events:number;sampleTime:number
  approach?:{distance:number;angle:number;speed:number;spin:number;relative:Vector;velocity:Vector};lastBurn?:BurnForecast;prediction?:BurnForecast;tuned?:Record<string,Partial<Record<ParameterKey,number>>>
}
export type BurnForecast={id:string;dv:Vector;cost:number;before:number[];after:number[]}
export type Command=
  |{type:'play'|'pause'|'step'|'reset'|'cancelGuidance'|'inspect'}
  |{type:'insert';model:import('../catalog.ts').ModelId;at:Vector}
  |{type:'mode';id:string;mode:AttitudeMode}
  |{type:'warp';rate:number}
  |{type:'burn'|'predict';id:string;dv:Vector}
  |{type:'attitude';id:string;rate:Vector}
  |{type:'approach'|'capture'|'monitor';host:string;guest:string;twist:number}
  |{type:'depart';port:string}
  |{type:'transfer';from:string;to:string;kg:number;key:Commodity}
  |{type:'device';id:string;key:string;value:number|boolean}
  |{type:'fault';id:string;key:Fault;delay:number;duration:number}
  |{type:'repair';id:string;key:Fault}
  |{type:'bus';port:string;route:'power'|'materials';value:boolean}
  |{type:'wing';id:string;deployed:boolean}
  |{type:'door';port:string;open:boolean;paired?:boolean}
  |{type:'arm';layout:LayoutV2;action?:string;key?:string}
  |{type:'parameter';id:string;key:ParameterKey;value:number}
export type Telemetry={time:number;altitude:number;speed:number;light:number;generation:number;demand:number;charge:number;
  capacity:number;oxygen:number;co2:number;water:number;food:number;fuel:number;pressure:number;temperature:number;mass:number}
export type Journal={time:number;command:Command}
export type SimulationSave={version:3;kind:'simulation';updatedAt:string;id:string;name:string;
  state:Omit<SimulationState,'layout'|'config'>&{layout:LayoutV3;config:Omit<RunConfig,'layout'>&{layout:LayoutV3}}
  telemetry:Telemetry[];commands:Journal[]}
export type WorkerRequest=
  |{type:'initialize';frames:Record<string,Pose>;config:RunConfig;state?:SimulationState}
  |{type:'advance';seconds:number}
  |{type:'control';command:Command}
  |{type:'diagnostic';factor:number;key:ParameterKey;id:string}
  |{type:'comparison';request:number;input:ComparisonInput}
export type WorkerReply={type:'state';state:SimulationState;record?:Telemetry;command?:Command;simSeconds?:number;initialized?:boolean}
  |{type:'error';message:string;initializing?:boolean}
  |{type:'diagnostic';text:string}
  |{type:'comparison';request:number;result:Comparison}
  |{type:'comparison';request:number;error:string}
