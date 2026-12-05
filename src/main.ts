import './styles.css';
import './editor/artwork.css';
import {compareProjects} from './domain/comparison.ts';
import {money} from './domain/costs.ts';
import {analyze,consolidatedBudget,operationalBudget,plan,resolveHost} from './domain/analysis.ts';
import {canHost,catalog,component,dimensions,formatResource,label,MAX_BYTES,MAX_LINKS,MAX_NODES,project,relationLabels,toMiB,uid,unit,type Relation,type Component,type Kind,type Point,type Project} from './domain/model.ts';
import {importProject,normalizeBind,parseProject} from './domain/validation.ts';
import {arrow,artwork,bounds,escape as e,HEIGHT,icon,WIDTH,wireGeometry} from './editor/diagram.ts';
import {openStore,readProjects,readSnapshots,writeProject,type Entry} from './persistence/store.ts';
import {History} from './state/history.ts';
import {template,templates} from './templates/index.ts';

function el<T extends HTMLElement=HTMLElement>(id:string){return document.getElementById(id) as T;}
const app=el('app');
app.innerHTML=`
<header class="top">
 <div class="brand"><span class="brand-icon">${icon('network',21)}</span><span>Infra<span>Canvas</span><small>ESTÚDIO DE INFRAESTRUTURA</small></span></div>
 <div class="top-divider"></div><button id="projects" class="project-switch" title="Gerenciar projetos"><span id="project-name"></span> <span aria-hidden="true">⌄</span></button>
 <div class="top-actions"><span id="save" role="status"></span><button id="theme" aria-label="Alternar tema" title="Alternar tema">◐</button><button id="export" class="primary">Exportar <span aria-hidden="true">⌄</span></button></div>
</header>
<main class="workspace">
 <aside class="library" id="library" aria-label="Biblioteca de componentes">
  <div class="panel-head"><span class="eyebrow">BIBLIOTECA</span><button class="quiet mobile" data-close="library" aria-label="Fechar biblioteca">×</button></div>
  <div class="search-wrap"><label for="search" class="sr-only">Buscar componentes</label><span aria-hidden="true">⌕</span><input id="search" placeholder="Buscar componente…"></div>
  <div id="catalog"></div>
  <div class="library-foot"><button id="templates">${icon('box',15)} Templates <span>↗</span></button></div>
 </aside>
 <section class="center" aria-label="Área do diagrama">
  <div class="canvas-bar">
   <span class="canvas-tab"><span aria-hidden="true">◇</span> Diagrama</span>
   <div class="canvas-actions">
    <button id="library-toggle" class="mobile" aria-label="Abrir biblioteca">+ Biblioteca</button>
    <button id="undo" title="Desfazer (Ctrl+Z)" aria-label="Desfazer">↶</button><button id="redo" title="Refazer (Ctrl+Shift+Z)" aria-label="Refazer">↷</button>
    <button id="inventory" title="Componentes e conexões" aria-label="Inventário">${icon('network',15)} <span>Inventário</span></button>
    <button id="inspector-toggle" class="mobile" aria-label="Abrir inspetor">Inspetor</button>
   </div>
  </div>
  <div id="board" class="board" tabindex="0" aria-label="Canvas. Use o inventário para editar por teclado.">
   <svg id="scene" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">${arrow}<g id="world"></g></svg>

   <div id="empty" hidden><h1>Monte sua infraestrutura</h1><p>Adicione componentes pela biblioteca ou comece com um template.</p><button id="empty-templates" class="primary">Abrir templates</button></div>
   <div class="navigation"><button id="pan" aria-label="Modo panorâmica" aria-pressed="false" title="Modo panorâmica">✥</button><button id="out" aria-label="Reduzir zoom">−</button><span id="zoom">100%</span><button id="in" aria-label="Aumentar zoom">+</button><button id="fit" title="Ajustar diagrama" aria-label="Ajustar diagrama">⛶</button></div>
   <button id="minimap" aria-label="Ajustar à visão geral" title="Ajustar à visão geral"></button>
  </div>
  <section class="analysis" aria-label="Análise técnica"><button id="analysis-toggle" class="analysis-toggle" aria-expanded="true"><span>${icon('pulse',18)} <strong>Análise técnica</strong></span><span id="analysis-summary"></span><span id="analysis-chevron" aria-hidden="true">⌄</span></button><div id="findings"></div></section>
 </section>
 <aside class="inspector" id="inspector" aria-label="Inspetor de propriedades">
  <div class="panel-head"><span class="eyebrow">INSPETOR</span><button class="quiet mobile" data-close="inspector" aria-label="Fechar inspetor">×</button></div>
  <div id="properties"></div>
 </aside>
</main>
<footer><span><i></i> LOCAL-FIRST</span><span id="counts"></span><span>InfraCanvas V2</span></footer>
<dialog id="dialog" aria-labelledby="dialog-title"><div class="dialog-title"><h2 id="dialog-title"></h2><button id="close-dialog" aria-label="Fechar">×</button></div><div id="dialog-body"></div></dialog>
<div id="toast" role="status" hidden></div><input type="file" id="import-file" accept=".json,application/json" hidden>`;
const board=el('board'),world=document.getElementById('world') as unknown as SVGGElement;
const dialog=el<HTMLDialogElement>('dialog');
let current=template(0), demo=true, history=new History<Project>();
let selected=new Set<string>(), analysisOpen=true, panMode=false, linkFrom:string|null=null;
let planning=plan(current), findings=analyze(current,planning);
let db:IDBDatabase|undefined;
const entries=new Map<string,Entry>(), revisions=new Map<string,number>();
const pending=new Map<string,Project>(), errors=new Map<string,string>();
const timers=new Map<string,number>();
let queue=Promise.resolve(),toastTimer=0, changingProject=false;
const broadcast=typeof BroadcastChannel==='function'?new BroadcastChannel('infracanvas-projects'):null;
const draftKey='infracanvas-active';
function localGet(key:string){try{return localStorage.getItem(key);}catch{return null;}}
function localSet(key:string,value:string){try{localStorage.setItem(key,value);}catch{/* preferences are optional */}}
function toast(message:string){
 el('toast').textContent=message;el('toast').hidden=false;
 clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>el('toast').hidden=true,5200);
}
function storageStatus(){
 const failure=errors.get(current.id);
 const target=el('save');
 target.textContent=failure?'Falha ao salvar':demo?'Exemplo local':pending.has(current.id)?(timers.has(current.id)?'Alterações pendentes':'Salvando…'):'Salvo localmente';
 target.classList.toggle('failed',Boolean(failure));
 target.title=failure??'Limpar os dados do navegador pode apagar projetos locais. Exporte um backup JSON.';
}
function schedule(p:Project){
 pending.set(p.id,p);
 clearTimeout(timers.get(p.id));
 timers.set(p.id,window.setTimeout(()=>flush(p.id),450));
 storageStatus();
}
function flush(id:string){
 clearTimeout(timers.get(id));timers.delete(id);
 storageStatus();
 queue=queue.then(async()=>{
  const latest=pending.get(id);
  if(!latest)return;
  try{
   if(!db)throw new Error('Armazenamento local indisponível. Exporte um backup JSON.');
   const revision=await writeProject(db,id,revisions.get(id)??0,latest);
   revisions.set(id,revision);entries.set(id,{id,revision,project:latest});
   if(pending.get(id)===latest)pending.delete(id);
   errors.delete(id);broadcast?.postMessage(id);
  }catch(error){const message=error instanceof Error?error.message:'Falha de armazenamento.';errors.set(id,message);toast(message);}
  storageStatus();
 });
 return queue;
}
window.addEventListener('beforeunload',event=>{if(pending.size){event.preventDefault();event.returnValue='';}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)for(const id of pending.keys())void flush(id);});
function adopt(p:Project, isDemo=false){
 cancelGesture();
 current=p;demo=isDemo;selected=new Set();linkFrom=null;history=new History();
 if(!isDemo)localSet(draftKey,p.id);
 render();
}
function commit(next:Project, record=true, updateInspector=true){
 cancelGesture();
 const updated={...next,updatedAt:new Date().toISOString()};
 if(new Blob([JSON.stringify(updated,null,2)]).size>MAX_BYTES){toast('O projeto atingiu o limite de 2 MB. Reduza os textos ou componentes.');return;}
 if(record)history.record(current);
 current=updated;
 if(demo){demo=false;localSet(draftKey,current.id);}
 schedule(current);render(updateInspector);
}
function viewport(x:number,y:number,zoom:number,save=true){
 cancelGesture();
 current={...current,viewport:{x:Math.max(-250000,Math.min(250000,x)),y:Math.max(-250000,Math.min(250000,y)),zoom:Math.max(.01,Math.min(4,zoom))}};
 renderViewport();
 if(save&&!demo)schedule(current);
}
function fit(){
 const b=bounds(current.nodes,34);
 const zoom=Math.max(.01,Math.min(1.15,(board.clientWidth-10)/b.w,(board.clientHeight-55)/b.h));
 viewport((board.clientWidth-b.w*zoom)/2-b.x*zoom,(board.clientHeight-b.h*zoom)/2-b.y*zoom,zoom);
}
function zoomBy(multiplier:number){
 const v=current.viewport,x=board.clientWidth/2,y=board.clientHeight/2,z=Math.max(.01,Math.min(4,v.zoom*multiplier));
 viewport(x-(x-v.x)*z/v.zoom,y-(y-v.y)*z/v.zoom,z);
}
function renderViewport({x,y,zoom}=current.viewport){
 world.setAttribute('transform',`translate(${x} ${y}) scale(${zoom})`);
 el('zoom').textContent=Math.round(zoom*100)+'%';
 board.style.setProperty('--grid',Math.max(8,(current.settings.grid??20)*zoom)+'px');
 board.style.backgroundPosition=`${x}px ${y}px`;
}
function draw(){
 world.innerHTML=artwork(current,selected);
 renderViewport();
 const b=bounds(current.nodes,22);
 el('minimap').innerHTML=`<svg width="100%" height="100%" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" aria-hidden="true">${current.nodes.map(n=>`<rect x="${n.x}" y="${n.y}" width="${WIDTH}" height="${HEIGHT}" rx="7" fill="${selected.has(n.id)?'#70a9ff':'#415983'}"/>`).join('')}</svg>`;
}
function render(updateInspector=true){
 planning=plan(current);findings=analyze(current,planning);
 selected=new Set([...selected].filter(id=>planning.index.has(id)));
 el('project-name').textContent=current.name;
 el('counts').textContent=current.nodes.length+' componentes  ·  '+current.links.length+' conexões';
 el('empty').hidden=current.nodes.length>0;
 el<HTMLButtonElement>('undo').disabled=!history.canUndo;el<HTMLButtonElement>('redo').disabled=!history.canRedo;
 storageStatus();draw();renderAnalysis();if(updateInspector)properties();
}
function renderAnalysis(){
 const errors=findings.filter(f=>f.severity==='error').length,warnings=findings.filter(f=>f.severity==='warning').length;
 el('analysis-summary').innerHTML=`<span class="error">● ${errors} ${errors===1?'erro':'erros'}</span><span class="warning">◆ ${warnings} atenção</span><span class="info">○ ${findings.length-errors-warnings} info</span>`;
 el('analysis-toggle').setAttribute('aria-expanded',String(analysisOpen));el('analysis-chevron').textContent=analysisOpen?'⌄':'⌃';
 el('findings').hidden=!analysisOpen;
 el('findings').innerHTML=findings.length?findings.map((f,i)=>`<button class="finding" data-finding="${i}" title="${e(f.suggestion)}"><span class="severity ${f.severity}">${f.classification}</span><span><strong>${e(f.title)}</strong><small>${e(f.explanation)}</small></span><span class="locate" aria-hidden="true">⌖</span></button>`).join('')
  :'<p class="muted analysis-empty">Nenhum achado pelas regras atuais.</p>';
}
function catalogView(){
 const query=el<HTMLInputElement>('search').value.toLocaleLowerCase('pt-BR');
 const categories=['Infraestrutura','Rede','Aplicação','Outros'];
 el('catalog').innerHTML=categories.map(category=>{
  const items=Object.entries(catalog).filter(([,v])=>v[1]===category&&v[0].toLocaleLowerCase('pt-BR').includes(query));
  return items.length?`<section><h2>${category}</h2>${items.map(([kind,[name,,symbol]])=>`<button draggable="true" data-kind="${kind}">${icon(symbol)}<span>${name}</span><small aria-hidden="true">+</small></button>`).join('')}</section>`:'';
 }).join('')||'<p class="muted">Nenhum componente encontrado.</p>';
}
function section(title:string,html:string,open=true){return `<details ${open?'open':''}><summary>${title}</summary><div class="fields">${html}</div></details>`;}
function field(name:string,title:string,value:string|number|null,attrs=''){
 return `<label>${title}<input name="${name}" value="${e(String(value??''))}" ${attrs}></label>`;
}
const textAttrs='maxlength="160"';
function snapPosition(value:number){
 const grid=current.settings.grid??20;
 return Math.max(-50000,Math.min(50000,current.settings.snap?Math.round(value/grid)*grid:Math.round(value)));
}
const option=(value:string,title:string,selectedValue:string)=>`<option value="${e(value)}" ${value===selectedValue?'selected':''}>${e(title)}</option>`;
function nodeSelect(name:string,title:string,nodes:Component[],value='',placeholder='Selecione…'){
 return `<label>${title}<select name="${name}">${option('',placeholder,value)}${nodes.map(n=>option(n.id,n.name,value)).join('')}</select></label>`;
}
function resourceRows(row:ReturnType<typeof plan>['consolidated'],consolidated=false){return dimensions.map(k=>{
  const r=row[k],percent=r.committed, level=percent===null?'':percent>100?' error':percent>100-current.settings.margin?' warning':'';
  const percentage=percent===null?'—':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(percent)+'%';
  const budget=consolidated?consolidatedBudget(planning.hosts,k,current.settings.margin):operationalBudget(r,current.settings.margin);
  return `<div class="resource"><div><strong>${label[k]}</strong><span class="${level}">${percentage}</span></div><meter aria-label="${label[k]} comprometido" min="0" max="100" value="${Math.max(0,Math.min(percent??0,100))}" class="${level}"></meter><small>${r.missing?'≥ ':''}${formatResource(r.planned,k)} planejado · ${formatResource(r.capacity,k)} total</small><small>SO ${formatResource(r.reserve,k)} · saldo ${formatResource(r.remaining,k)}</small><small>Planejável ${formatResource(budget.available,k)} · margem ${formatResource(budget.headroom,k)}</small></div>`;
 }).join('');}
