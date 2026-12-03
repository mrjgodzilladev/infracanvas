import './styles.css';
import './editor/artwork.css';
import {analyze,plan,resolveHost} from './domain/analysis.ts';
import {catalog,component,dimensions,formatResource,label,MAX_BYTES,MAX_LINKS,MAX_NODES,project,uid,unit,type Component,type Kind,type Point,type Project} from './domain/model.ts';
import {importProject,normalizeBind} from './domain/validation.ts';
import {arrow,artwork,bounds,escape as e,HEIGHT,icon,WIDTH} from './editor/diagram.ts';
import {openStore,readProjects,writeProject,type Entry} from './persistence/store.ts';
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
   <span class="canvas-caption"><span></span> ÁREA DE TRABALHO</span>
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
<footer><span><i></i> LOCAL-FIRST</span><span id="counts"></span><span>InfraCanvas v0.1.0</span></footer>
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
const severity={error:'Erro',warning:'Atenção',info:'Informação'};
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
 current=p;demo=isDemo;selected=new Set();linkFrom=null;history=new History();
 if(!isDemo)localSet(draftKey,p.id);
 render();
}
function commit(next:Project, record=true, updateInspector=true){
 const updated={...next,updatedAt:new Date().toISOString()};
 if(new Blob([JSON.stringify(updated,null,2)]).size>MAX_BYTES){toast('O projeto atingiu o limite de 2 MB. Reduza os textos ou componentes.');return;}
 if(record)history.record(current);
 current=updated;
 if(demo){demo=false;localSet(draftKey,current.id);}
 schedule(current);render(updateInspector);
}
function viewport(x:number,y:number,zoom:number,save=true){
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
function renderViewport(){
 const {x,y,zoom}=current.viewport;
 world.setAttribute('transform',`translate(${x} ${y}) scale(${zoom})`);
 el('zoom').textContent=Math.round(zoom*100)+'%';
 board.style.setProperty('--grid',Math.max(8,20*zoom)+'px');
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
 el('findings').innerHTML=findings.length?findings.map((f,i)=>`<button class="finding" data-finding="${i}" title="${e(f.suggestion)}"><span class="severity ${f.severity}">${severity[f.severity]}</span><span><strong>${e(f.title)}</strong><small>${e(f.explanation)}</small></span><span class="locate" aria-hidden="true">⌖</span></button>`).join('')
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
const option=(value:string,title:string,selectedValue:string)=>`<option value="${e(value)}" ${value===selectedValue?'selected':''}>${e(title)}</option>`;
function nodeSelect(name:string,title:string,nodes:Component[],value='',placeholder='Selecione…'){
 return `<label>${title}<select name="${name}">${option('',placeholder,value)}${nodes.map(n=>option(n.id,n.name,value)).join('')}</select></label>`;
}
function resourceRows(row:ReturnType<typeof plan>['consolidated']){return dimensions.map(k=>{
  const r=row[k],percent=r.committed, level=percent===null?'':percent>100?' error':percent>100-current.settings.margin?' warning':'';
  const percentage=percent===null?'—':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(percent)+'%';
  return `<div class="resource"><div><strong>${label[k]}</strong><span class="${level}">${percentage}</span></div><meter aria-label="${label[k]} comprometido" min="0" max="100" value="${Math.max(0,Math.min(percent??0,100))}" class="${level}"></meter><small>${r.missing?'≥ ':''}${formatResource(r.planned,k)} planejado · ${formatResource(r.capacity,k)} total</small><small>SO ${formatResource(r.reserve,k)} · saldo ${formatResource(r.remaining,k)}</small></div>`;
 }).join('');}
function properties(){
 const target=el('properties'),previous=target.scrollTop;
 const n=current.nodes.find(n=>selected.has(n.id));
 const currency=(minor:number,code:string)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:code,minimumFractionDigits:2,maximumFractionDigits:2}).format(minor/100);

 if(!n||selected.size>1){
  target.innerHTML=`<div class="inspect-heading"><span class="inspect-icon">${icon('network',20)}</span><div><h2>${selected.size>1?selected.size+' selecionados':'Visão do projeto'}</h2><small>Planejamento de infraestrutura</small></div></div>
  ${selected.size>1?'<div class="fields row"><button id="duplicate-node">Duplicar seleção</button><button id="delete-node">Excluir seleção</button></div>':''}
  ${section('Capacidade consolidada',planning.hosts.length?resourceRows(planning.consolidated):'<p class="muted">Adicione um servidor para planejar capacidade.</p>')}
  ${section('Custos mensais',`<div class="costs">${[...planning.costs].map(([code,minor])=>`<strong>${e(currency(minor,code))}</strong>`).join('')||'Sem custo informado'}<small>${planning.unknownCosts} com custo desconhecido</small></div>`)}
  ${section('Configurações',field('margin','Margem mínima (%)',current.settings.margin,'type="number" min="0" max="100"')+field('overcommit','Overcommit de CPU (×)',current.settings.overcommit,'type="number" min="1" max="20" step="0.1"')+`<label class="check"><input name="snap" type="checkbox" ${current.settings.snap?'checked':''}> Ajustar à grade</label>`,false)}
  <p class="caveat">Valores planejados. O InfraCanvas não substitui auditorias, testes de carga ou medições reais.</p>`;
 }else{
  const [type,,symbol]=catalog[n.kind];
  const host=planning.hosts.find(h=>h.host.id===n.id);
  const nodeResources=(set:'capacity'|'reserve'|'planned'|'limits')=>dimensions.map(k=>field(set+'.'+k,label[k]+' ('+unit[k]+')',n[set][k],'type="number" min="0" max="1000000000000" step="1" placeholder="Desconhecido"')).join('');
  const candidates=current.nodes.filter(s=>s.id!==n.id&&['server','container'].includes(s.kind));
  const detailNames:Partial<Record<Kind,string>>={server:'Sistema operacional ou perfil',container:'Imagem ou runtime',database:'Engine ou versão',proxy:'Software ou entrada TLS',dns:'Zona DNS',network:'Segmento ou CIDR',backup:'Frequência e retenção',storage:'Volume ou tipo',monitoring:'Coletor ou sinais',backend:'Runtime ou serviço',frontend:'Tecnologia ou aplicação'};
  target.innerHTML=`<div class="inspect-heading"><span class="inspect-icon">${icon(symbol,20)}</span><div><h2>${e(n.name)}</h2><small>${type}</small></div></div>
  ${section('Identificação',field('name','Nome',n.name,textAttrs)+field('detail',detailNames[n.kind]??'Descrição',n.detail,'maxlength="4000"')+field('group','Grupo visual',n.group,'maxlength="80"'))}
  ${n.kind==='server'?section('Capacidade do host',nodeResources('capacity'))+section('Reserva do sistema',nodeResources('reserve'),false)+section('Planejamento do host',host?'<div class="fields" data-host-overview>'+resourceRows(host.resources)+'</div>':'',false):
  section('Hospedagem',nodeSelect('host','Host / container',candidates,n.host??'','Sem hospedagem'))+section('Demanda planejada',nodeResources('planned'))+section('Limites declarados',nodeResources('limits'),false)}
  ${section('Rede e disponibilidade',`<label>Exposição<select name="exposure">${option('unknown','Desconhecida',n.exposure)}${option('private','Privada',n.exposure)}${option('public','Pública',n.exposure)}</select></label>
  ${n.kind==='database'?field('backup','Estratégia de backup',n.backup,'maxlength="400"'):''}
  <label>Portas publicadas<textarea name="ports" rows="3" maxlength="6000" placeholder="tcp 0.0.0.0 443">${e(n.ports.map(p=>p.protocol+' '+p.bind+' '+p.port).join('\n'))}</textarea><small>Uma por linha · protocolo, endereço, porta</small></label>
  <label class="check"><input name="critical" type="checkbox" ${n.critical?'checked':''}> Dependência sem redundância</label>`,n.kind==='database')}
  ${section('Custo mensal',field('cost','Valor mensal × 100',n.cost?.minor??null,'type="number" min="0" max="1000000000000" placeholder="Desconhecido"')+field('currency','Moeda ISO',n.cost?.currency??'BRL','maxlength="3"'),false)}
  ${section('Posição',field('x','X',n.x,'type="number" min="-50000" max="50000"')+field('y','Y',n.y,'type="number" min="-50000" max="50000"'),false)}
  <div class="fields node-actions"><button id="connect-node">Conectar…</button><button id="duplicate-node">Duplicar</button><button id="delete-node" class="danger">Excluir componente</button></div>`;
 }
 target.scrollTop=previous;
}
function choose(id:string,focus=false,extend=false){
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
 const snap=(n:number)=>Math.max(-50000,Math.min(50000,current.settings.snap?Math.round(n/20)*20:Math.round(n)));
 const n=component(kind,{x:snap(point.x),y:snap(point.y)});
 selected=new Set([n.id]);commit({...current,nodes:[...current.nodes,n]});
 el('library').classList.remove('drawer-open');
}
function duplicateNodes(){
 const source=current.nodes.filter(n=>selected.has(n.id));
 if(!source.length)return;
 if(current.nodes.length+source.length>MAX_NODES)return toast('Limite de componentes atingido.');
 const ids=new Map(source.map(n=>[n.id,uid()]));
 const nodes=source.map(n=>({...n,id:ids.get(n.id)!,name:(n.name+' (cópia)').slice(0,160),x:Math.min(n.x+40,50000),y:Math.min(n.y+40,50000),host:n.host?(ids.get(n.host)??n.host):null}));
 const links=current.links.filter(l=>ids.has(l.source)&&ids.has(l.target)).map(l=>({...l,id:uid(),source:ids.get(l.source)!,target:ids.get(l.target)!}));
 if(current.links.length+links.length>MAX_LINKS)return toast('Limite de conexões atingido.');
 selected=new Set(nodes.map(n=>n.id));commit({...current,nodes:[...current.nodes,...nodes],links:[...current.links,...links]});
}
function deleteNodes(){
 if(!selected.size)return;
 commit({...current,nodes:current.nodes.filter(n=>!selected.has(n.id)).map(n=>n.host&&selected.has(n.host)?{...n,host:null}:n),
  links:current.links.filter(l=>!selected.has(l.source)&&!selected.has(l.target))});
}
function undo(redo=false){
 const next=redo?history.redo(current):history.undo(current);
 if(next)commit({...next,viewport:current.viewport},false);
}
function connect(source:string,target:string,label:string){
 if(!source||!target||source===target)return toast('Escolha componentes diferentes.');
 if(current.links.length>=MAX_LINKS)return toast('Limite de conexões atingido.');
 commit({...current,links:[...current.links,{id:uid(),source,target,label}]});
 if(dialog.open)dialog.close();
 toast('Conexão criada.');
}
function show(title:string,body:string){
 el('dialog-title').textContent=title;el('dialog-body').innerHTML=body;
 if(!dialog.open)dialog.showModal();
}
function connectDialog(){
 show('Conectar componentes',`<form id="link-form" class="fields">${nodeSelect('source','Origem',current.nodes,[...selected][0])}${nodeSelect('target','Destino',current.nodes)}${field('label','Rótulo','',textAttrs)}<button class="primary">Criar conexão</button></form>`);
}
function inventory(){
 show('Inventário',`<div class="fields"><button id="new-link" class="primary" ${current.nodes.length<2?'disabled':''}>Criar conexão…</button></div>
 ${section('Componentes',current.nodes.map(n=>`<button class="dialog-row" data-locate="${e(n.id)}">${icon(catalog[n.kind][2],16)} <span>${e(n.name)}</span><small>${catalog[n.kind][0]}</small></button>`).join('')||'<p class="muted">Adicione componentes pela biblioteca.</p>')}
 ${section('Conexões',current.links.map(l=>`<div class="dialog-row link-row"><span>${e(planning.index.get(l.source)?.name??'')} → ${e(planning.index.get(l.target)?.name??'')}</span><input aria-label="Rótulo da conexão" maxlength="160" data-link-label="${e(l.id)}" value="${e(l.label)}"><button data-unlink="${e(l.id)}" aria-label="Remover conexão">×</button></div>`).join('')||'<p class="muted">Nenhuma conexão registrada.</p>')}`);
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
 ${items.map(p=>`<button class="dialog-row" data-project="${e(p.id)}"><span>${e(p.name)}</span><small>${p.nodes.length} componentes</small></button>`).join('')||'<p class="muted">Nenhum projeto salvo.</p>'}
 <div class="row"><button id="edit-project">Editar atual</button><button id="copy-project">Duplicar atual</button>${demo?'':'<button id="delete-project" class="danger">Excluir atual…</button>'}</div>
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
  case 'copy-project':{
   const p=project((current.name+' (cópia)').slice(0,160));
   create({...current,id:p.id,name:p.name,createdAt:p.createdAt,updatedAt:p.updatedAt},false);break;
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
  case 'pan':panMode=!panMode;target.setAttribute('aria-pressed',String(panMode));board.classList.toggle('panning',panMode);break;
  case 'inventory':inventory();break;
  case 'new-link':case 'connect-node':connectDialog();break;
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
 if(form.id==='link-form')connect(get('source'),get('target'),get('label'));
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
el('dialog-body').addEventListener('change',event=>{
 const input=event.target as HTMLInputElement;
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
  const host=planning.hosts.find(row=>row.host.id===updated?.id);
  if(overview&&host)overview.innerHTML=resourceRows(host.resources);
 }
 try{
  if(!n||selected.size!==1){
   const settings={...current.settings};
   if(name==='snap')settings.snap=input.checked;
   if((name==='margin'||name==='overcommit')&&value!=='')settings[name]=Number(value);
   persist({...current,settings});return;
  }
  const patch:Component={...n};
  if(name==='name')patch.name=value.trim()||catalog[n.kind][0];
  if(name==='detail'||name==='group'||name==='backup')patch[name]=value;
  if(name==='x'||name==='y')patch[name]=value===''?n[name]:Number(value);
  if(name==='critical')patch.critical=input.checked;
  if(name==='exposure')patch.exposure=value as Component['exposure'];
  if(name==='host'){
   patch.host=value||null;
   const index=new Map(planning.index);index.set(n.id,patch);
   if(resolveHost(patch,index).invalid)throw new Error('A associação criaria um ciclo ou host incompatível.');
  }
  if(name==='cost')patch.cost=value===''?null:{minor:Number(value),currency:n.cost?.currency??'BRL'};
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
  persist({...current,nodes:current.nodes.map(node=>node.id===n.id?patch:node)});
 }catch(error){toast(error instanceof Error?error.message:'Valor inválido.');properties();}
});
type Gesture={id:number;start:Point;v:Project['viewport'];nodes:Component[];moved:boolean};
let gesture:Gesture|null=null;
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
 gesture={id:ev.pointerId,start:{x:ev.clientX,y:ev.clientY},v:current.viewport,nodes:dragNode?current.nodes.filter(n=>selected.has(n.id)):[],moved:false};
 board.setPointerCapture(ev.pointerId);
 board.focus({preventScroll:true});
 ev.preventDefault();
});
function positionAt(n:Component,g:Gesture,ev:PointerEvent){
 const snap=(v:number)=>Math.max(-50000,Math.min(50000,current.settings.snap?Math.round(v/20)*20:Math.round(v)));
 return {x:snap(n.x+(ev.clientX-g.start.x)/g.v.zoom),y:snap(n.y+(ev.clientY-g.start.y)/g.v.zoom)};
}
board.addEventListener('pointermove',ev=>{
 const g=gesture;if(!g||g.id!==ev.pointerId)return;
 if(!g.moved&&Math.hypot(ev.clientX-g.start.x,ev.clientY-g.start.y)<3)return;
 g.moved=true;
 if(g.nodes.length){
  for(const n of g.nodes){const p=positionAt(n,g,ev);world.querySelector('[data-node="'+CSS.escape(n.id)+'"]')?.setAttribute('transform',`translate(${p.x} ${p.y})`);}
 }else viewport(g.v.x+ev.clientX-g.start.x,g.v.y+ev.clientY-g.start.y,g.v.zoom,false);
});
board.addEventListener('pointerup',ev=>{
 const g=gesture;if(!g||g.id!==ev.pointerId)return;
 gesture=null;
 if(!g.moved)return;
 if(g.nodes.length){
  const updated=new Map(g.nodes.map(n=>[n.id,positionAt(n,g,ev)]));
  commit({...current,nodes:current.nodes.map(n=>updated.has(n.id)?{...n,...updated.get(n.id)!}:n)});
 }else if(!demo)schedule(current);
});
board.addEventListener('pointercancel',()=>{const g=gesture;gesture=null;if(g){viewport(g.v.x,g.v.y,g.v.zoom,false);draw();}});
board.addEventListener('wheel',event=>{
 if((event.target as Element).closest('button,#empty'))return;
 event.preventDefault();
 zoomBy(event.deltaY>0?1/1.08:1.08);
},{passive:false});
window.addEventListener('keydown',event=>{
 if(dialog.open||event.defaultPrevented||(event.target as Element).closest?.('input,textarea,select,[contenteditable],summary'))return;
 const key=event.key.toLowerCase(),mod=event.ctrlKey||event.metaKey;
 if(mod&&key==='z'){event.preventDefault();undo(event.shiftKey);}
 if(mod&&key==='y'){event.preventDefault();undo(true);}
 if(mod&&key==='d'&&selected.size){event.preventDefault();duplicateNodes();}
 if(key==='delete'&&selected.size){event.preventDefault();deleteNodes();}
 if(key==='escape'){linkFrom=null;selected.clear();draw();properties();}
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
