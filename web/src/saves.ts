import {type Frames} from './layout.ts'
import {readSave,verified,type LayoutV2,type SaveFile} from './workspace.ts'

const now=()=>new Date().toISOString()
const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,'0')).join('')
function database(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('tiangong-plans',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('plans',{keyPath:'id'})
    req.onerror=()=>reject(req.error)
    req.onblocked=()=>reject(Error('请关闭其他旧版页面后重试'))
    req.onsuccess=()=>{
      req.result.onversionchange=()=>req.result.close()
      resolve(req.result)
    }
  })
}
async function transaction<T>(db:IDBDatabase,action:(s:IDBObjectStore)=>IDBRequest<T>,mode:IDBTransactionMode='readwrite'){
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction('plans',mode)
    const req=action(tx.objectStore('plans'))
    tx.oncomplete=()=>resolve(req.result)
    tx.onabort=()=>reject(tx.error)
  })
}

// Changes are committed in memory first. Failed writes remain exportable.
// Each action supplies a complete immutable snapshot, including all root poses.
export function plans(frames:Frames,notify:(status:string)=>void){
  const files=new Map<string,SaveFile>()
  const unsaved=new Set<string>()
  let db:IDBDatabase|undefined
  let current:SaveFile|undefined
  let past:LayoutV2[]=[],future:LayoutV2[]=[]
  const fail='未写入本机，请导出方案文件'
  const ready=(async()=>{
    try{
      db=await database()
      const existing=await transaction<SaveFile[]>(db,s=>s.getAll(),'readonly')
      for(const file of existing.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))){
        try{
          readSave(file,frames)
          files.set(file.id,file)
          current??=file
        }catch{notify('有损坏的本机方案，已跳过')}
      }
    }catch{notify('本机存储不可用，仍可导出文件')}
  })()
  function save(file:SaveFile){
    files.set(file.id,file)
    current=file
    unsaved.add(file.id)
    if(!db){notify(fail);return}
    notify('正在保存')
    void transaction(db,s=>s.put(file)).then(()=>{
      if(files.get(file.id)===file){
        unsaved.delete(file.id)
        if(current===file)notify('已保存到本机')
      }
    },()=>{if(files.get(file.id)===file)notify(fail)})
  }
  function reset(){past=[];future=[]}
  function title(name:string){
    if(!name.trim()||name.trim().length>100)throw Error('请输入 1 到 100 个字符的方案名称')
    return name.trim()
  }
  function create(name:string,layout:LayoutV2){
    const file={id:uid(),name:title(name),version:2 as const,updatedAt:now(),layout:verified(structuredClone(layout),frames)}
    reset();save(file)
    return file
  }
  function open(id:string){
    const file=files.get(id)
    if(!file)throw Error('未找到方案')
    reset()
    current=file
    notify(unsaved.has(id)?fail:'本机方案')
    return file
  }
  function commit(layout:LayoutV2){
    if(!current)throw Error('请先打开方案')
    verified(layout,frames)
    past.push(current.layout)
    if(past.length>50)past.shift()
    future=[]
    save({...current,updatedAt:now(),layout})
  }
  function travel(redo:boolean){
    if(!current)return
    const prev=redo?future:past,next=redo?past:future
    const layout=prev.pop()
    if(!layout)return
    next.push(current.layout)
    save({...current,updatedAt:now(),layout})
  }
  return {ready,open,create,commit,travel,files,
    get current(){return current},
    get undoable(){return past.length>0},
    get redoable(){return future.length>0},
    rename(name:string){
      if(current)save({...current,name:title(name),updatedAt:now()})
    },
    async remove(){
      if(!current)return
      const id=current.id
      if(db)await transaction(db,s=>s.delete(id))
      files.delete(id);unsaved.delete(id)
      if(current.id===id){current=files.values().next().value;reset()}
    },
    download(){
      if(!current)return
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:'application/json'}))
      link.download=current.name+'.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    },
  }
}