function properties(){
 const target=el('properties'),previous=target.scrollTop;
 const n=current.nodes.find(n=>selected.has(n.id));

 if(!n||selected.size>1){
  target.innerHTML=`<div class="inspect-heading"><span class="inspect-icon">${icon('network',20)}</span><div><h2>${selected.size>1?selected.size+' selecionados':'Visão do projeto'}</h2><small>Planejamento de infraestrutura</small></div></div>
  ${selected.size>1?'<div class="fields row"><button id="align-x">Alinhar à esquerda</button><button id="align-y">Alinhar ao topo</button><button id="duplicate-node">Duplicar seleção</button><button id="delete-node">Excluir seleção</button></div>':''}
  ${section('Capacidade consolidada',planning.hosts.length?resourceRows(planning.consolidated,true):'<p class="muted">Adicione um servidor para planejar capacidade.</p>')}
  ${section('Estimativas de custos',`<div class="costs">${[...planning.estimates.totals].map(([code,total])=>`<strong>${e(money(total.monthly,code))} / mês</strong><small>${e(money(total.annual,code))} / ano · ${e(money(total.initial,code))} inicial</small>`).join('')||'Sem custo informado'}<small>${planning.unknownCosts} com custo desconhecido</small></div>`)}
  ${section('Configurações',field('margin','Reserva operacional (%)',current.settings.margin,'type="number" min="0" max="100"')+field('overcommit','Overcommit de CPU (×)',current.settings.overcommit,'type="number" min="1" max="20" step="0.1"')+field('grid','Passo da grade',current.settings.grid??20,'type="number" min="5" max="100" required')+`<label class="check"><input name="snap" type="checkbox" ${current.settings.snap?'checked':''}> Ajustar à grade</label>`,false)}
  <p class="caveat">Valores planejados. O InfraCanvas não substitui auditorias, testes de carga ou medições reais.</p>`;
 }else{
  const [type,,symbol]=catalog[n.kind];
  const host=[...planning.hosts,...planning.virtualHosts].find(h=>h.host.id===n.id);
  const nodeResources=(set:'capacity'|'reserve'|'planned'|'limits')=>dimensions.map(k=>field(set+'.'+k,label[k]+' ('+unit[k]+')',n[set][k],'type="number" min="0" max="1000000000000" step="1" placeholder="Desconhecido"')).join('');
  const candidates=current.nodes.filter(s=>s.id!==n.id&&canHost(s.kind));
  const detailNames:Partial<Record<Kind,string>>={server:'Sistema operacional ou perfil',container:'Imagem ou runtime',database:'Engine ou versão',proxy:'Software ou entrada TLS',dns:'Zona DNS',network:'Segmento ou CIDR',backup:'Frequência e retenção',storage:'Volume ou tipo',monitoring:'Coletor ou sinais',backend:'Runtime ou serviço',frontend:'Tecnologia ou aplicação'};
  target.innerHTML=`<div class="inspect-heading"><span class="inspect-icon">${icon(symbol,20)}</span><div><h2>${e(n.name)}</h2><small>${type}</small></div></div>
  ${section('Identificação',field('name','Nome',n.name,textAttrs)+field('detail',detailNames[n.kind]??'Descrição',n.detail,'maxlength="4000"')+field('group','Grupo visual',n.group,'maxlength="80"'))}
  ${host?section('Capacidade do host',nodeResources('capacity'))+section('Reserva do sistema',nodeResources('reserve'),false)+section('Planejamento do host',host?'<div class="fields" data-host-overview>'+resourceRows(host.resources)+'</div>':'',false):''}
  ${n.kind!=='server'?section('Hospedagem',nodeSelect('host','Host / container',candidates,n.host??'','Sem hospedagem'))+section('Demanda planejada',nodeResources('planned'))+section('Limites declarados',nodeResources('limits'),false):''}
  ${section('Rede e disponibilidade',`${nodeSelect('zone','Zona de rede',current.nodes.filter(item=>item.kind==='network'&&item.id!==n.id),n.zone??'','Sem zona declarada')}<label class="check"><input name="administrative" type="checkbox" ${n.administrative?'checked':''}> Serviço administrativo</label><label>Exposição<select name="exposure">${option('unknown','Desconhecida',n.exposure)}${option('private','Privada',n.exposure)}${option('public','Pública',n.exposure)}</select></label>
  ${n.kind==='database'?field('backup','Estratégia de backup',n.backup,'maxlength="400"'):''}
  <label>Portas publicadas<textarea name="ports" rows="3" maxlength="6000" placeholder="tcp 0.0.0.0 443">${e(n.ports.map(p=>p.protocol+' '+p.bind+' '+p.port).join('\n'))}</textarea><small>Uma por linha · protocolo, endereço, porta</small></label>
  <label class="check"><input name="critical" type="checkbox" ${n.critical?'checked':''}> Dependência sem redundância</label>`,n.kind==='database')}
  ${section('Custo declarado',field('cost','Valor em centésimos',n.cost?.minor??null,'type="number" min="0" max="1000000000000" placeholder="Desconhecido"')+field('currency','Moeda ISO',n.cost?.currency??'BRL','maxlength="3"')+
  (n.cost?`<label>Periodicidade<select name="cost.period">${option('month','Mensal',n.cost.period??'month')}${option('year','Anual',n.cost.period??'month')}${option('once','Única',n.cost.period??'month')}</select></label>
  ${field('cost.quantity','Quantidade',n.cost.quantity??1,'type="number" min="1" max="100" required')}
  ${field('cost.reference','Data de referência',n.cost.reference??'','type="date"')}
  ${field('cost.notes','Observações',n.cost.notes??'','maxlength="400"')}
  <label class="check"><input type="checkbox" name="cost.included" ${n.cost.included?'checked':''}> Incluído no valor do hospedeiro</label>`:''),false)}
  ${section('Conversão para MiB',`<form id="resource-convert" class="fields">
   <label>Campo<select name="resource">${(host?['capacity','reserve',...(n.kind==='vm'?['planned','limits']:[])]:['planned','limits']).flatMap(bucket=>['ram','disk'].map(key=>option(bucket+'.'+key,({capacity:'Capacidade',reserve:'Reserva',planned:'Demanda',limits:'Limite'} as Record<string,string>)[bucket]+' · '+label[key as 'ram'|'disk'],''))).join('')}</select></label>
   ${field('amount','Valor',null,'type="number" min="0" step="any" required')}
   <label>Unidade<select name="unit">${['MB','GB','MiB','GiB'].map(unit=>option(unit,unit,'GiB')).join('')}</select></label>
   <button>Aplicar valor convertido</button></form>`,false)}
  ${section('Posição',field('x','X',n.x,'type="number" min="-50000" max="50000"')+field('y','Y',n.y,'type="number" min="-50000" max="50000"'),false)}
  <div class="fields node-actions"><button id="connect-node">Conectar…</button><button id="duplicate-node">Duplicar</button><button id="delete-node" class="danger">Excluir componente</button></div>`;
 }
 target.scrollTop=previous;
}
function choose(id:string,focus=false,extend=false){
 cancelGesture();
 if(!extend)selected.clear();
 if(extend&&selected.has(id))selected.delete(id);else selected.add(id);
 if(focus){
  const n=current.nodes.find(n=>n.id===id);
  if(n){
   const z=Math.max(.75,current.viewport.zoom);
   viewport(board.clientWidth/2-(n.x+WIDTH/2)*z,board.clientHeight/2-(n.y+HEIGHT/2)*z,z);
  }
 }
 draw();properties();
 if(focus&&matchMedia('(max-width: 850px)').matches)el('inspector').classList.add('drawer-open');
}
function addNode(kind:Kind,at?:Point){
 if(current.nodes.length>=MAX_NODES)return toast('Limite de componentes atingido.');
 const v=current.viewport;
 const point=at??{x:(board.clientWidth/2-v.x)/v.zoom-WIDTH/2,y:(board.clientHeight/2-v.y)/v.zoom-HEIGHT/2};
 const n=component(kind,{x:snapPosition(point.x),y:snapPosition(point.y)});
 selected=new Set([n.id]);commit({...current,nodes:[...current.nodes,n]});
 el('library').classList.remove('drawer-open');
}
function duplicateNodes(){
 const source=current.nodes.filter(n=>selected.has(n.id));
 if(!source.length)return;
 if(current.nodes.length+source.length>MAX_NODES)return toast('Limite de componentes atingido.');
 const ids=new Map(source.map(n=>[n.id,uid()]));
 const nodes=source.map(n=>({...n,id:ids.get(n.id)!,name:(n.name+' (cópia)').slice(0,160),x:Math.min(n.x+40,50000),y:Math.min(n.y+40,50000),host:n.host?(ids.get(n.host)??n.host):null,...(n.zone?{zone:ids.get(n.zone)??n.zone}:{})}));
 const links=current.links.filter(l=>ids.has(l.source)&&ids.has(l.target)).map(l=>({...l,id:uid(),source:ids.get(l.source)!,target:ids.get(l.target)!}));
 if(current.links.length+links.length>MAX_LINKS)return toast('Limite de conexões atingido.');
 selected=new Set(nodes.map(n=>n.id));commit({...current,nodes:[...current.nodes,...nodes],links:[...current.links,...links]});
}
function deleteNodes(){
 if(!selected.size)return;
 commit({...current,nodes:current.nodes.filter(n=>!selected.has(n.id)).map(n=>{
   const next={...n};
   if(n.host&&selected.has(n.host))next.host=null;
   if(n.zone&&selected.has(n.zone))delete next.zone;
   return next;
  }),
  links:current.links.filter(l=>!selected.has(l.source)&&!selected.has(l.target))});
}
function undo(redo=false){
 const next=redo?history.redo(current):history.undo(current);
 if(next)commit({...next,viewport:current.viewport},false);
}
function connect(source:string,target:string,label:string,relation?:Relation,tls?:boolean){
 if(!source||!target||source===target)return toast('Escolha componentes diferentes.');
 if(current.links.length>=MAX_LINKS)return toast('Limite de conexões atingido.');
 commit({...current,links:[...current.links,{id:uid(),source,target,label,...(relation?{relation}:{}),...(tls===undefined?{}:{tls})}]});
 if(dialog.open)dialog.close();
 toast('Conexão criada.');
}
function show(title:string,body:string){
 cancelGesture();
 el('dialog-title').textContent=title;el('dialog-body').innerHTML=body;
 if(!dialog.open)dialog.showModal();
}
function connectDialog(){
 show('Conectar componentes',`<form id="link-form" class="fields">${nodeSelect('source','Origem',current.nodes,[...selected][0])}${nodeSelect('target','Destino',current.nodes)}${field('label','Rótulo','',textAttrs)}<label>Relação<select name="relation">${option('','Sem semântica declarada','')}${Object.entries(relationLabels).map(([value,label])=>option(value,label,'')).join('')}</select></label><label>TLS<select name="tls">${option('','Desconhecido','')}${option('yes','Declarado','')}${option('no','Ausente','')}</select></label><button class="primary">Criar conexão</button></form>`);
}
function inventory(){
 show('Inventário',`<div class="fields"><button id="new-link" class="primary" ${current.nodes.length<2?'disabled':''}>Criar conexão…</button></div>
 ${section('Componentes',current.nodes.map(n=>`<button class="dialog-row" data-locate="${e(n.id)}">${icon(catalog[n.kind][2],16)} <span>${e(n.name)}</span><small>${catalog[n.kind][0]}</small></button>`).join('')||'<p class="muted">Adicione componentes pela biblioteca.</p>')}
 ${section('Conexões',current.links.map(l=>`<div class="dialog-row link-row"><span>${e(planning.index.get(l.source)?.name??'')} → ${e(planning.index.get(l.target)?.name??'')}</span><input aria-label="Rótulo da conexão" maxlength="160" data-link-label="${e(l.id)}" value="${e(l.label)}"><select data-link-relation="${e(l.id)}" aria-label="Relação">${option('','Sem tipo',l.relation??'')}${Object.entries(relationLabels).map(([key,title])=>option(key,title,l.relation??'')).join('')}</select><select data-link-tls="${e(l.id)}" aria-label="TLS">${['','yes','no'].map((key,i)=>option(key,['TLS desconhecido','TLS declarado','TLS ausente'][i],l.tls===undefined?'':l.tls?'yes':'no')).join('')}</select><button data-unlink="${e(l.id)}" aria-label="Remover conexão">×</button></div>`).join('')||'<p class="muted">Nenhuma conexão registrada.</p>')}`);
}
function templateDialog(){
 show('Templates',`<div class="fields">${templates.map((t,i)=>`<button class="template-row" data-template="${i}"><strong>${e(t.name)}</strong><small>${e(t.description)}</small></button>`).join('')}</div>`);
}
async function refresh(){
 if(!db)return;
 const result=await readProjects(db);
 entries.clear();
 for(const row of result.entries)entries.set(row.id,row);
 if(result.corrupt.length){
  toast(result.corrupt.length+' registro(s) ilegível(is). Os originais foram preservados.');
  recovery=result.corrupt;
 }
}
let recovery:unknown[]=[];
async function projectsDialog(){
 try{await refresh();}catch{toast('Falha ao ler projetos locais.');}
 const items=[...entries.values()].map(r=>pending.get(r.id)??r.project);
 for(const p of pending.values())if(!items.some(item=>item.id===p.id))items.push(p);
 show('Projetos locais',`<div class="fields">
 <div class="row"><button class="primary" id="new-project">Novo projeto</button><button id="import">Importar JSON</button><button id="open-templates">Templates</button></div>
 <label>Buscar projetos<input id="project-search" type="search" maxlength="160"></label>
 <div id="project-results">${items.sort((a,b)=>Number(Boolean(a.archived))-Number(Boolean(b.archived))||a.name.localeCompare(b.name,'pt-BR')).map(p=>`<button class="dialog-row" data-project="${e(p.id)}" data-search="${e(p.name+' '+p.description)}"><span>${e(p.name)}</span><small>${p.archived?'Arquivado · ':''}${p.nodes.length} componentes</small></button>`).join('')||'<p class="muted">Nenhum projeto salvo.</p>'}</div>
 <div class="row"><button id="edit-project">Editar atual</button><button id="copy-project">Duplicar atual</button><button id="compare-project">Comparar cenários</button>${demo?'':'<button id="archive-project">Alternar arquivamento</button><button id="project-revisions">Revisões</button><button id="delete-project" class="danger">Excluir atual…</button>'}</div>
 ${recovery.length?'<button id="recovery">Exportar registros ilegíveis</button>':''}
 <p class="muted">Limpar os dados do navegador pode apagar os projetos. Exporte backups JSON periódicos.</p></div>`);
}
async function transition(load:()=>void){
 if(changingProject)return;
 changingProject=true;
 try{
  if(pending.has(current.id))await flush(current.id);
  if(dialog.open)dialog.close();
  load();
 }finally{changingProject=false;}
}
function create(p:Project,adjust=true){
 void transition(()=>{adopt(p);if(adjust)fit();schedule(current);});
}
function editProject(){
 show('Editar projeto',`<form id="project-form" class="fields">${field('name','Nome do projeto',current.name,textAttrs+' required')}<label>Descrição<textarea name="description" maxlength="4000" rows="4">${e(current.description)}</textarea></label><button class="primary">Salvar projeto</button></form>`);
}
async function showRevisions(){
 if(!db)return toast('Armazenamento indisponível.');
 const id=current.id, rows=await readSnapshots(db,id);
 if(current.id!==id)return;
 show('Revisões do projeto',`<div class="fields"><button id="save-revision">Salvar revisão atual</button>
 ${rows.map(row=>`<button class="dialog-row" data-restore="${e(row.id)}">Restaurar ${e(new Date(row.date).toLocaleString('pt-BR'))}</button>`).join('')||'<p class="muted">Nenhuma revisão salva.</p>'}
 <small>Até 20 revisões e 8 MB por projeto.</small></div>`);
}
async function saveRevision(snapshotId?:string){
 if(!db||demo||changingProject)return;
 const database=db,id=current.id;
 changingProject=true;
 // Prevent edits while the confirmation is being committed.
 if(dialog.open)dialog.inert=true;
 try{
  await flush(id);
  if(pending.has(id))throw new Error(errors.get(id)??'Salve as alterações pendentes antes de continuar.');
  let next=current;
  if(snapshotId){
   const snapshot=(await readSnapshots(database,id)).find(row=>row.id===snapshotId);
   if(!snapshot)throw new Error('A revisão solicitada não está disponível.');
   next={...parseProject(snapshot.project),id,updatedAt:new Date().toISOString()};
  }
  const revision=await writeProject(database,id,revisions.get(id)??0,next,true);
  revisions.set(id,revision);entries.set(id,{id,revision,project:next});
  if(snapshotId)adopt(next);
  broadcast?.postMessage(id);
  await showRevisions();
  toast(snapshotId?'Revisão restaurada. A versão anterior foi preservada.':'Revisão salva.');
 }catch(error){toast(error instanceof Error?error.message:'Não foi possível salvar a revisão.');}
 finally{dialog.inert=false;changingProject=false;}
}
function compareDialog(){
 const options=[...entries.values()].filter(row=>row.id!==current.id);
 show('Comparar cenários',options.length?`<form id="compare-form" class="fields"><label>Cenário de comparação<select name="candidate">${options.map(({project:p})=>option(p.id,p.name,'')).join('')}</select></label><button class="primary">Comparar</button></form>`:'<p class="muted">Salve ou duplique um projeto para comparar.</p>');
}
function showComparison(id:string){
 const candidate=pending.get(id)??entries.get(id)?.project;
 if(!candidate)return;
 const comparison=compareProjects(current,candidate);
 const summarize=(p:Project,summary:typeof comparison.base)=>{
  const {planning,findings}=summary;
  return section(e(p.name),`<p>${planning.hosts.length} hosts · ${p.nodes.length} componentes · ${p.links.length} conexões · ${findings.length} achados</p>
    ${dimensions.map(k=>{
     const r=planning.consolidated[k],budget=consolidatedBudget(planning.hosts,k,p.settings.margin);
     return `<p>${label[k]} · ${formatResource(r.capacity,k)} total · ${formatResource(r.planned,k)} alocado · ${formatResource(budget.headroom,k)} margem</p>`;
    }).join('')}
    ${[...planning.estimates.totals].map(([code,cost])=>`<p>${e(money(cost.monthly,code))} / mês · ${e(money(cost.initial,code))} inicial</p>`).join('')||'<p>Sem custos declarados.</p>'}
    ${findings.map(f=>`<p>${e(f.rule)} · ${e(f.title)} — ${e(f.explanation)}</p>`).join('')}`);
 };
 const labels={added:'Adicionados',removed:'Removidos',modified:'Modificados'} as const;
 const lists=(Object.keys(labels) as (keyof typeof labels)[]).map(key=>
  section(labels[key],`<p>${comparison.nodes[key].map(n=>e(n.name)).join(', ')||'Sem componentes'}</p>
  <p>${comparison.links[key].map(l=>e(l.label||l.id)).join(', ')||'Sem conexões'}</p>`,false)).join('');
 show('Comparação de cenários',`<p class="muted">${comparison.related?'Projetos com linhagem em comum.':'Projetos independentes. Os elementos são comparados pelo identificador.'}</p>
 ${summarize(current,comparison.base)}${summarize(candidate,comparison.candidate)}${lists}`);
}
function openExport(){
 show('Exportar projeto',`<div class="fields">${[['json','JSON editável','Backup completo do projeto'],['svg','SVG','Imagem vetorial do diagrama'],['png','PNG','Imagem raster do diagrama'],['md','Markdown','Inventário, capacidade e análise']].map(([type,name,desc])=>`<button class="template-row" data-export="${type}"><strong>${name}</strong><small>${desc}</small></button>`).join('')}</div>`);
}
function theme(value:string){
 if(!['auto','dark','light'].includes(value))value='dark';
 document.documentElement.dataset.theme=value;localSet('infracanvas-theme',value);
 el('theme').title='Tema: '+({dark:'escuro',light:'claro',auto:'automático'}[value]??'escuro');
 el('theme').setAttribute('aria-label',el('theme').title+' · alternar');
}
theme(localGet('infracanvas-theme')??'dark');

