import {dimensions,label,type Component,type Dimension,type Port,type Project} from './model.ts';

export type Severity='error'|'warning'|'info';
export type Finding={rule:string; severity:Severity; title:string; explanation:string; suggestion:string; ids:string[]};
type ResourceResult={capacity:number|null; reserve:number|null; planned:number; missing:number; remaining:number|null; committed:number|null; limit:number|null};

export function resolveHost(node:Component,index:Map<string,Component>):{host:Component|null;invalid:boolean}{
 let current=node, server:Component|null=null;
 const visited=new Set([node.id]);
 while(current.host){
  const parent=index.get(current.host);
  if(!parent||visited.has(current.host)||!['server','container'].includes(parent.kind)||current.kind==='server'){
   return {host:null,invalid:true};
  }
  if(parent.kind==='server')server=parent;
  visited.add(parent.id);
  current=parent;
 }
 return {host:server,invalid:false};
}

export function plan(p:Project){
 const index=new Map(p.nodes.map(n=>[n.id,n]));
 const resolutions=new Map(p.nodes.map(n=>[n.id,resolveHost(n,index)]));
 const directChildren=new Set(p.nodes.flatMap(n=>n.host?[n.host]:[]));
 const hosts=p.nodes.filter(n=>n.kind==='server').map(host=>{
  const services=p.nodes.filter(n=>resolutions.get(n.id)?.host?.id===host.id);
  const resources=Object.fromEntries(dimensions.map(key=>{
   // Containers with children describe an envelope. Only leaves contribute demand.
   const workloads=services.filter(n=>n.kind!=='container'||!directChildren.has(n.id));
   const planned=workloads.reduce((sum,n)=>sum+(n.planned[key]??0),0);
   const missing=workloads.filter(n=>n.planned[key]===null).length;
   const capacity=host.capacity[key],reserve=host.reserve[key];
   const limit=capacity===null?null:capacity*(key==='cpu'?p.settings.overcommit:1);
   const total=planned+(reserve??0);
   const complete=reserve!==null&&missing===0;
   const result:ResourceResult={capacity,reserve,planned,missing,limit,
    remaining:capacity===null||!complete?null:capacity-total,
    committed:!complete||!capacity?null:100*total/capacity};
   return [key,result];
  })) as Record<Dimension,ResourceResult>;
  return {host,services,resources};
 });
 const costs=new Map<string,number>();
 for(const n of p.nodes)if(n.cost)costs.set(n.cost.currency,(costs.get(n.cost.currency)??0)+n.cost.minor);
 const consolidated=Object.fromEntries(dimensions.map(key=>{
  const rows=hosts.map(h=>h.resources[key]);
  const completeSum=(field:'capacity'|'reserve'|'remaining')=>rows.every(r=>r[field]!==null)?rows.reduce((sum,r)=>sum+(r[field]??0),0):null;
  const capacity=completeSum('capacity'),remaining=completeSum('remaining');
  return [key,{capacity,reserve:completeSum('reserve'),remaining,planned:rows.reduce((s,r)=>s+r.planned,0),
   missing:rows.reduce((s,r)=>s+r.missing,0),committed:capacity&&remaining!==null?100*(capacity-remaining)/capacity:null}];
 })) as Record<Dimension,Omit<ResourceResult,'limit'>>;
 return {index,resolutions,hosts,costs,consolidated,unknownCosts:p.nodes.filter(n=>n.cost===null).length};
}

function overlaps(a:Port,b:Port):boolean{
 if(a.protocol!==b.protocol||a.port!==b.port)return false;
 if(a.bind===b.bind||a.bind==='*'||b.bind==='*')return true;
 const ipv6=(s:string)=>s.includes(':');
 if(ipv6(a.bind)!==ipv6(b.bind))return false;
 return [a.bind,b.bind].some(bind=>bind==='0.0.0.0'||bind==='::');
}

