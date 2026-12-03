import {analyze,plan} from '../domain/analysis.ts';
import {dimensions,formatResource,label,type Project} from '../domain/model.ts';

export const money=(minor:number,currency:string)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(minor/100);
const md=(s:string)=>s.replace(/[^\p{L}\p{N}\p{M} ]/gu,c=>'&#'+c.codePointAt(0)+';');
export function markdown(p:Project){
 const planning=plan(p);
 const costs=[...planning.costs].map(([currency,minor])=>'- '+money(minor,currency)+' / mês').join('\n');
 const name=(id:string)=>md(planning.index.get(id)?.name??id);
 return [
  '# '+md(p.name),'## Descrição\n'+md(p.description),'## Inventário\n'+p.nodes.map(n=>'- '+md(n.name)+' ('+n.kind+') · '+md(n.detail)).join('\n'),
  '## Hospedagem\n'+p.nodes.filter(n=>n.host).map(n=>'- '+md(n.name)+' → '+name(n.host!)).join('\n'),
  '## Conectividade\n'+p.links.map(l=>'- '+name(l.source)+' → '+name(l.target)+' · '+md(l.label)).join('\n'),
  '## Capacidade por host\n'+planning.hosts.map(({host,resources})=>'### '+md(host.name)+'\n'+dimensions.map(k=>{
   const r=resources[k], f=(v:number|null)=>formatResource(v,k);
   return '- '+label[k]+': capacidade '+f(r.capacity)+', reserva '+f(r.reserve)+', planejado conhecido '+f(r.planned)+', valores ausentes '+r.missing+', restante '+f(r.remaining)+', comprometido '+(r.committed===null?'desconhecido':r.committed.toFixed(1)+'%');
  }).join('\n')).join('\n\n'),
  '## Custos declarados\n'+(costs||'Nenhum custo informado.')+'\n\nComponentes com custo desconhecido: '+planning.unknownCosts,
  '## Análise\n'+(analyze(p,planning).map(f=>'- **'+f.rule+'** ('+f.severity+') · '+md(f.explanation)+' '+md(f.suggestion)+' · '+f.ids.map(name).join(', ')).join('\n')||'Nenhum achado pelas regras atuais.'),
  '## Limitações\nValores são declarações de planejamento. O InfraCanvas não substitui auditorias, testes de carga ou medições reais.'
 ].join('\n\n')+'\n';
}
