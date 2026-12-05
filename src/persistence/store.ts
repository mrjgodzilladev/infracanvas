import {MAX_PROJECTS,MAX_REVISIONS,MAX_REVISION_BYTES,uid,type Project} from '../domain/model.ts';
import {parseProject} from '../domain/validation.ts';
export type Entry={id:string;revision:number;project:Project};
export type Snapshot={id:string;date:string;project:Project};

export class Conflict extends Error {
 constructor(){super('Este projeto mudou em outra aba. Exporte sua cópia ou duplique o projeto.');}
}
export function openStore():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('infracanvas',2);
  req.onupgradeneeded=event=>{
   if(event.oldVersion<1)req.result.createObjectStore('projects',{keyPath:'id'});
   req.result.createObjectStore('snapshots');
  };
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(new Error('Feche outras abas para atualizar o armazenamento.'));
  req.onsuccess=()=>{
   req.result.onversionchange=()=>req.result.close();
   resolve(req.result);
  };
 });
}
export async function readProjects(db:IDBDatabase):Promise<{entries:Entry[];corrupt:unknown[]}>{
 const records:unknown[]=await new Promise((resolve,reject)=>{
  const req=db.transaction('projects').objectStore('projects').getAll();
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
 const entries:Entry[]=[],corrupt:unknown[]=[];
 for(const record of records){
  try{
   const row=record as Entry;
   const project=parseProject(row.project);
   if(row.id!==project.id||!Number.isSafeInteger(row.revision)||row.revision<1)throw new Error();
   entries.push({id:row.id,revision:row.revision,project});
  }catch{corrupt.push(record);}
 }
 return {entries,corrupt};
}
export function readSnapshots(db:IDBDatabase,id:string):Promise<Snapshot[]>{
 return new Promise((resolve,reject)=>{
  const request=db.transaction('snapshots').objectStore('snapshots').get(id);
  request.onsuccess=()=>resolve(request.result??[]);
  request.onerror=()=>reject(request.error);
 });
}
export function writeProject(db:IDBDatabase,id:string,expected:number,project:Project|null,checkpoint=false):Promise<number>{
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(project&&!checkpoint?'projects':['projects','snapshots'],'readwrite');
  const store=tx.objectStore('projects');
  let failure:Error|undefined;
  const get=store.get(id);
  get.onsuccess=()=>{
   if((get.result?.revision??0)!==expected){failure=new Conflict();tx.abort();return;}
   if(project){
    const put=()=>store.put({id,revision:expected+1,project});
    if(get.result)put();
    else{
     const count=store.count();
     count.onsuccess=()=>{
      if(count.result<MAX_PROJECTS)put();
      else{failure=new Error('Limite de projetos locais atingido. Exporte um backup antes de liberar espaço.');tx.abort();}
     };
    }
   }
   else{
    store.delete(id);
    tx.objectStore('snapshots').delete(id);
   }
   if(checkpoint&&get.result){
    const snapshots=tx.objectStore('snapshots'), request=snapshots.get(id);
    request.onsuccess=()=>{
     const snapshot:Snapshot={id:uid(),date:new Date().toISOString(),project:get.result.project};
     const kept=[];
     let size=0;
     for(const row of [snapshot,...(request.result??[])].slice(0,MAX_REVISIONS)){
      size+=new Blob([JSON.stringify(row)]).size;
      if(size>MAX_REVISION_BYTES)break;
      kept.push(row);
     }
     snapshots.put(kept,id);
    };
   }
  };
  tx.oncomplete=()=>resolve(expected+1);
  tx.onabort=()=>reject(failure??(tx.error?.name==='QuotaExceededError'
  ?new Error('A cota do navegador foi atingida. Exporte um backup JSON e libere espaço.')
  :tx.error??new Error('Transação interrompida.')));
 });
}
