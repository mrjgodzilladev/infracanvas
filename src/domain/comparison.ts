import {analyze,plan} from './analysis.ts';
import {parseProject} from './validation.ts';
import type {Project} from './model.ts';

function changes<T extends {id:string}>(base:T[],candidate:T[]){
 const old=new Map(base.map(item=>[item.id,item])), next=new Map(candidate.map(item=>[item.id,item]));
 return {
  added:candidate.filter(item=>!old.has(item.id)),
  removed:base.filter(item=>!next.has(item.id)),
  modified:candidate.filter(item=>old.has(item.id)&&JSON.stringify(old.get(item.id))!==JSON.stringify(item)),
 };
}
export function compareProjects(base:Project,candidate:Project){
 const normalizedBase=parseProject(base),normalizedCandidate=parseProject(candidate);
 const summarize=(project:Project)=>{
  const planning=plan(project);
  return {planning,findings:analyze(project,planning)};
 };
 return {
  related:(base.lineage??base.id)===(candidate.lineage??candidate.id),
  nodes:changes(normalizedBase.nodes,normalizedCandidate.nodes),links:changes(normalizedBase.links,normalizedCandidate.links),
  base:summarize(base),candidate:summarize(candidate),
 };
}
