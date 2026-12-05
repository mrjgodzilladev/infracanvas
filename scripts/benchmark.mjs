import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';

export function fixture(model,count,legacy=false){
 const p=model.project('Grafo fictício '+count);
 if(legacy)p.schemaVersion=1;
 const hostCount=Math.max(1,count/10);
 p.nodes=Array.from({length:count},(_,i)=>{
  const node=model.component(i<hostCount?'server':'backend',{x:(i%12)*260,y:Math.floor(i/12)*120});
  if(i<hostCount){
   node.capacity={cpu:4000,ram:12288,disk:65536};
   node.reserve={cpu:0,ram:0,disk:0};
  }else{
   node.planned={cpu:100,ram:256,disk:512};
  }
  return node;
 });
 for(let i=hostCount;i<count;i++)p.nodes[i].host=p.nodes[i%hostCount].id;
 p.links=Array.from({length:count*2},(_,i)=>({
  id:model.uid(),source:p.nodes[i%count].id,target:p.nodes[(i%count+1+Math.floor(i/count))%count].id,label:'Fluxo '+i,
 }));
 return p;
}

const quantile=(sorted,fraction)=>sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*fraction)-1)];
export function distribution(values){
 const sorted=[...values].sort((a,b)=>a-b);
 return {samples:sorted.length,p50:quantile(sorted,.5),p95:quantile(sorted,.95),max:sorted.at(-1)};
}

async function assets(directory){
 const html=await readFile(resolve(directory,'index.html'),'utf8');
 const files=['index.html',...(await readdir(resolve(directory,'assets'))).map(name=>'assets/'+name)];
 const rows=await Promise.all(files.map(async file=>{
  const data=await readFile(resolve(directory,file));
  return {file,bytes:data.length,gzip:gzipSync(data).length,initial:html.includes(file)&&file!=='index.html'};
 }));
 return {
  files:rows,initialGzip:rows.filter(row=>row.initial).reduce((sum,row)=>sum+row.gzip,0),
  totalGzip:rows.reduce((sum,row)=>sum+row.gzip,0),totalBytes:rows.reduce((sum,row)=>sum+row.bytes,0),
 };
}

async function measure(directory){
 const module=(path)=>import(pathToFileURL(resolve(directory,'src',path)).href);
 const model=await module('domain/model.ts');
 const {parseProject}=await module('domain/validation.ts');
 const {plan,analyze}=await module('domain/analysis.ts');
 const {svgDocument}=await module('import-export/svg.ts');
 const sizes=[];
 for(const count of [10,50,200]){
  const p=fixture(model,count),json=JSON.stringify(p);
  const output={nodes:count,links:p.links.length,jsonBytes:Buffer.byteLength(json)};
  for(const [name,operation] of Object.entries({
   decode:()=>JSON.parse(json),
   validate:()=>parseProject(p),
   analysis:()=>analyze(p,plan(p)),
   svg:()=>svgDocument(p,''),
  })){
   const times=[];
   for(let i=-20;i<100;i++){
    const start=performance.now();
    operation();
    const elapsed=performance.now()-start;
    if(i>=0)times.push(elapsed);
   }
   output[name]=distribution(times);
  }
  sizes.push(output);
 }
 return {assets:await assets(resolve(directory,'dist')),sizes};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const result={node:process.version,v2:await measure('.')};
 if(process.argv[2])result.v1=await measure(process.argv[2]);
 console.log(JSON.stringify(result,null,2));
}
