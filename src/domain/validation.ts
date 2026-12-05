import {catalog,canHost,relationLabels,dimensions,MAX_BYTES,MAX_LINKS,MAX_NODES,emptyResources,project,type Component,type Cost,type Kind,type Project,type Relation,type Resources} from './model.ts';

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
function parseCost(value:unknown):Cost|null{
 if(value===null)return null;
 const cost=object(value,'custo'),currency=str(cost.currency,'moeda',3);
 if(!/^[A-Z]{3}$/.test(currency))return fail('moeda');
 const {period,quantity,included,reference,notes}=cost;
 if(period!==undefined&&period!=='month'&&period!=='year'&&period!=='once')return fail('periodicidade');
 const minor=num(cost.minor,'custo',0,1e12,true);
 const units=quantity===undefined?1:num(quantity,'quantidade',1,100,true);
 if(minor*units>1e12)return fail('custo multiplicado pela quantidade');
 return {currency,minor,
  ...(period===undefined?{}:{period}),
  ...(quantity===undefined?{}:{quantity:units}),
  ...(included===undefined?{}:{included:bool(included,'custo incluído')}),
  ...(reference===undefined?{}:{reference:reference===''?'':date(reference)}),
  ...(notes===undefined?{}:{notes:str(notes,'observações de custo',400)})};
}
function node(v:unknown):Component {
 const n=object(v,'componente');
 const kind=str(n.kind,'tipo') as Kind;
 if(!Object.hasOwn(catalog,kind))return fail('tipo');
 const exposure=n.exposure;
 if(exposure!=='unknown'&&exposure!=='public'&&exposure!=='private')return fail('exposição');
 return {id:id(n.id),kind,name:str(n.name,'nome'),x:num(n.x,'x',-50000,50000),y:num(n.y,'y',-50000,50000),
  detail:str(n.detail,'detalhes',4000),group:str(n.group,'grupo',80),host:n.host===null?null:id(n.host),
  capacity:resources(n.capacity),reserve:resources(n.reserve),planned:resources(n.planned),limits:resources(n.limits),
  exposure,...(n.zone===undefined?{}:{zone:id(n.zone)}),...(n.administrative===undefined?{}:{administrative:bool(n.administrative,'serviço administrativo')}),backup:str(n.backup,'backup',400),critical:bool(n.critical,'criticidade'),
  cost:parseCost(n.cost),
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
 if(p.schemaVersion!==1&&p.schemaVersion!==2)throw new Error('Versão de projeto incompatível.');
 const settings=object(p.settings,'configurações'), viewport=object(p.viewport,'viewport');
 const nodes=list(p.nodes,MAX_NODES,'componentes').map(node);
 const links=list(p.links,MAX_LINKS,'conexões').map(value=>{
  const l=object(value,'conexão');
  const relation=l.relation===undefined?undefined:str(l.relation,'relação') as Relation;
  if(relation&&!Object.hasOwn(relationLabels,relation))return fail('relação');
  return {id:id(l.id),source:id(l.source),target:id(l.target),label:str(l.label,'rótulo'),
   ...(relation===undefined?{}:{relation}),...(l.tls===undefined?{}:{tls:bool(l.tls,'TLS')})};
 });
 const index=new Map(nodes.map(n=>[n.id,n]));
 if(index.size!==nodes.length||new Set(links.map(l=>l.id)).size!==links.length)return fail('identificadores duplicados');
 for(const l of links)if(!index.has(l.source)||!index.has(l.target)||l.source===l.target)return fail('referência de conexão');
 for(const n of nodes){
  if(n.zone&&(n.id===n.zone||index.get(n.zone)?.kind!=='network'))return fail('zona de rede');
  if(n.kind==='server'&&n.host)return fail('hospedagem de servidor físico');
  const seen=new Set([n.id]);
  let host=n.host;
  while(host){
   const parent=index.get(host);
   if(!parent||seen.has(host)||!canHost(parent.kind))return fail('referência de hospedagem');
   seen.add(host);host=parent.host;
  }
 }
 return {schemaVersion:2,id:id(p.id),name:str(p.name,'nome'),description:str(p.description,'descrição',4000),
  createdAt:date(p.createdAt),updatedAt:date(p.updatedAt),nodes,links,
  ...(p.archived===undefined?{}:{archived:bool(p.archived,'arquivamento')}),
  ...(p.lineage===undefined?{}:{lineage:id(p.lineage)}),
  settings:{margin:num(settings.margin,'margem',0,100),overcommit:num(settings.overcommit,'overcommit',1,20),snap:bool(settings.snap,'grade'),...(settings.grid===undefined?{}:{grid:num(settings.grid,'passo da grade',5,100,true)})},
  viewport:{x:num(viewport.x,'pan x',-250000,250000),y:num(viewport.y,'pan y',-250000,250000),zoom:num(viewport.zoom,'zoom',.01,4)}};
}
export async function importProject(file:Blob):Promise<Project> {
 if(file.size>MAX_BYTES)throw new Error('O arquivo excede 2 MB.');
 try{
  const parsed:unknown=JSON.parse(await file.text());
  const validate=(value:unknown,depth:number)=>{
   if(value===null||typeof value!=='object')return;
   if(depth>16)return fail('profundidade');
   const children=Array.isArray(value)?value:Object.values(object(value,'objeto'));
   for(const child of children)validate(child,depth+1);
  };
  validate(parsed,0);
  return parseProject(parsed);
 }
 catch(error){if(error instanceof SyntaxError)throw new Error('JSON malformado.');throw error;}
}
