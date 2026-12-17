import * as i18n from '../i18n/ui.ts'
export const el=(id:string)=>document.getElementById('sim-'+id)!
export const field=(id:string)=>el(id) as HTMLInputElement
export const menu=(id:string)=>el(id) as HTMLSelectElement
export const button=(id:string)=>el(id) as HTMLButtonElement
export const value=(id:string)=>field(id).value
export function num(id:string){
  if(!value(id).trim()||!Number.isFinite(Number(value(id))))throw Error('需要完整的数字输入')
  return Number(value(id))
}
export function set(id:string,text:string){
  if(i18n.source(el(id))!==text)i18n.text(el(id), text)
}
export function choices(id:string,options:string[][],preferred?:string){
  const node=menu(id),previous=preferred??node.value
  const signature=JSON.stringify(options)
  if(node.dataset.options!==signature){
    node.replaceChildren(...options.map(([key,name])=>i18n.option(name, key)))
    node.dataset.options=signature
  }
  if(options.some(row=>row[0]===previous))node.value=previous
}
export function numbers(id:string,labels:string[],initial:number[]){
  el(id).replaceChildren(...labels.map((name,i)=>{
    const label=document.createElement('label'),input=document.createElement('input')
    i18n.text(label, name);input.type='number';input.step='any';input.value=String(initial[i])
    input.id='sim-'+id+i;label.append(input)
    return label
  }))
}
export function fmt(n:number,digits=1){return Number.isFinite(n)?n.toFixed(digits):'—'}
export function span(seconds:number){
  if(!Number.isFinite(seconds))return '不限时'
  const part=(unit:number,mod:number)=>String(Math.floor(seconds/unit)%mod).padStart(2,'0')
  return (seconds>=86400?Math.floor(seconds/86400)+' 天 ':'')+part(3600,24)+':'+part(60,60)+':'+part(1,60)
}
export const utc=(seconds:number)=>new Date(1000*seconds).toISOString().slice(0,23)
