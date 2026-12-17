import common from './en/common.json' with {type:'json'}
import controls from './en/controls.json' with {type:'json'}
import building from './en/building.json' with {type:'json'}
import interiors from './en/interiors.json' with {type:'json'}
import science from './en/science.json' with {type:'json'}
import simulation from './en/simulation.json' with {type:'json'}
import viewer from './en/viewer.json' with {type:'json'}

// Chinese also occurs in v2/v3 data and old journals. Translate presentation
// strings here, without rewriting the records or the keys used by the solver.
export const messages: Record<string,string> = {
  ...common,...controls,...building,...interiors,...science,...simulation,...viewer,
}

const han = /[\u3400-\u9fff]/
const shipNumbers = ['','一','二','三','四','五','六','七','八','九','十']
for (const [prefix,english] of [['神舟','Shenzhou'],['天舟','Tianzhou']]) {
  for (let n=1;n<100;n++) {
    const numeral = n<=10 ? shipNumbers[n] : (n<20?'':shipNumbers[Math.floor(n/10)])+'十'+shipNumbers[n%10]
    messages[prefix+numeral+'号']=english+' '+n
  }
}

// Full labels and sentences take priority over vocabulary used by composite
// readouts (e.g. a port, craft name, event and measured value on the same line).
const vocabulary=new Map<string,string[]>()
for (const key of Object.keys(messages).sort((a,b)=>b.length-a.length)) {
  if (/^[一二三四五六七八九十号中]$|^二十$/.test(key)) continue
  if (!vocabulary.has(key[0])) vocabulary.set(key[0],[])
  vocabulary.get(key[0])!.push(key)
}
const actions:Record<string,string> = {
  '添加':'Added','移除':'Removed','更改':'Updated','移动':'Moved',
  '旋转':'Rotated','对接':'Docked','分离':'Detached',
}
const maneuvers:Record<string,string> = {
  '对接':'docked at','转至':'moved to','换至':'redocked at','试验后重接':'redocked after testing at',
  '撤离':'departed from','复位至':'returned to',
}
const counts:Record<string,[string,string]> = {
  '个舱段':['module','modules'],'艘飞船':['vehicle','vehicles'],'个舱船':['object','objects'],
  '个在站舱船':['object on station','objects on station'],'处连接':['link','links'],
  '个空闲口':['free port','free ports'],'艘来访飞船':['visitor','visitors'],'个采样点':['sample','samples'],
  '个目标':['objective','objectives'],'项摄动':['perturbation','perturbations'],
  '个初始舱船':['starting object','starting objects'],'项':['item','items'],'条':['entry','entries'],
  '人':['crew member','crew members'],'天':['day','days'],'轴':['axis','axes'],
}
const countPattern = new RegExp('(\\d+(?:\\.\\d+)?) ('+Object.keys(counts).join('|')+')(?![\\u3400-\\u9fff。])','g')
const separators:Record<string,string>={'，':', ','。':'. ','、':', ','（':' (','）':')','？':'?','：':': '}

function compound(input:string) {
  let result=''
  for(let i=0; i<input.length;) {
    const key=vocabulary.get(input[i])?.find(k=>input.startsWith(k,i))
    if (key) {
      result+=' '+messages[key]+' '
      i+=key.length
    } else {
      result+=separators[input[i]]??input[i]
      i++
    }
  }
  // Leave unknown names and imported text intact if we cannot account for
  // all their characters. Never replace part of an arbitrary user label.
  if(han.test(result))return input
  return result.replace(/[ \t]+/g,' ').replace(/ +([,.:;?!%)°])/g,'$1')
    .replace(/\( +/g,'(').replace(/\.\.+(?= |$)/g,'.').trim()
}

