import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog,component,formatResource,project,uid,emptyResources} from '../src/domain/model.ts';
import {plan,analyze} from '../src/domain/analysis.ts';
import {parseProject,importProject,normalizeBind} from '../src/domain/validation.ts';
import {History} from '../src/state/history.ts';
import {template,templates} from '../src/templates/index.ts';
import {svgDocument} from '../src/import-export/svg.ts';
import {markdown} from '../src/import-export/report.ts';

function fixture(){
 const host={...component('server',{x:0,y:0}),capacity:{cpu:2000,ram:4096,disk:8192},reserve:{cpu:250,ram:512,disk:1024}};
 const service={...component('backend',{x:0,y:100}),host:host.id,planned:{cpu:750,ram:1024,disk:2048}};
 return {host,service,p:{...project(),nodes:[host,service]}};
}
test('biblioteca, unidades e templates válidos',()=>{
 assert.equal(Object.keys(catalog).filter(kind=>kind!=='vm').length,18);
 assert.equal(catalog.vm[0],'Máquina virtual');
 assert.equal(formatResource(1536,'ram'),'1,5 GiB');
 assert.equal(formatResource(1000,'cpu'),'1.000 mCPU');
 assert.equal(formatResource(null,'disk'),'Desconhecido');
 assert.equal(templates.length,5);
 for(let i=0;i<templates.length;i++){const p=template(i);assert.deepEqual(parseProject(p),p);}
});
test('capacidade separa reserva, demanda, saldo e limites declarados',()=>{
 const {host,service,p}=fixture();service.limits.ram=4000;
 const result=plan(p);
 assert.deepEqual(result.hosts[0].resources.ram,{capacity:4096,reserve:512,planned:1024,missing:0,remaining:2560,committed:37.5,limit:4096});
 assert.equal(result.consolidated.ram.remaining,2560);
 assert.equal(host.reserve.ram,512);
});
test('desconhecidos não viram saldo nem escondem excesso conhecido',()=>{
 const {host,service,p}=fixture();host.reserve.ram=null;service.planned.ram=5000;
 const result=plan(p);
 assert.equal(result.hosts[0].resources.ram.remaining,null);
 assert.ok(analyze(p).some(f=>f.rule==='capacity.ram'));
 assert.ok(analyze(p).some(f=>f.rule==='data.ram'));
 service.planned.disk=null;
 assert.equal(plan(p).hosts[0].resources.disk.missing,1);
});
test('hospedagem aninhada conta folhas e conectividade não consome capacidade',()=>{
 const {host,service,p}=fixture();
 const container={...component('container',{x:100,y:20}),host:host.id,planned:{cpu:1500,ram:3000,disk:5000}};
 service.host=container.id;p.nodes.push(container);
 const unhosted={...component('backend',{x:40,y:40}),planned:service.planned};
 p.nodes.push(unhosted);
 p.links.push({id:uid(),source:host.id,target:unhosted.id,label:''});
 assert.equal(plan(p).consolidated.ram.planned,1024);
 assert.ok(analyze(p).some(f=>f.rule==='hosting.unknown'));
 container.host=service.id;
 assert.ok(analyze(p).some(f=>f.rule==='hosting.invalid'));
 assert.throws(()=>parseProject(p),/hospedagem/);
});
test('conflitos respeitam host, protocolo e famílias IPv4/IPv6',()=>{
 const {p,service}=fixture();
 const peer={...component('container',{x:10,y:20}),host:service.host};
 p.nodes.push(peer);
 service.ports=[{protocol:'tcp',port:443,bind:'0.0.0.0'}];
 peer.ports=[{protocol:'tcp',port:443,bind:'127.0.0.1'}];
 const conflicts=()=>analyze(p).filter(f=>f.rule==='ports.conflict');
 assert.equal(conflicts().length,1);
 peer.ports[0].protocol='udp';assert.equal(conflicts().length,0);
 peer.ports[0].protocol='tcp';peer.ports[0].bind='::';assert.equal(conflicts().length,0);
 peer.ports[0].bind='*';assert.equal(conflicts().length,1);
 peer.host=null;assert.equal(conflicts().length,0);
 assert.equal(normalizeBind('::ffff:127.0.0.1'),'127.0.0.1');
 assert.equal(normalizeBind('2001:0DB8:0:0:0:0:0:1'),'2001:db8::1');
 assert.throws(()=>normalizeBind('server.example'));
});
test('análise aplica overcommit, exposição declarada e separa ciclos de rede',()=>{
 const {host,service,p}=fixture();
 service.planned.cpu=2500;
 assert.ok(analyze(p).some(f=>f.rule==='capacity.cpu'));
 p.settings.overcommit=1.5;
 assert.ok(!analyze(p).some(f=>f.rule==='capacity.cpu'));
 const database=component('database',{x:20,y:0});p.nodes.push(database);
 p.links.push({id:uid(),source:host.id,target:database.id,label:''},{id:uid(),source:database.id,target:host.id,label:''});
 assert.ok(!analyze(p).some(f=>f.severity==='error'));
 database.exposure='public';database.critical=true;
 for(const rule of ['database.public','database.backup','availability.single'])assert.ok(analyze(p).some(f=>f.rule===rule));
 p.links[0].target='missing';
 assert.ok(analyze(p).some(f=>f.rule==='reference.missing'));
 assert.throws(()=>parseProject(p),/referência/);
});
test('custos são somados por moeda e mantêm desconhecidos',()=>{
 const {host,service,p}=fixture();host.cost={minor:3000,currency:'USD'};service.cost={minor:2000,currency:'BRL'};
 p.nodes.push(component('internet',{x:0,y:0}));
 assert.deepEqual([...plan(p).costs],[['USD',3000],['BRL',2000]]);
 assert.equal(plan(p).unknownCosts,1);
});
test('migração e importação rejeitam tamanho, schema, JSON e prototype pollution',async()=>{
 const {p}=fixture();
 assert.deepEqual(parseProject({...p,schemaVersion:0}).nodes[0].reserve,emptyResources());
 assert.throws(()=>parseProject({...p,schemaVersion:99}),/incompatível/);
 assert.throws(()=>parseProject(JSON.parse('{"__proto__":{}}')),/inválidos/);
 await assert.rejects(importProject(new Blob(['{'])),/malformado/);
 await assert.rejects(importProject(new Blob(['x'.repeat(2_000_001)])),/excede/);
 assert.deepEqual(await importProject(new Blob([JSON.stringify(p)])),p);
});
test('histórico é limitado e descarta o redo após nova edição',()=>{
 const h=new History<number>();
 for(let i=0;i<55;i++)h.record(i);
 let current=55;
 for(let i=0;i<50;i++)current=h.undo(current)!;
 assert.equal(current,5);assert.equal(h.canUndo,false);
 assert.equal(h.redo(current),6);h.record(6);assert.equal(h.canRedo,false);
});
test('SVG inclui extensão total e escapa conteúdo com sintaxe ativa',()=>{
 const {p,service}=fixture();
 service.x=3300;service.name='<script>alert(1)</script>';p.name='"><img src="https://example.com">';
 const svg=svgDocument(p,'');
 assert.ok(svg.width>3300);
 assert.match(svg.text,/&lt;script&gt;/);
 assert.doesNotMatch(svg.text,/<script|<img|href=/);
});