app.addEventListener('click',async event=>{
 const target=(event.target as Element).closest<HTMLElement>('button');
 if(!target)return;
 const data=target.dataset;
 if(data.close){el(data.close).classList.remove('drawer-open');return;}
 if(data.kind){addNode(data.kind as Kind);return;}
 if(data.template!==undefined){create(template(Number(data.template)));return;}
 if(data.locate){dialog.close();choose(data.locate,true);return;}
 if(data.finding!==undefined){
  const f=findings[Number(data.finding)],id=f.ids.find(id=>planning.index.has(id));
  if(id)choose(id,true);toast(f.suggestion);return;
 }
 if(data.project){
  await transition(()=>{
   const row=entries.get(data.project!);
   const unsaved=pending.get(data.project!);
   if(row&&!unsaved)revisions.set(row.id,row.revision);
   const p=unsaved??row?.project;if(p)adopt(p);
  });return;
 }
 if(data.restore){
  show('Restaurar revisão',`<div class="fields"><p>A arquitetura atual será salva como revisão de recuperação.</p><div class="row"><button id="project-revisions">Cancelar</button><button class="primary" data-confirm-restore="${e(data.restore)}">Confirmar restauração</button></div></div>`);
  return;
 }
 if(data.confirmRestore){await saveRevision(data.confirmRestore);return;}
 if(data.unlink){commit({...current,links:current.links.filter(l=>l.id!==data.unlink)});inventory();return;}
 if(data.export){
  target.setAttribute('disabled','');
  try{await (await import('./import-export/export.ts')).exportProject(current,data.export);toast('Exportação preparada.');}
  catch(error){toast(error instanceof Error?error.message:'Falha na exportação.');}
  finally{target.removeAttribute('disabled');}
  return;
 }
 switch(target.id){
  case 'projects':await projectsDialog();break;
  case 'templates':case 'empty-templates':case 'open-templates':templateDialog();break;
  case 'export':openExport();break;
  case 'close-dialog':dialog.close();break;
  case 'new-project':create(project());break;
  case 'edit-project':editProject();break;
  case 'compare-project':compareDialog();break;
  case 'archive-project':commit({...current,archived:!current.archived});await projectsDialog();break;
  case 'project-revisions':try{await showRevisions();}catch{toast('Não foi possível ler as revisões.');}break;
  case 'save-revision':await saveRevision();break;
  case 'copy-project':{
   const p=project((current.name+' (cópia)').slice(0,160));
   create({...current,id:p.id,name:p.name,lineage:current.lineage??current.id,archived:false,createdAt:p.createdAt,updatedAt:p.updatedAt},false);break;
  }
  case 'delete-project':
   show('Excluir projeto',`<div class="fields"><p>Excluir “${e(current.name)}” do navegador?</p><div class="row"><button id="close-delete">Cancelar</button><button id="confirm-delete" class="danger">Excluir projeto</button></div></div>`);break;
  case 'close-delete':await projectsDialog();break;
  case 'confirm-delete':{
   if(changingProject)break;
   const id=current.id;changingProject=true;
   try{
    await flush(id);
    if(!db)throw new Error('Armazenamento indisponível.');
    await writeProject(db,id,revisions.get(id)??0,null);
    entries.delete(id); revisions.delete(id);pending.delete(id);errors.delete(id);
    localSet(draftKey,'');broadcast?.postMessage(id);dialog.close();adopt(project(),true);fit();
   }catch(error){toast(error instanceof Error?error.message:'Não foi possível excluir.');}
   finally{changingProject=false;}break;
  }
  case 'recovery':(await import('./import-export/export.ts')).download(new Blob([JSON.stringify(recovery)],{type:'application/json'}),'infracanvas-recuperacao.json');break;
  case 'import':el<HTMLInputElement>('import-file').click();break;
  case 'undo':undo();break;case 'redo':undo(true);break;
  case 'fit':case 'minimap':fit();break;
  case 'out':zoomBy(1/1.2);break;case 'in':zoomBy(1.2);break;
  case 'pan':cancelGesture();panMode=!panMode;target.setAttribute('aria-pressed',String(panMode));board.classList.toggle('panning',panMode);break;
  case 'inventory':inventory();break;
  case 'new-link':case 'connect-node':connectDialog();break;
  case 'align-x':case 'align-y':{
   const axis=target.id==='align-x'?'x':'y';
   const group=current.nodes.filter(n=>selected.has(n.id));
   if(group.length<2)break;
   const position=Math.min(...group.map(n=>n[axis]));
   if(group.some(n=>n[axis]!==position))commit({...current,nodes:current.nodes.map(n=>selected.has(n.id)?{...n,[axis]:position}:n)});
   break;
  }
  case 'duplicate-node':duplicateNodes();break;
  case 'delete-node':deleteNodes();break;
  case 'library-toggle':el('inspector').classList.remove('drawer-open');el('library').classList.toggle('drawer-open');break;
  case 'inspector-toggle':el('library').classList.remove('drawer-open');el('inspector').classList.toggle('drawer-open');break;
  case 'analysis-toggle':analysisOpen=!analysisOpen;renderAnalysis();break;
  case 'theme':theme({dark:'light',light:'auto',auto:'dark'}[document.documentElement.dataset.theme??'dark']??'dark');break;
 }
});
app.addEventListener('submit',event=>{
 event.preventDefault();
 const form=event.target as HTMLFormElement, data=new FormData(form);
 const get=(key:string)=>String(data.get(key)??'').trim();
 if(form.id==='resource-convert'){
  try{
   const input=el('properties').querySelector<HTMLInputElement>('input[name="'+CSS.escape(get('resource'))+'"]');
   if(input){
    input.value=String(toMiB(Number(get('amount')),get('unit') as 'MB'|'GB'|'MiB'|'GiB'));
    input.dispatchEvent(new Event('change',{bubbles:true}));
    toast('Valor convertido para '+input.value+' MiB.');
   }
  }catch(error){toast(error instanceof Error?error.message:'Conversão inválida.');}
 }
 if(form.id==='compare-form')showComparison(get('candidate'));
 if(form.id==='link-form')connect(get('source'),get('target'),get('label'),(get('relation')||undefined) as Relation|undefined,get('tls')?get('tls')==='yes':undefined);
 if(form.id==='project-form'&&get('name')){dialog.close();commit({...current,name:get('name'),description:get('description')});}
});
el<HTMLInputElement>('import-file').addEventListener('change',async event=>{
 const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';
 if(!file)return;
 try{
  const p=await importProject(file), fresh=project();
  create({...p,id:fresh.id},false);toast('Projeto importado como cópia.');
 }catch(error){toast(error instanceof Error?error.message:'Não foi possível importar.');}
});
el('search').addEventListener('input',catalogView);
el('catalog').addEventListener('dragstart',event=>{
 const target=(event.target as Element).closest<HTMLElement>('[data-kind]');
 if(target?.dataset.kind)event.dataTransfer?.setData('application/x-infracanvas-kind',target.dataset.kind);
});
board.addEventListener('dragover',ev=>{if(ev.dataTransfer?.types.includes('application/x-infracanvas-kind'))ev.preventDefault();});
board.addEventListener('drop',ev=>{
 const kind=ev.dataTransfer?.getData('application/x-infracanvas-kind');
 if(!kind||!Object.hasOwn(catalog,kind))return;
 ev.preventDefault();
 const b=board.getBoundingClientRect(),v=current.viewport;
 addNode(kind as Kind,{x:(ev.clientX-b.left-v.x)/v.zoom-WIDTH/2,y:(ev.clientY-b.top-v.y)/v.zoom-HEIGHT/2});
});
el('dialog-body').addEventListener('input',event=>{
 const input=event.target as HTMLInputElement;
 if(input.id!=='project-search')return;
 const query=input.value.trim().toLocaleLowerCase('pt-BR');
 for(const row of el('project-results').querySelectorAll<HTMLElement>('[data-search]')){
  row.hidden=!row.dataset.search!.toLocaleLowerCase('pt-BR').includes(query);
 }
});
el('dialog-body').addEventListener('change',event=>{
 const input=event.target as HTMLInputElement;
 if(input.dataset.linkRelation||input.dataset.linkTls){
  const id=input.dataset.linkRelation??input.dataset.linkTls;
  commit({...current,links:current.links.map(l=>{
   if(l.id!==id)return l;
   const link={...l};
   if(input.dataset.linkRelation){
    if(input.value&&Object.hasOwn(relationLabels,input.value))link.relation=input.value as Relation;
    else delete link.relation;
   }else if(input.value)link.tls=input.value==='yes';
   else delete link.tls;
   return link;
  })});
 }
 if(input.dataset.linkLabel)commit({...current,links:current.links.map(l=>l.id===input.dataset.linkLabel?{...l,label:input.value}:l)});
});
el('properties').addEventListener('change',event=>{
 const input=event.target as HTMLInputElement;
 if(!input.name||!input.validity.valid){toast('Revise o valor informado.');return;}
 const {name,value}=input;
 const n=current.nodes.find(n=>selected.has(n.id));
 function persist(next:Project){
  commit(next,true,false);
  const heading=el('properties').querySelector('h2');
  const updated=next.nodes.find(node=>node.id===n?.id);
  if(heading&&updated)heading.textContent=updated.name;
  if(updated&&name==='name')input.value=updated.name;
  if(updated&&name==='currency')input.value=updated.cost?.currency??'BRL';
  const overview=el('properties').querySelector('[data-host-overview]');
  const host=[...planning.hosts,...planning.virtualHosts].find(row=>row.host.id===updated?.id);
  if(overview&&host)overview.innerHTML=resourceRows(host.resources);
 }
 try{
  if(!n||selected.size!==1){
   const settings={...current.settings};
   if(name==='snap')settings.snap=input.checked;
   if((name==='margin'||name==='overcommit'||name==='grid')&&value!=='')settings[name]=Number(value);
   persist({...current,settings});return;
  }
  const patch:Component={...n};
  if(name==='name')patch.name=value.trim()||catalog[n.kind][0];
  if(name==='detail'||name==='group'||name==='backup')patch[name]=value;
  if(name==='x'||name==='y')patch[name]=value===''?n[name]:Number(value);
  if(name==='critical')patch.critical=input.checked;
  if(name==='zone'){if(value)patch.zone=value;else delete patch.zone;}
  if(name==='administrative')patch.administrative=input.checked;
  if(name==='exposure')patch.exposure=value as Component['exposure'];
  if(name==='host'){
   patch.host=value||null;
   const index=new Map(planning.index);index.set(n.id,patch);
   if(resolveHost(patch,index).invalid)throw new Error('A associação criaria um ciclo ou host incompatível.');
  }
  if(name==='cost')patch.cost=value===''?null:{...n.cost,minor:Number(value),currency:n.cost?.currency??'BRL'};
  if(n.cost){
   if(name==='cost.period')patch.cost={...n.cost,period:value as NonNullable<Component['cost']>['period']};
   if(name==='cost.quantity')patch.cost={...n.cost,quantity:Number(value)};
   if(name==='cost.reference')patch.cost={...n.cost,reference:value};
   if(name==='cost.notes')patch.cost={...n.cost,notes:value};
   if(name==='cost.included')patch.cost={...n.cost,included:input.checked};
  }
  if(name==='currency'){
   if(!/^[A-Z]{3}$/.test(value.toUpperCase()))throw new Error('Informe um código de moeda com três letras.');
   if(!n.cost)throw new Error('Informe o custo antes de alterar a moeda.');
   patch.cost={...n.cost,currency:value.toUpperCase()};
  }
  if(name==='ports'){
   patch.ports=value.trim()?value.trim().split('\n').map(line=>{
    const [protocol,bind,port,...rest]=line.trim().split(/\s+/);
    if((protocol!=='tcp'&&protocol!=='udp')||!bind||!/^\d+$/.test(port??'')||Number(port)<1||Number(port)>65535||rest.length)throw new Error('Use protocolo, IP de bind e porta de 1 a 65535.');
    return {protocol,bind:normalizeBind(bind),port:Number(port)};
   }):[];
   if(patch.ports.length>64)throw new Error('Limite de 64 portas por componente.');
  }
  const [bucket,dimension]=name.split('.');
  if(['capacity','reserve','planned','limits'].includes(bucket)&&dimensions.includes(dimension as typeof dimensions[number])){
   const key=bucket as 'capacity'|'reserve'|'planned'|'limits';
   patch[key]={...n[key],[dimension]:value===''?null:Number(value)};
  }
  if(patch.cost&&patch.cost.minor*(patch.cost.quantity??1)>1e12)throw new Error('Valor multiplicado pela quantidade excede o limite.');
  const next={...current,nodes:current.nodes.map(node=>node.id===n.id?patch:node)};
  if(name==='cost'&&Boolean(n.cost)!==Boolean(patch.cost))commit(next);else persist(next);
 }catch(error){toast(error instanceof Error?error.message:'Valor inválido.');properties();}
});
type DragView=ReturnType<typeof prepareDragView>;
type Gesture={id:number;start:Point;v:Project['viewport'];nodes:Component[];view?:DragView;moved:boolean;frame:number|null;latest:Point};

