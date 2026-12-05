import {money} from '../domain/costs.ts';
import {analyze,operationalBudget,plan} from '../domain/analysis.ts';
import {dimensions,formatResource,label,relationLabels,type Project} from '../domain/model.ts';

const md=(s:string)=>s.replace(/[^\p{L}\p{N}\p{M} ]/gu,c=>'&#'+c.codePointAt(0)+';');
export function markdown(p:Project){
 const planning=plan(p);
 const costs=[...planning.estimates.totals].map(([currency,total])=>'- '+money(total.monthly,currency)+' / mês · '+money(total.annual,currency)+' / ano · '+money(total.initial,currency)+' inicial').join('\n');
 const name=(id:string)=>md(planning.index.get(id)?.name??id);
 return [
  '# '+md(p.name),'Versão do modelo: '+p.schemaVersion,'## Descrição e objetivo\n'+md(p.description),'## Inventário\n'+p.nodes.map(n=>'- '+md(n.name)+' ('+n.kind+') · '+md(n.detail)).join('\n'),
  '## Hospedagem\n'+p.nodes.filter(n=>n.host).map(n=>'- '+md(n.name)+' → '+name(n.host!)).join('\n'),
  '## Zonas de rede\n'+p.nodes.filter(n=>n.zone).map(n=>'- '+md(n.name)+' → '+name(n.zone!)).join('\n'),
  '## Conectividade\n'+p.links.map(l=>'- '+name(l.source)+' → '+name(l.target)+' · '+(l.relation?relationLabels[l.relation]:'Sem semântica declarada')+' · '+md(l.label)).join('\n'),
  '## Capacidade por host\n'+[...planning.hosts,...planning.virtualHosts].map(({host,resources})=>'### '+md(host.name)+'\n'+dimensions.map(k=>{
   const r=resources[k], f=(v:number|null)=>formatResource(v,k);
   const budget=operationalBudget(r,p.settings.margin);
   return '- '+label[k]+': capacidade '+f(r.capacity)+', reserva '+f(r.reserve)+', planejado conhecido '+f(r.planned)+', valores ausentes '+r.missing+', restante '+f(r.remaining)+', capacidade planejável '+f(budget.available)+', margem planejável '+f(budget.headroom)+', comprometido '+(r.committed===null?'desconhecido':r.committed.toFixed(1)+'%');
  }).join('\n')).join('\n\n'),
  '## Custos declarados\n'+(costs||'Nenhum custo informado.')+'\n\nComponentes com custo desconhecido: '+planning.unknownCosts,
  '## Análise\n'+(analyze(p,planning).map(f=>'- **'+f.rule+'** (' +f.classification+') · '+md(f.explanation)+' '+md(f.suggestion)+' · '+f.ids.map(name).join(', ')).join('\n')||'Nenhum achado pelas regras atuais.'),
  '## Premissas\nA reserva operacional de '+p.settings.margin+'% incide sobre a capacidade após a reserva fixa. A alocação de CPU usa overcommit de '+p.settings.overcommit+'× em relação à capacidade física. RAM e armazenamento usam MiB e GiB binários.',
  '## Limitações\nValores são declarações de planejamento. O InfraCanvas não substitui auditorias, testes de carga ou medições reais.'
 ].join('\n\n')+'\n';
}
