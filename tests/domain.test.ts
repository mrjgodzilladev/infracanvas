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
 assert.equal(Object.keys(catalog).length,18);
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