function prepareDragView(nodes:Component[]){
 const moving=new Set(nodes.map(n=>n.id));
 const nodeElements=new Map([...world.querySelectorAll<SVGGElement>('[data-node]')].filter(el=>moving.has(el.dataset.node!)).map(el=>[el.dataset.node!,el]));
 const wireElements=new Map([...world.querySelectorAll<SVGGElement>('[data-wire]')].map(el=>[el.dataset.wire!,el]));
 const wires=current.links.filter(l=>moving.has(l.source)||moving.has(l.target)).flatMap(l=>{
  const element=wireElements.get(l.id),source=planning.index.get(l.source),target=planning.index.get(l.target);
  if(!element||!source||!target)return [];
  return [{source,target,path:element.querySelector('path')!,label:element.querySelector('text')}];
 });
 const names=new Set(nodes.filter(n=>n.group).map(n=>n.group));
 const zones=[...world.querySelectorAll<SVGGElement>('[data-zone]')].filter(el=>names.has(el.dataset.zone!)).map(el=>({
  members:current.nodes.filter(n=>n.group===el.dataset.zone),
  rect:el.querySelector('rect')!,label:el.querySelector('text')!,
 }));
 return {nodeElements,wires,zones};
}
function paintDrag(g:Gesture,point:Point){
 const view=g.view??=prepareDragView(g.nodes);
 const positions=new Map(g.nodes.map(n=>[n.id,positionAt(n,g,point)]));
 const position=(n:Component)=>positions.get(n.id)??n;
 for(const [id,at] of positions)view.nodeElements.get(id)?.setAttribute('transform',`translate(${at.x} ${at.y})`);
 for(const {source,target,path,label} of view.wires){
  const geometry=wireGeometry(position(source),position(target));
  path.setAttribute('d',geometry.path);
  label?.setAttribute('x',String(geometry.x));label?.setAttribute('y',String(geometry.y));
 }
 for(const {members,rect,label} of view.zones){
  const {x,y,w,h}=bounds(members.map(n=>({...n,...position(n)})),24,30);
  rect.setAttribute('x',String(x));rect.setAttribute('y',String(y));
  rect.setAttribute('width',String(w));rect.setAttribute('height',String(h));
  label.setAttribute('x',String(x+12));label.setAttribute('y',String(y+17));
 }
}
let gesture:Gesture|null=null;
function finishGesture(){
 const g=gesture;
 gesture=null;
 if(!g)return;
 if(g.frame!==null)cancelAnimationFrame(g.frame);
 if(board.hasPointerCapture(g.id))board.releasePointerCapture(g.id);
}
function cancelGesture(){
 if(!gesture)return;
 const {moved}=gesture;
 finishGesture();
 if(moved)draw();
}
board.addEventListener('pointerdown',ev=>{
 if((ev.target as Element).closest('button,#empty')||ev.button>1||gesture)return;
 const node=(ev.target as Element).closest<SVGElement>('[data-node]'),id=node?.dataset.node;
 if(id&&(ev.target as Element).hasAttribute('data-handle')){
  linkFrom=id;choose(id);toast('Selecione outro componente para concluir a conexão.');return;
 }
 if(linkFrom&&id){const source=linkFrom;linkFrom=null;connect(source,id,'');return;}
 linkFrom=null;
 const dragNode=id&&!panMode&&ev.button===0;
 if(dragNode&&(!selected.has(id)||ev.shiftKey||ev.ctrlKey||ev.metaKey))choose(id,false,ev.shiftKey||ev.ctrlKey||ev.metaKey);
 if(!dragNode){selected.clear();draw();properties();}
 if(dragNode&&!selected.has(id))return;
 gesture={id:ev.pointerId,start:{x:ev.clientX,y:ev.clientY},v:current.viewport,nodes:dragNode?current.nodes.filter(n=>selected.has(n.id)):[],moved:false,frame:null,latest:{x:ev.clientX,y:ev.clientY}};
 board.setPointerCapture(ev.pointerId);
 board.focus({preventScroll:true});
 ev.preventDefault();
});
function positionAt(n:Component,g:Gesture,point:Point){
 return {x:snapPosition(n.x+(point.x-g.start.x)/g.v.zoom),y:snapPosition(n.y+(point.y-g.start.y)/g.v.zoom)};
}
function movedNodes(g:Gesture,point:Point){
 const positions=new Map(g.nodes.map(n=>[n.id,positionAt(n,g,point)]));
 return current.nodes.map(n=>{
  const position=positions.get(n.id);
  return position&&(position.x!==n.x||position.y!==n.y)?{...n,...position}:n;
 });
}
function panned(g:Gesture,point:Point){
 const clamp=(value:number)=>Math.max(-250000,Math.min(250000,value));
 return {x:clamp(g.v.x+point.x-g.start.x),y:clamp(g.v.y+point.y-g.start.y),zoom:g.v.zoom};
}
board.addEventListener('pointermove',ev=>{
 const g=gesture;if(!g||g.id!==ev.pointerId)return;
 if(!g.moved&&Math.hypot(ev.clientX-g.start.x,ev.clientY-g.start.y)<3)return;
 g.moved=true;
 g.latest={x:ev.clientX,y:ev.clientY};
 if(g.frame!==null)return;
 g.frame=requestAnimationFrame(()=>{
  g.frame=null;
  if(g.nodes.length)paintDrag(g,g.latest);
  else renderViewport(panned(g,g.latest));
 });
});
board.addEventListener('pointerup',ev=>{
 const g=gesture;if(!g||g.id!==ev.pointerId)return;
 finishGesture();
 if(!g.moved)return;
 const point={x:ev.clientX,y:ev.clientY};
 if(g.nodes.length){
  const nodes=movedNodes(g,point);
  draw();
  if(nodes.some((node,i)=>node!==current.nodes[i]))commit({...current,nodes});
 }else{
  const {x,y,zoom}=panned(g,point);
  viewport(x,y,zoom);
 }
});
function cancelPointer(ev:PointerEvent){
 if(gesture?.id===ev.pointerId)cancelGesture();
}
board.addEventListener('pointercancel',cancelPointer);
board.addEventListener('lostpointercapture',cancelPointer);
board.addEventListener('wheel',event=>{
 if((event.target as Element).closest('button,#empty'))return;
 event.preventDefault();
 zoomBy(event.deltaY>0?1/1.08:1.08);
},{passive:false});
window.addEventListener('keydown',event=>{
 if(changingProject||dialog.open||event.defaultPrevented||(event.target as Element).closest?.('input,textarea,select,[contenteditable],summary'))return;
 const key=event.key.toLowerCase(),mod=event.ctrlKey||event.metaKey;
 if(mod&&key==='z'){event.preventDefault();undo(event.shiftKey);}
 if(mod&&key==='y'){event.preventDefault();undo(true);}
 if(mod&&key==='d'&&selected.size){event.preventDefault();duplicateNodes();}
 if(key==='delete'&&selected.size){event.preventDefault();deleteNodes();}
 if(key==='escape'){if(gesture){cancelGesture();return;}linkFrom=null;selected.clear();draw();properties();}
 if(event.target===board){
  if(key==='+'||key==='='){event.preventDefault();zoomBy(1.2);}
  if(key==='-'){event.preventDefault();zoomBy(1/1.2);}
  if(key==='0'){event.preventDefault();fit();}
  const offset:Record<string,Point>={arrowup:{x:0,y:-20},arrowdown:{x:0,y:20},arrowleft:{x:-20,y:0},arrowright:{x:20,y:0}};
  if(offset[key]){
   event.preventDefault();const {x,y}=offset[key],v=current.viewport;
   if(selected.size)commit({...current,nodes:current.nodes.map(n=>selected.has(n.id)?{...n,x:Math.max(-50000,Math.min(50000,n.x+x)),y:Math.max(-50000,Math.min(50000,n.y+y))}:n)});
   else viewport(v.x-x,v.y-y,v.zoom);
  }
 }
});
broadcast?.addEventListener('message',event=>{
 if(event.data===current.id)toast('Outra aba alterou este projeto. Reabra o projeto para ver a versão mais recente.');
});
catalogView();render();requestAnimationFrame(fit);
let initialWidth=board.clientWidth;
new ResizeObserver(()=>{
 if(demo&&Math.abs(initialWidth-board.clientWidth)>10){initialWidth=board.clientWidth;fit();}
}).observe(board);
void (async()=>{
 try{
  db=await openStore();await refresh();
  const saved=[...entries.values()].sort((a,b)=>b.project.updatedAt.localeCompare(a.project.updatedAt));
  const active=saved.find(row=>row.id===localGet(draftKey))??saved[0];
  if(active&&demo){
   revisions.set(active.id,active.revision);adopt(active.project);
  }
 }catch(error){toast(error instanceof Error?error.message:'Armazenamento local indisponível.');}
})();