export function analyze(p:Project, planning=plan(p)):Finding[]{
 const findings:Finding[]=[];
 const add=(rule:string,severity:Severity,title:string,explanation:string,suggestion:string,ids:string[])=>{
  findings.push({rule,severity,title,explanation,suggestion,ids});
 };
 for(const {host,resources} of planning.hosts)for(const key of dimensions){
  const r=resources[key];
  const known=r.planned+(r.reserve??0);
  if(r.limit!==null&&known>r.limit){
   add('capacity.'+key,'error',label[key]+' acima da capacidade',host.name+' tem demanda declarada acima do limite de planejamento.','Reduza a demanda ou revise capacidade, reserva e política de CPU.',[host.id]);
  }else if(r.remaining!==null&&r.capacity&&100*r.remaining/r.capacity<p.settings.margin){
   add('margin.'+key,'warning','Margem de '+label[key]+' reduzida',host.name+' está abaixo da margem configurada.','Revise a reserva de crescimento.',[host.id]);
  }
  if(r.capacity===null||r.reserve===null||r.missing)add('data.'+key,'info','Dados de '+label[key]+' incompletos','Há capacidade, reserva ou demanda desconhecida em '+host.name+'.','Preencha os valores conhecidos no inspetor.',[host.id]);
 }
 const endpointPorts=new Map<string,{node:Component;port:Port}[]>();
 for(const n of p.nodes){
  const resolution=planning.resolutions.get(n.id);
  if(resolution?.invalid)add('hosting.invalid','error','Hospedagem inválida','A cadeia contém ciclo, tipo incompatível ou referência ausente.','Vincule o componente a um host válido.',[n.id]);
  if((n.host&&!resolution?.host&&!resolution?.invalid)||(!n.host&&dimensions.some(k=>n.planned[k]!==null)&&n.kind!=='server')){
   add('hosting.unknown','info','Host físico não definido',n.name+' está fora dos totais por host.','Complete a associação de hospedagem.',[n.id]);
  }
  if(n.kind==='database'){
   if(n.exposure==='public')add('database.public','error','Banco exposto à internet',n.name+' foi declarado público.','Revise o bind e considere acesso por rede privada.',[n.id]);
   if(n.exposure==='unknown')add('database.exposure-unknown','info','Exposição do banco desconhecida','O diagrama não declara a exposição de '+n.name+'.','Registre se o acesso é público ou privado.',[n.id]);
   if(!n.backup.trim())add('database.backup','warning','Banco sem estratégia de backup',n.name+' não possui estratégia declarada.','Registre frequência, retenção e testes de restauração.',[n.id]);
  }
  if(n.critical)add('availability.single','warning','Possível ponto único de falha',n.name+' está marcado como dependência sem redundância declarada.','Revise redundância e plano de recuperação.',[n.id]);
  const hostId=n.kind==='server'?n.id:resolution?.host?.id;
  if(n.ports.length&&!hostId)add('ports.host-unknown','info','Host das portas desconhecido','As portas publicadas de '+n.name+' não podem ser comparadas.','Associe o componente a um host físico.',[n.id]);
  if(hostId)for(const port of n.ports){
   const key=hostId+'/'+port.protocol+'/'+port.port;
   const peers=endpointPorts.get(key)??[];
   const conflict=peers.find(peer=>overlaps(peer.port,port));
   if(conflict)add('ports.conflict','error','Conflito de porta publicada',n.name+' e '+conflict.node.name+' sobrepõem o bind em '+port.port+'/'+port.protocol+'.','Ajuste o endereço ou a porta publicada.',[...new Set([n.id,conflict.node.id])]);
   peers.push({node:n,port});endpointPorts.set(key,peers);
  }
 }
 for(const l of p.links){
  if(!planning.index.has(l.source)||!planning.index.has(l.target))add('reference.missing','error','Referência inexistente','Uma conexão aponta para um componente ausente.','Remova ou recrie a conexão.',[l.source,l.target]);
  else if(l.source===l.target)add('connection.self','error','Conexão inválida','Uma conexão liga o componente a si mesmo.','Escolha um destino diferente.',[l.source]);
 }
 const priority={error:0,warning:1,info:2};
 return findings.sort((a,b)=>priority[a.severity]-priority[b.severity]);
}
