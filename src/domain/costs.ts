import type {Project} from './model.ts';

export type CostTotal={monthly:number;annual:number;initial:number};
export function estimateCosts(project:Project){
 const totals=new Map<string,CostTotal>();
 let unknown=0, included=0;
 for(const node of project.nodes){
  const cost=node.cost;
  if(!cost){unknown++;continue;}
  if(cost.included&&node.host){included++;continue;}
  const total=totals.get(cost.currency)??{monthly:0,annual:0,initial:0};
  const amount=cost.minor*(cost.quantity??1);
  if(cost.period==='once')total.initial+=amount;
  else total.annual+=amount*(cost.period==='year'?1:12);
  totals.set(cost.currency,total);
 }
 for(const total of totals.values())total.monthly=Math.floor((total.annual+6)/12);
 return {totals,unknown,included};
}

export const money=(minor:number,currency:string)=>new Intl.NumberFormat('pt-BR',{
 style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2,
}).format(minor/100);
