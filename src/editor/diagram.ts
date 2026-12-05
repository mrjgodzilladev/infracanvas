import {catalog,type Component,type Point,type Project} from '../domain/model.ts';

export const WIDTH=206,HEIGHT=70;
export const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]??c);
const truncate=(text:string,n:number)=>text.length>n?text.slice(0,n-1)+'…':text;
const paths:Record<string,string>={
 server:'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
 box:'m12 3 9 5v8l-9 5-9-5V8zm-9 5 9 5 9-5m-9 5v8',
 disk:'M4 6v12c0 4 16 4 16 0V6m0 0c0 4-16 4-16 0s16-4 16 0M4 12c0 4 16 4 16 0',
 backup:'M4 12a8 8 0 1 1 2 6m-2-1v-5h5m3-4v4l3 2',
 globe:'M2 12h20M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 0c5 5 5 15 0 20-5-5-5-15 0-20z',
 shield:'m12 3 8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6z',
 shuffle:'M3 6h4l10 12h4m-4-4 4 4-4 4M3 18h4l10-12h4m-4-4 4 4-4 4',
 network:'M9 3h6v6H9zM3 15h6v6H3zm12 0h6v6h-6zM12 9v3m-6 3v-3h12v3',
 window:'M3 4h18v16H3zm0 5h18m-14-2h.01',
 code:'m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18',
 bolt:'m13 2-9 12h7l-1 8 10-12h-7z',
 pulse:'M2 12h5l3-7 4 14 3-7h5',
 note:'M4 3h16v12l-6 6H4zm10 18v-6h6M8 8h8m-8 4h5',
};
export function icon(name:string,size=18){
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[name]??paths.box)+'"/></svg>';
}
function groups(nodes:Component[]){
 const byName=new Map<string,Component[]>();
 for(const n of nodes)if(n.group){
  const list=byName.get(n.group)??[];list.push(n);byName.set(n.group,list);
 }
 return [...byName].map(([name,list])=>({name,...bounds(list,24,30)}));
}
export function bounds(nodes:Component[],pad=34,top=pad){
 if(!nodes.length)return {x:0,y:0,w:700,h:450};
 const x=Math.min(...nodes.map(n=>n.x))-pad,y=Math.min(...nodes.map(n=>n.y))-top;
 return {x,y,w:Math.max(...nodes.map(n=>n.x))+WIDTH+pad-x,h:Math.max(...nodes.map(n=>n.y))+HEIGHT+pad-y};
}
function endpoints(a:Point,b:Point):[Point,Point]{
 const downward=b.y-a.y>=HEIGHT+20, upward=a.y-b.y>=HEIGHT+20;
 if(downward)return [{x:a.x+WIDTH/2,y:a.y+HEIGHT},{x:b.x+WIDTH/2,y:b.y}];
 if(upward)return [{x:a.x+WIDTH/2,y:a.y},{x:b.x+WIDTH/2,y:b.y+HEIGHT}];
 return a.x<b.x?[{x:a.x+WIDTH,y:a.y+HEIGHT/2},{x:b.x,y:b.y+HEIGHT/2}]:[{x:a.x,y:a.y+HEIGHT/2},{x:b.x+WIDTH,y:b.y+HEIGHT/2}];
}
export function wireGeometry(a:Point,b:Point){
 const [s,t]=endpoints(a,b),middle=(s.y+t.y)/2;
 return {
  path:s.y===t.y?`M${s.x} ${s.y} H${t.x}`:`M${s.x} ${s.y} C${s.x} ${middle} ${t.x} ${middle} ${t.x} ${t.y}`,
  x:(s.x+t.x)/2+8,y:middle-5,
 };
}
export function artwork(p:Project,selected=new Set<string>(),exporting=false){
 const index=new Map(p.nodes.map(n=>[n.id,n]));
 const zones=groups(p.nodes).map(g=>`<g class="zone"${exporting?'':` data-zone="${escape(g.name)}"`}><rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="12"/><text x="${g.x+12}" y="${g.y+17}">${escape(g.name.toUpperCase())}</text></g>`).join('');
 const links=p.links.map(l=>{
  const a=index.get(l.source),b=index.get(l.target);
  if(!a||!b)return '';
  const {path,x,y}=wireGeometry(a,b);
  return `<g class="wire"${exporting?'':` data-wire="${escape(l.id)}"`}><path d="${path}" marker-end="url(#arrow)"/>${l.label?`<text x="${x}" y="${y}">${escape(truncate(l.label,30))}</text>`:''}</g>`;
 }).join('');
 const nodes=p.nodes.map(n=>{
  const [kind,category,symbol]=catalog[n.kind];
  const tint=n.kind==='database'||n.kind==='storage'?'pink':category==='Rede'?'sky':category==='Aplicação'?'purple':'blue';
  return `<g transform="translate(${n.x} ${n.y})" class="diagram-node ${tint}${selected.has(n.id)?' selected':''}" ${exporting?'':`data-node="${escape(n.id)}"`}>
   <title>${escape(n.name+' · '+kind)}</title><rect class="node-box" width="${WIDTH}" height="${HEIGHT}" rx="9"/>
   <rect class="node-icon" x="12" y="17" width="36" height="36" rx="8"/>
   <path class="node-symbol" transform="translate(20 25) scale(.84)" d="${paths[symbol]}"/>
   <text class="node-title" x="57" y="31">${escape(truncate(n.name,23))}</text>
   <text class="node-detail" x="57" y="49">${escape(truncate(n.detail||kind,27))}</text>
   <circle class="port" cx="${WIDTH/2}" cy="0" r="4"/><circle class="port" cx="${WIDTH/2}" cy="${HEIGHT}" r="4" ${exporting?'':'data-handle="true"'}/>
   </g>`;
 }).join('');
 return zones+links+nodes;
}
export const arrow='<defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0L7 3.5L0 7Z" fill="#6497d7"/></marker></defs>';