test('Markdown inclui os resultados e mantém texto importado fora da sintaxe',()=>{
 const {host,service,p}=fixture();
 p.name='# [link](javascript:example) <img src=x>';
 p.description='Descrição de teste';
 host.cost={minor:1150,currency:'BRL'};
 service.planned.ram=5000;
 const report=markdown(p);
 assert.match(report,/## Hospedagem/);
 assert.match(report,/## Capacidade por host/);
 assert.match(report,/capacity\.ram/);
 assert.match(report,/11,50/);
 assert.match(report,/não substitui auditorias/);
 assert.doesNotMatch(report,/<img|\[link\]|javascript:/);
});

test('V2 migra a V1 sem inferir tipos de conexão, zonas ou TLS',()=>{
 const {p,host,service}=fixture();
 const link={id:uid(),source:service.id,target:host.id,label:'legado'};
 const restored=parseProject({...p,schemaVersion:1,links:[link]});
 assert.equal(restored.schemaVersion,2);
 assert.deepEqual(restored.links,[link]);
 assert.equal(restored.nodes[1].zone,undefined);
 assert.equal(restored.nodes[1].host,host.id);
});

test('RAM planejável, margem operacional e conversão em unidades binárias',async()=>{
 const {consolidatedBudget,operationalBudget}=await import('../src/domain/analysis.ts');
 const {toMiB}=await import('../src/domain/model.ts');
 const {p,host,service}=fixture();
 host.capacity.ram=toMiB(12,'GiB');host.reserve.ram=0;service.planned.ram=toMiB(7.5,'GiB');
 assert.equal(toMiB(1,'GB'),954);assert.equal(toMiB(1,'GiB'),1024);
 const budget=operationalBudget(plan(p).hosts[0].resources.ram,20);
 assert.equal(formatResource(budget.available,'ram'),'9,6 GiB');
 assert.equal(formatResource(budget.headroom,'ram'),'2,1 GiB');
 host.reserve.ram=null;
 assert.deepEqual(operationalBudget(plan(p).hosts[0].resources.ram,20),{available:null,headroom:null});
 host.reserve.ram=0;
 p.nodes.push({...component('server',{x:0,y:0}),capacity:{cpu:0,ram:1024,disk:0},reserve:{cpu:0,ram:2048,disk:0}});
 const totals=consolidatedBudget(plan(p).hosts,'ram',20);
 assert.equal(formatResource(totals.available,'ram'),'9,6 GiB');
 assert.ok(analyze(p).some(f=>f.rule==='capacity.ram'));

});

test('host, VM e container não duplicam capacidade nem alocação física',()=>{
 const {p,host,service}=fixture();
 const vm={...component('vm',{x:1,y:2}),host:host.id,capacity:{cpu:1000,ram:2048,disk:4096},reserve:{cpu:0,ram:0,disk:0}};
 const container={...component('container',{x:2,y:3}),host:vm.id};
 service.host=container.id;p.nodes.push(vm,container);
 const planning=plan(parseProject(p));
 assert.equal(planning.consolidated.ram.capacity,4096);
 assert.equal(planning.hosts[0].resources.ram.planned,2048);
 assert.equal(planning.virtualHosts[0].resources.ram.planned,1024);
 service.planned.ram=2300;
 assert.ok(analyze(p).some(f=>f.rule==='capacity.ram'&&f.ids.includes(vm.id)));
});

test('totais recorrentes e de aquisição preservam centésimos e moedas',async()=>{
 const {estimateCosts}=await import('../src/domain/costs.ts');
 const {p,host,service}=fixture();
 host.cost={minor:8999,currency:'BRL'};
 service.cost={minor:1200,currency:'BRL',included:true};
 const recurring={...component('external',{x:0,y:0}),cost:{minor:202,currency:'USD',period:'year' as const}};
 const acquisition={...component('storage',{x:0,y:0}),cost:{minor:105,currency:'BRL',period:'once' as const,quantity:3}};
 p.nodes.push(recurring,acquisition);
 const estimate=estimateCosts(p);
 assert.deepEqual(estimate.totals.get('BRL'),{monthly:8999,annual:107988,initial:315});
 assert.deepEqual(estimate.totals.get('USD'),{monthly:17,annual:202,initial:0});
 assert.equal(estimate.included,1);
 assert.throws(()=>parseProject({...p,nodes:[{...host,cost:{minor:1e12,currency:'BRL',quantity:2}}]}),/quantidade/);
});

test('classifica exposição, zona, dependência e replicação por relações declaradas',()=>{
 const {p,host,service}=fixture();
 const database={...component('database',{x:0,y:0}),host:host.id,exposure:'public' as const,administrative:true};
 const zoneA=component('network',{x:0,y:0}),zoneB=component('network',{x:0,y:0});
 const proxy=component('proxy',{x:0,y:0});
 service.zone=zoneA.id;database.zone=zoneB.id;p.nodes.push(database,zoneA,zoneB,proxy);
 p.links.push({id:uid(),source:service.id,target:database.id,label:'',relation:'data'});
 p.links.push({id:uid(),source:service.id,target:database.id,label:'',relation:'replication'});
 p.links.push({id:uid(),source:service.id,target:database.id,label:'',relation:'dependency'});
 p.links.push({id:uid(),source:proxy.id,target:database.id,label:'',relation:'dependency'});
 const rules=new Map(analyze(parseProject(p)).map(f=>[f.rule,f.classification]));
 assert.equal(rules.get('database.public'),'Risco potencial');
 assert.equal(rules.get('security.admin-public'),'Risco potencial');
 assert.equal(rules.get('security.cross-zone-unknown'),'Não avaliado');
 assert.equal(rules.get('availability.central-dependency'),'Risco potencial');
 assert.equal(rules.get('availability.replication-shared-host'),'Risco potencial');
 database.zone='ausente';
 assert.throws(()=>parseProject(p),/zona/);
});

test('comparação identifica elementos estáveis e não modifica os cenários',async()=>{
 const {compareProjects}=await import('../src/domain/comparison.ts');
 const {p}=fixture();
 const before=JSON.stringify(p);
 const candidate=structuredClone(p);
 candidate.id=uid();candidate.lineage=p.id;candidate.nodes[1].name='Cenário alternativo';
 candidate.nodes.push(component('server',{x:0,y:0}));
 const comparison=compareProjects(p,candidate);
 assert.equal(comparison.related,true);
 assert.equal(comparison.nodes.modified.length,1);
 assert.equal(comparison.nodes.added.length,1);
 assert.equal(comparison.base.planning.hosts.length,1);
 assert.equal(comparison.candidate.planning.hosts.length,2);
 assert.equal(JSON.stringify(p),before);
 assert.equal(compareProjects(p,parseProject(p)).nodes.modified.length,0);
});

test('limita profundidade e rejeita chaves perigosas em campos extras',async()=>{
 const {p}=fixture();
 await assert.rejects(importProject(new Blob([JSON.stringify({...p,extra:{nested:JSON.parse('{"constructor":{}}')}})])),/inválidos/);
 const depth='['.repeat(20)+'0'+']'.repeat(20);
 await assert.rejects(importProject(new Blob([JSON.stringify(p).replace(/}$/,',"extra":'+depth+'}')])),/profundidade/);
});

test('PNG limita a superfície raster mantendo a extensão do viewBox',()=>{
 const {p,service}=fixture();
 service.x=50000;service.y=50000;
 const raster=svgDocument(p,'',true);
 assert.ok(raster.width<=4096&&raster.height<=4096);
 assert.ok(raster.width*raster.height<=8_388_608);
 assert.match(raster.text,/viewBox="-48 -88 50302 50206"/);
});