function phrase(value:string):string {
  if (Object.hasOwn(messages,value)) return messages[value]
  // Dynamic labels that need English word order, articles or agreement.
  const match = /^(?:第 )(\d+) 步，共 (\d+) 步。(.+)$/.exec(value)
  if (match) return 'Step '+match[1]+' of '+match[2]+' · '+translate(match[3])
  const results = /^找到 (\d+) 条。选择一条即可跳转。$/.exec(value)
  if (results) return results[1]+(results[1]==='1'?' match.':' matches.')+' Select an event to jump to it.'
  const layout = /^舱船 (\d+) · 连接 (\d+)$/.exec(value)
  if (layout) return 'Objects '+layout[1]+' · Links '+layout[2]
  const receipt = /^已(添加|移除|更改|移动|旋转|对接|分离) (.+)$/.exec(value)
  if (receipt) return actions[receipt[1]]+' '+translate(receipt[2])
  const canceled = /^已取消(.+)，方案未变$/.exec(value)
  if (canceled) return translate(canceled[1])+' canceled. Design unchanged.'
  const removed = /^移除 (.+)，断开 (\d+) 处连接$/.exec(value)
  if (removed) return 'Remove '+translate(removed[1])+' and disconnect '+removed[2]+(removed[2]==='1'?' link?':' links?')
  const vessel = /^(天和核心舱|问天实验舱|梦天实验舱|(?:神舟|天舟)[一二三四五六七八九十]+号)(对接|转至|换至|试验后重接|撤离|复位至)([^·]*)$/.exec(value)
  if (vessel) return translate(vessel[1])+' '+(vessel[3] ? maneuvers[vessel[2]]+' the '+translate(vessel[3]).replace(/^(Forward|Aft|Nadir)/,dir=>dir.toLowerCase())
    : vessel[2]==='对接'?'arrival':'departure')
  const hatch = /^连接(.+)的(.+口)$/.exec(value)
  if (hatch) return 'Connected to '+translate(hatch[1])+' · '+translate(hatch[2])
  const attached = /^(.+口)连接(.+)$/.exec(value)
  if (attached) return translate(attached[1])+' → '+translate(attached[2])
  const occupied = /^(.*)已由(.+)占用$/.exec(value)
  if (occupied) return translate(occupied[1])+' occupied by '+translate(occupied[2])
  const loading = /^正在载入(.+)内景$/.exec(value)
  if (loading) return 'Loading '+translate(loading[1])+' interior…'
  const attach = /^(.+) 接入 (.+)$/.exec(value)
  if (attach) return 'Attach '+translate(attach[1])+' to '+translate(attach[2])
  const edit = /^(末端|接口|舱段)(位置 m|角度 °|旋转 °)([XYZ])$/.exec(value)
  if (edit) return ({末端:'Tip',接口:'Port',舱段:'Module'} as Record<string,string>)[edit[1]]+' '+edit[3]+' '+translate(edit[2]).toLowerCase()
  const status = /^已启用 (\d+) 项摄动$/.exec(value)
  if (status) return status[1]+(status[1]==='1'?' perturbation enabled':' perturbations enabled')
  const prompt = /^删除本机方案“(.+)”？$/.exec(value)
  if (prompt) return 'Delete local design “'+prompt[1]+'”?'
  const checkpoint = /^从本机删除检查点“(.+)”？$/.exec(value)
  if (checkpoint) return 'Delete local checkpoint “'+checkpoint[1]+'”?'
  const stamp = /^(\d{4}-\d\d-\d\d) (· )?(.+)$/.exec(value)
  if (stamp) {
    const event=translate(stamp[3])
    // The full title is shown just below the narrow event selector.
    const short=event.replace(/ docked at the .+$/,' arrival').replace(/ departed from the .+$/,' departure')
      .replace(/ (?:moved to|redocked at) the .+$/,' relocation')
      .replace(/ redocked after testing at .+$/,' test')
    return stamp[1]+' · '+(stamp[2]?short:event)
  }
  const code = /^(\d\d)\s{2}(.+)$/.exec(value)
  if (code) return code[1]+'  '+translate(code[2])
  const state = /^(.+?)（(.+)占用）$/.exec(value)
  if (state) return translate(state[1])+' ('+translate(state[2])+')'
  if (value.includes(' · ')) return value.split(/ +· +/).map(translate).join(' · ')
  if (value.includes('、')) return value.split('、').map(translate).join(', ')
  if (value.includes('，') && value.includes('口连接')) return value.split('，').map(translate).join(', ')
  return compound(value
    .replace(/^已完成 (\d+) 个目标$/,(_,n)=>n+(n==='1'?' objective complete':' objectives complete'))
    .replace(/^跳到 (\d+) 年首个事件$/, 'First event in $1')
    .replace(/^(\d{4}) 年$/, '$1')
    .replace(/^([A-D]) 级$/, 'Grade $1')
    .replace(/舱体第 (\d+) 段/g, 'Hull section $1')
    .replace(/关节 (\d+) 角度/g,'Joint $1 angle')
    .replace(/^(.*)的(氧气|食物|水)已耗尽/,(_,name,k)=>translate(name)+' is out of '+translate(k).toLowerCase())
    .replace(countPattern,(_,n,k)=>n+' '+counts[k][Number(n)===1?0:1]))
}

export function translate(value:string):string {
  if (!han.test(value)) return value
  const trimmed=value.trim()
  return value.slice(0,value.indexOf(trimmed))+phrase(trimmed)+value.slice(value.indexOf(trimmed)+trimmed.length)
}
