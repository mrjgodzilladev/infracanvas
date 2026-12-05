import {estimateCosts} from './costs.ts';
import {canHost,dimensions,formatResource,label,type Component,type Dimension,type Port,type Project} from './model.ts';

export type Severity='error'|'warning'|'info';
export type Classification='Erro estrutural'|'Risco potencial'|'Aviso'|'Informação'|'Não avaliado';
export type Finding={rule:string; severity:Severity; classification:Classification; title:string; explanation:string; suggestion:string; ids:string[]};
type ResourceResult={capacity:number|null; reserve:number|null; planned:number; missing:number; remaining:number|null; committed:number|null; limit:number|null};

export function resolveHost(node:Component,index:Map<string,Component>):{host:Component|null;invalid:boolean}{
 let current=node, server:Component|null=null;
 const visited=new Set([node.id]);
 while(current.host){
  const parent=index.get(current.host);
  if(!parent||visited.has(current.host)||!canHost(parent.kind)||current.kind==='server'){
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
 const nearestVM=(node:Component)=>{
  if(resolutions.get(node.id)?.invalid)return null;
  for(let parent=node.host?index.get(node.host):undefined;parent;parent=parent.host?index.get(parent.host):undefined){
   if(parent.kind==='vm')return parent.id;
  }
  return null;
 };
 const vmParent=new Map(p.nodes.map(n=>[n.id,nearestVM(n)]));
 const directChildren=new Set(p.nodes.flatMap(n=>n.host?[n.host]:[]));
 const hostRows=(kind:'server'|'vm')=>p.nodes.filter(n=>n.kind===kind).map(host=>{
  const services=p.nodes.filter(n=>kind==='server'?resolutions.get(n.id)?.host?.id===host.id:vmParent.get(n.id)===host.id);
  // Virtual machines reserve resources on the parent. Their children spend that envelope.
  const workloads=services.filter(n=>(kind==='vm'||!vmParent.get(n.id))&&(n.kind!=='container'||!directChildren.has(n.id)));
  const resources=Object.fromEntries(dimensions.map(key=>{
   const demand=(n:Component)=>n.kind==='vm'?n.planned[key]??n.capacity[key]:n.planned[key];
   const planned=workloads.reduce((sum,n)=>sum+(demand(n)??0),0);
   const missing=workloads.filter(n=>demand(n)===null).length;
   const capacity=host.capacity[key],reserve=host.reserve[key];
   const limit=capacity===null?null:capacity*(kind==='server'&&key==='cpu'?p.settings.overcommit:1);
   const total=planned+(reserve??0);
   const complete=reserve!==null&&missing===0;
   const result:ResourceResult={capacity,reserve,planned,missing,limit,
    remaining:capacity===null||!complete?null:capacity-total,
    committed:!complete||!capacity?null:100*total/capacity};
   return [key,result];
  })) as Record<Dimension,ResourceResult>;
  return {host,services,resources};
 });
 const hosts=hostRows('server'), virtualHosts=hostRows('vm');
 const estimates=estimateCosts(p);
 const costs=new Map([...estimates.totals].map(([code,total])=>[code,total.monthly]));
 const consolidated=Object.fromEntries(dimensions.map(key=>{
  const rows=hosts.map(h=>h.resources[key]);
  const completeSum=(field:'capacity'|'reserve'|'remaining')=>rows.every(r=>r[field]!==null)?rows.reduce((sum,r)=>sum+(r[field]??0),0):null;
  const capacity=completeSum('capacity'),remaining=completeSum('remaining');
  return [key,{capacity,reserve:completeSum('reserve'),remaining,planned:rows.reduce((s,r)=>s+r.planned,0),
   missing:rows.reduce((s,r)=>s+r.missing,0),committed:capacity&&remaining!==null?100*(capacity-remaining)/capacity:null}];
 })) as Record<Dimension,Omit<ResourceResult,'limit'>>;
 return {index,resolutions,vmParent,hosts,virtualHosts,costs,consolidated,estimates,unknownCosts:estimates.unknown};
}

function overlaps(a:Port,b:Port):boolean{
 if(a.protocol!==b.protocol||a.port!==b.port)return false;
 if(a.bind===b.bind||a.bind==='*'||b.bind==='*')return true;
 const ipv6=(s:string)=>s.includes(':');
 if(ipv6(a.bind)!==ipv6(b.bind))return false;
 return [a.bind,b.bind].some(bind=>bind==='0.0.0.0'||bind==='::');
}

export function operationalBudget(resource:ResourceResult|Omit<ResourceResult,'limit'>,margin:number){
 const {capacity,reserve,planned,missing}=resource;
 const available=capacity===null||reserve===null?null:Math.max(0,capacity-reserve)*(1-margin/100);
 return {available,headroom:available===null||missing?null:available-planned};
}

export function consolidatedBudget(hosts:ReturnType<typeof plan>['hosts'],key:Dimension,margin:number){
 let available:number|null=0,headroom:number|null=0;
 for(const {resources} of hosts){
  const budget=operationalBudget(resources[key],margin);
  available=available===null||budget.available===null?null:available+budget.available;
  headroom=headroom===null||budget.headroom===null?null:headroom+budget.headroom;
 }
 return {available,headroom};
}

export function analyze(p:Project, planning=plan(p)):Finding[]{
 const findings:Finding[]=[];
 const add=(rule:string,severity:Severity,title:string,explanation:string,suggestion:string,ids:string[])=>{
  const classification:Classification=/^(reference|connection)\.|^hosting\.invalid$|^resource\.negative$/.test(rule)?'Erro estrutural':
   /unknown|^data\./.test(rule)?'Não avaliado':
   /^(availability|database|security|ports\.conflict)\./.test(rule)||rule==='ports.conflict'?'Risco potencial':
   severity==='info'?'Informação':'Aviso';
  findings.push({rule,severity,classification,title,explanation,suggestion,ids});
 };
 for(const [kind,items] of [['componente',p.nodes],['conexão',p.links]] as const){
  const seen=new Set<string>();
  for(const item of items){
   if(seen.has(item.id))add('reference.duplicate','error','Identificador duplicado',kind+' com identificador '+item.id+' repetido.','Atribua um identificador único.',[item.id]);
   seen.add(item.id);
  }
 }
 for(const {host,services} of planning.hosts){
  if(services.length>1)add('availability.shared-host','warning','Serviços compartilham um domínio de falha',
   host.name+' hospeda '+services.length+' componentes. A perda do host afeta as cargas associadas.',
   'Avalie distribuir as cargas críticas entre hosts independentes.',[host.id,...services.map(n=>n.id)]);
 }
 for(const {host,resources} of [...planning.hosts,...planning.virtualHosts])for(const key of dimensions){
  const r=resources[key];
  const known=r.planned+(r.reserve??0);
  if(r.limit!==null&&known>r.limit){
   add('capacity.'+key,'error',label[key]+' acima da capacidade',host.name+' declara '+formatResource(known,key)+' entre demanda e reserva, com limite de '+formatResource(r.limit,key)+'.','Reduza a demanda ou revise capacidade, reserva e política de CPU.',[host.id]);
  }else if((operationalBudget(r,p.settings.margin).headroom??0)<0){
   add('margin.'+key,'warning','Margem de '+label[key]+' reduzida',host.name+' está abaixo da margem configurada.','Revise a reserva de crescimento.',[host.id]);
  }
  if(r.capacity===null||r.reserve===null||r.missing)add('data.'+key,'info','Dados de '+label[key]+' incompletos','Há capacidade, reserva ou demanda desconhecida em '+host.name+'.','Preencha os valores conhecidos no inspetor.',[host.id]);
 }
 const endpointPorts=new Map<string,{node:Component;port:Port}[]>();
 for(const n of p.nodes){
  for(const key of dimensions){
   if([n.capacity[key],n.reserve[key],n.planned[key],n.limits[key]].some(value=>value!==null&&value<0)){
    add('resource.negative','error',label[key]+' negativo',n.name+' declara um recurso negativo.','Use um valor não negativo ou desconhecido.',[n.id]);
   }
   const demand=n.planned[key],limit=n.limits[key];
   if(demand!==null&&limit!==null&&demand>limit){
    add('resource.limit','warning',label[key]+' solicitado acima do limite',n.name+' solicita '+formatResource(demand,key)+' com limite de '+formatResource(limit,key)+'.','Revise a alocação ou o limite declarado.',[n.id]);
   }
  }
  const resolution=planning.resolutions.get(n.id);
  if(resolution?.invalid)add('hosting.invalid','error','Hospedagem inválida','A cadeia contém ciclo, tipo incompatível ou referência ausente.','Vincule o componente a um host válido.',[n.id]);
  if((n.host&&!resolution?.host&&!resolution?.invalid)||(!n.host&&dimensions.some(k=>n.planned[k]!==null)&&n.kind!=='server')){
   add('hosting.unknown','info','Host físico não definido',n.name+' está fora dos totais por host.','Complete a associação de hospedagem.',[n.id]);
  }
  if(n.zone&&(n.id===n.zone||planning.index.get(n.zone)?.kind!=='network'))add('reference.zone','error','Zona de rede inválida',
   n.name+' referencia uma zona ausente ou incompatível.','Selecione uma rede privada do projeto.',[n.id,n.zone]);
  if(n.administrative&&n.exposure==='public')add('security.admin-public','warning','Serviço administrativo declarado público',
   n.name+' está marcado como administrativo e público.','Avalie restringir o acesso administrativo.',[n.id]);
  if(n.kind==='external')add('security.external','info','Serviço externo declarado',n.name+' faz parte do inventário externo.',
   'Documente os limites de confiança e tratamentos de indisponibilidade.',[n.id]);
  if(n.kind==='database'){
   if(n.exposure==='public')add('database.public','error','Banco exposto à internet',n.name+' foi declarado público.','Revise o bind e considere acesso por rede privada.',[n.id]);
   if(n.exposure==='unknown')add('database.exposure-unknown','info','Exposição do banco desconhecida','O diagrama não declara a exposição de '+n.name+'.','Registre se o acesso é público ou privado.',[n.id]);
   if(!n.backup.trim())add('database.backup','warning','Banco sem estratégia de backup',n.name+' não possui estratégia declarada.','Registre frequência, retenção e testes de restauração.',[n.id]);
  }
  if(n.cost?.included&&!n.host)add('cost.included-without-host','warning','Custo incluído sem hospedagem',n.name+' marca o valor como incluído, mas não declara hospedeiro. O custo foi contabilizado.','Associe o hospedeiro ou ajuste a classificação.',[n.id]);
  if(n.critical)add('availability.single','warning','Possível ponto único de falha',n.name+' está marcado como dependência sem redundância declarada.','Revise redundância e plano de recuperação.',[n.id]);
  const hostId=n.kind==='server'||n.kind==='vm'?n.id:planning.vmParent.get(n.id)??resolution?.host?.id;
  if(n.ports.length&&!hostId)add('ports.host-unknown','info','Host das portas desconhecido','As portas publicadas de '+n.name+' não podem ser comparadas.','Associe o componente a um host físico.',[n.id]);
  if(hostId)for(const port of n.ports){
   const key=hostId+'/'+port.protocol+'/'+port.port;
   const peers=endpointPorts.get(key)??[];
   const conflict=peers.find(peer=>overlaps(peer.port,port));
   if(conflict)add('ports.conflict','error','Conflito de porta publicada',n.name+' e '+conflict.node.name+' sobrepõem o bind em '+port.port+'/'+port.protocol+'.','Ajuste o endereço ou a porta publicada.',[...new Set([n.id,conflict.node.id])]);
   peers.push({node:n,port});endpointPorts.set(key,peers);
  }
 }
 const dependents=new Map<string,Set<string>>();
 for(const l of p.links){
  const source=planning.index.get(l.source),target=planning.index.get(l.target);
  if(!source||!target)add('reference.missing','error','Referência inexistente','Uma conexão aponta para um componente ausente.','Remova ou recrie a conexão.',[l.source,l.target]);
  else if(l.source===l.target)add('connection.self','error','Conexão inválida','Uma conexão liga o componente a si mesmo.','Escolha um destino diferente.',[l.source]);
  else{
   if(l.relation==='dependency'){
    const sources=dependents.get(l.target)??new Set<string>();
    sources.add(l.source);dependents.set(l.target,sources);
   }
   if(l.relation==='replication'){
    const a=planning.resolutions.get(l.source)?.host?.id,b=planning.resolutions.get(l.target)?.host?.id;
    if(a&&a===b)add('availability.replication-shared-host','warning','Réplicas no mesmo host',
     source.name+' e '+target.name+' compartilham o hospedeiro físico.','Modele réplicas em domínios independentes.',[l.source,l.target,a]);
   }
   if((l.relation==='communication'||l.relation==='data')&&source.zone&&target.zone&&source.zone!==target.zone&&l.tls!==true){
    add(l.tls===false?'security.cross-zone-clear':'security.cross-zone-unknown',l.tls===false?'warning':'info','Proteção entre zonas não confirmada',
     source.name+' → '+target.name+' cruza as zonas declaradas e '+(l.tls===false?'declara ausência de TLS.':'não declara TLS.'),
     'Revise as fronteiras e documente as proteções aplicáveis.',[l.source,l.target]);
   }
  }
 }
 for(const [id,sources] of dependents)if(sources.size>1){
  add('availability.central-dependency','warning','Dependência operacional compartilhada',
   (planning.index.get(id)?.name??id)+' é destino de '+sources.size+' dependências diretas.',
   'Avalie a redundância e os impactos da indisponibilidade deste componente.',[id,...sources]);
 }
 const priority={error:0,warning:1,info:2};
 return findings.sort((a,b)=>priority[a.severity]-priority[b.severity]);
}
