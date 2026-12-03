import {component,project,uid,zeroResources,type Component,type Kind,type Project} from '../domain/model.ts';
type Fixture=[Kind,string,string,number,number,number?,number?,number?];
const library:{name:string;description:string;host:string;size:[number,number,number];items:Fixture[];links:[number,number,string][]}[]=[
 {name:'VPS pessoal',description:'Uma VPS fictícia para portfólio e serviços pessoais. O proxy termina TLS e o banco fica na rede privada.',host:'VPS Atlas',size:[2000,4096,81920],items:[
 ['internet','Internet','Tráfego público',300,15],['proxy','Caddy','Entrada HTTPS',300,125,150,128,512],
 ['frontend','Portfólio','Site estático',140,248,100,128,768],['backend','API pessoal','Serviço HTTP',460,248,650,1024,2048],
 ['database','PostgreSQL','Persistência privada',460,375,650,2048,12288],['backup','Snapshots','Retenção de 7 dias',460,505,50,64,4096]],
 links:[[0,1,'HTTPS · 443'],[1,2,'HTTP'],[1,3,'HTTP'],[3,4,'TCP · 5432'],[4,5,'Backup']]},
 {name:'Aplicação SaaS',description:'Ambiente fictício de SaaS com ingresso TLS, API, cache e banco privado.',host:'VPS Aurora',size:[4000,8192,102400],items:[
 ['client','Navegador','Cliente web',300,15],['balancer','Ingresso','TLS público',300,125,250,256,512],
 ['frontend','Painel','Aplicação web',140,248,500,512,2048],['backend','API SaaS','Aplicação principal',460,248,1000,2048,4096],
 ['database','PostgreSQL','Dados da aplicação',460,375,1000,3072,20480],['cache','Valkey','Cache interno',140,375,250,1024,1024]],
 links:[[0,1,'HTTPS'],[1,2,'HTTP'],[1,3,'HTTP'],[3,4,'TCP'],[3,5,'TCP']]},
 {name:'Hospedagem de bots Discord',description:'Dois bots fictícios usam saída HTTPS e um banco privado. Logs ficam no host.',host:'VPS Pulsar',size:[3000,6144,61440],items:[
 ['external','Discord','Gateway externo',300,15],['container','Bot North','Eventos e comandos',140,160,500,768,2048],
 ['container','Bot South','Notificações',460,160,500,768,2048],['database','Banco de bots','Estado compartilhado',300,300,500,1024,8192],
 ['monitoring','Coletor','Logs de serviços',300,440,250,512,4096]],
 links:[[1,0,'WSS'],[2,0,'WSS'],[1,3,'TCP'],[2,3,'TCP'],[3,4,'Logs']]},
 {name:'Servidor Minecraft',description:'Servidor fictício de comunidade com proteção de ingresso e cópia diária dos mundos.',host:'VPS Obsidiana',size:[6000,12288,122880],items:[
 ['client','Jogadores','Cliente de jogo',300,15],['firewall','Filtro de entrada','Portas do jogo',300,125,100,128,512],
 ['backend','Mundo principal','Instância Java',140,248,3000,6144,30720],['monitoring','Métricas','CPU e tick',460,248,250,512,2048],
 ['backup','Cópia de mundos','Retenção de 14 dias',140,380,500,512,30720]],
 links:[[0,1,'TCP · 25565'],[1,2,'TCP · 25565'],[2,3,'Métricas'],[2,4,'Backup']]},
 {name:'Website empresarial',description:'Site institucional fictício com DNS público, proxy TLS e armazenamento de conteúdo.',host:'VPS Meridiano',size:[2000,4096,51200],items:[
 ['dns','DNS público','Zona example.com',300,15],['proxy','Ingresso web','TLS público',300,125,250,256,1024],
 ['frontend','Site institucional','Páginas públicas',140,248,500,768,4096],['storage','Mídia','Arquivos do site',460,248,100,256,10240],
 ['backup','Cópia do site','Retenção semanal',460,380,100,256,10240]],
 links:[[0,1,'DNS'],[1,2,'HTTPS'],[2,3,'Leitura'],[3,4,'Backup']]}
];
export const templates=library.map(({name,description})=>({name,description}));
export function template(index:number):Project{
 const t=library[index],p=project(t.name);
 p.description=t.description;
 const host=component('server',{x:140,y:index===0?505:Math.max(...t.items.map(item=>item[4]))+124});
 Object.assign(host,{name:t.host,detail:'Host físico · Linux',capacity:{cpu:t.size[0],ram:t.size[1],disk:t.size[2]},
  reserve:{cpu:250,ram:512,disk:8192},cost:{minor:4900,currency:'BRL'}});
 p.nodes=t.items.map(([kind,name,detail,x,y,cpu,ram,disk]):Component=>{
  const n=component(kind,{x,y});
  return {...n,name,detail,host:cpu===undefined?null:host.id,
   group:cpu===undefined?'':'Zona de aplicação',planned:cpu===undefined?n.planned:{...zeroResources(),cpu,ram:ram!,disk:disk!},
   critical:index===0&&kind==='proxy',exposure:kind==='database'?'private':'unknown',
   backup:kind==='database'&&index!==0?'Cópia diária com retenção de 7 dias':''};
 });
 p.links=t.links.map(([s,t,label])=>({id:uid(),source:p.nodes[s].id,target:p.nodes[t].id,label}));
 p.nodes.push(host);
 return p;
}
