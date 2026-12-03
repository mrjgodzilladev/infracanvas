import type {Project} from '../domain/model.ts';
import {parseProject} from '../domain/validation.ts';
export type Entry={id:string;revision:number;project:Project};
export class Conflict extends Error {
 constructor(){super('Este projeto mudou em outra aba. Exporte sua cópia ou duplique o projeto.');}
}
export function openStore():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('infracanvas',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('projects',{keyPath:'id'});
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
export function writeProject(db:IDBDatabase,id:string,expected:number,project:Project|null):Promise<number>{
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('projects','readwrite');
  const store=tx.objectStore('projects');
  let conflict=false;
  const get=store.get(id);
  get.onsuccess=()=>{
   if((get.result?.revision??0)!==expected){conflict=true;tx.abort();return;}
   if(project)store.put({id,revision:expected+1,project});
   else store.delete(id);
  };
  tx.oncomplete=()=>resolve(expected+1);
  tx.onabort=()=>reject(conflict?new Conflict():tx.error??new Error('Transação interrompida.'));
 });
}
