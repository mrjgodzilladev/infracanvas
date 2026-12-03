import {catalog,dimensions,MAX_BYTES,MAX_LINKS,MAX_NODES,emptyResources,project,type Component,type Kind,type Project,type Resources} from './model.ts';

function fail(field:string):never {throw new Error('Dados inválidos em '+field+'.');}
function object(v:unknown, field:string):Record<string,unknown> {
 if(!v||typeof v!=='object'||Array.isArray(v))return fail(field);
 if(Object.keys(v).some(key=>['__proto__','constructor','prototype'].includes(key)))return fail(field);
 return v as Record<string,unknown>;
}
function str(v:unknown,field:string,max=160):string {
 return typeof v==='string'&&v.length<=max&& !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v)?v:fail(field);
}
function id(v:unknown):string {const s=str(v,'identificador',100);return /^[\w-]+$/.test(s)?s:fail('identificador');}
function num(v:unknown,field:string,min:number,max:number,integer=false):number {
 return typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isInteger(v))?v:fail(field);
}
function bool(v:unknown,field:string):boolean {return typeof v==='boolean'?v:fail(field);}
function list(v:unknown,max:number,field:string):unknown[]{return Array.isArray(v)&&v.length<=max?v:fail(field);}
function date(v:unknown):string {const s=str(v,'data',40);return Number.isFinite(Date.parse(s))?s:fail('data');}
function resources(v:unknown):Resources {
 const r=object(v,'recursos');
 return Object.fromEntries(dimensions.map(k=>[k,r[k]===null?null:num(r[k],k,0,1e12,true)])) as Resources;
}
export function normalizeBind(input:string):string {
 const raw=input.trim().toLowerCase();
 if(raw==='*')return raw;
 if(/^\d{1,3}(\.\d{1,3}){3}$/.test(raw)){
  const octets=raw.split('.').map(Number);
  if(octets.every(n=>n<=255))return octets.join('.');
 }
 if(raw.includes(':')&&/^[\da-f:.]+$/.test(raw)){
  try{
   const host=new URL('https://['+raw+']/').hostname.slice(1,-1);
   const mapped=/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
   if(mapped){
    const high=parseInt(mapped[1],16),low=parseInt(mapped[2],16);
    return [high>>8,high&255,low>>8,low&255].join('.');
   }
   return host;
  }catch{/* malformed IPv6 */}
 }
 return fail('endereço de bind');
}
function node(v:unknown):Component {
 const n=object(v,'componente');
 const kind=str(n.kind,'tipo') as Kind;
 if(!Object.hasOwn(catalog,kind))return fail('tipo');
 const exposure=n.exposure;
 if(exposure!=='unknown'&&exposure!=='public'&&exposure!=='private')return fail('exposição');
 const cost=n.cost===null?null:object(n.cost,'custo');
 const currency=cost?str(cost.currency,'moeda',3):'';
 if(cost&&!/^[A-Z]{3}$/.test(currency))return fail('moeda');
 return {id:id(n.id),kind,name:str(n.name,'nome'),x:num(n.x,'x',-50000,50000),y:num(n.y,'y',-50000,50000),
  detail:str(n.detail,'detalhes',4000),group:str(n.group,'grupo',80),host:n.host===null?null:id(n.host),
  capacity:resources(n.capacity),reserve:resources(n.reserve),planned:resources(n.planned),limits:resources(n.limits),
  exposure,backup:str(n.backup,'backup',400),critical:bool(n.critical,'criticidade'),
  cost:cost?{currency,minor:num(cost.minor,'custo',0,1e12,true)}:null,
  ports:list(n.ports,64,'portas').map(value=>{
   const p=object(value,'porta'), protocol=p.protocol;
   if(protocol!=='tcp'&&protocol!=='udp')return fail('protocolo');
   return {protocol,bind:normalizeBind(str(p.bind,'bind',80)),port:num(p.port,'porta',1,65535,true)};
  })};
}
export function parseProject(value:unknown):Project {
 let p=object(value,'projeto');
 if(p.schemaVersion===0){
  // Schema 0 stored the same inventory without project settings or OS reserves.
  p={...p,schemaVersion:1,settings:project().settings,nodes:list(p.nodes,MAX_NODES,'componentes').map(n=>({...object(n,'componente'),reserve:emptyResources()}))};
 }
 if(p.schemaVersion!==1)throw new Error('Versão de projeto incompatível.');
 const settings=object(p.settings,'configurações'), viewport=object(p.viewport,'viewport');
 const nodes=list(p.nodes,MAX_NODES,'componentes').map(node);
 const links=list(p.links,MAX_LINKS,'conexões').map(value=>{
  const l=object(value,'conexão');return {id:id(l.id),source:id(l.source),target:id(l.target),label:str(l.label,'rótulo')};
 });
 const index=new Map(nodes.map(n=>[n.id,n]));
 if(index.size!==nodes.length||new Set(links.map(l=>l.id)).size!==links.length)return fail('identificadores duplicados');
 for(const l of links)if(!index.has(l.source)||!index.has(l.target)||l.source===l.target)return fail('referência de conexão');
 for(const n of nodes){
  if(n.kind==='server'&&n.host)return fail('hospedagem de servidor físico');
  const seen=new Set([n.id]);
  let host=n.host;
  while(host){
   const parent=index.get(host);
   if(!parent||seen.has(host)||!['server','container'].includes(parent.kind))return fail('referência de hospedagem');
   seen.add(host);host=parent.host;
  }
 }
 return {schemaVersion:1,id:id(p.id),name:str(p.name,'nome'),description:str(p.description,'descrição',4000),
  createdAt:date(p.createdAt),updatedAt:date(p.updatedAt),nodes,links,
  settings:{margin:num(settings.margin,'margem',0,100),overcommit:num(settings.overcommit,'overcommit',1,20),snap:bool(settings.snap,'grade')},
  viewport:{x:num(viewport.x,'pan x',-250000,250000),y:num(viewport.y,'pan y',-250000,250000),zoom:num(viewport.zoom,'zoom',.01,4)}};
}
export async function importProject(file:Blob):Promise<Project> {
 if(file.size>MAX_BYTES)throw new Error('O arquivo excede 2 MB.');
 try{return parseProject(JSON.parse(await file.text()));}
 catch(error){if(error instanceof SyntaxError)throw new Error('JSON malformado.');throw error;}
}
