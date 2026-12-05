export const catalog = {
 server:['Servidor / VPS','Infraestrutura','server'], container:['Container','Infraestrutura','box'],
 storage:['Armazenamento','Infraestrutura','disk'], backup:['Backup','Infraestrutura','backup'],
 internet:['Internet','Rede','globe'], dns:['DNS','Rede','globe'], firewall:['Firewall','Rede','shield'],
 proxy:['Proxy reverso','Rede','shuffle'], balancer:['Load balancer','Rede','shuffle'], network:['Rede privada','Rede','network'],
 frontend:['Frontend','Aplicação','window'], backend:['Backend','Aplicação','code'],
 database:['Banco de dados','Aplicação','disk'], cache:['Cache','Aplicação','bolt'],
 monitoring:['Monitoramento','Aplicação','pulse'], client:['Cliente','Outros','window'],
 external:['Serviço externo','Outros','globe'], note:['Anotação','Outros','note'],
 vm:['Máquina virtual','Infraestrutura','server'],
} as const;
export type Kind = keyof typeof catalog;
export const canHost=(kind:Kind)=>kind==='server'||kind==='container'||kind==='vm';
export const dimensions = ['cpu','ram','disk'] as const;
export type Dimension = typeof dimensions[number];
export type Resources = Record<Dimension, number | null>;
export const emptyResources = (): Resources => ({cpu:null,ram:null,disk:null});
export const zeroResources = (): Resources => ({cpu:0,ram:0,disk:0});
export type Point = {x:number;y:number};
export type Port = {protocol:'tcp'|'udp'; bind:string; port:number};
export type Cost={minor:number;currency:string;period?:'month'|'year'|'once';quantity?:number;included?:boolean;reference?:string;notes?:string};
export type Component = Point & {
 id:string; kind:Kind; name:string; detail:string; group:string; host:string|null;
 capacity:Resources; reserve:Resources; planned:Resources; limits:Resources;
 exposure:'unknown'|'private'|'public'; zone?:string; administrative?:boolean; backup:string; critical:boolean;
 cost:Cost|null; ports:Port[];
};
export const relationLabels={communication:'Comunicação',dependency:'Dependência operacional',replication:'Replicação',backup:'Backup',data:'Fluxo de dados'} as const;
export type Relation=keyof typeof relationLabels;
export type Link = {id:string; source:string; target:string; label:string; relation?:Relation; tls?:boolean};
export type Project = {
 schemaVersion:2; id:string; name:string; description:string; createdAt:string; updatedAt:string;
 nodes:Component[]; links:Link[]; archived?:boolean; lineage?:string;
 settings:{margin:number; overcommit:number; snap:boolean;grid?:number};
 viewport:Point & {zoom:number};
};
export const MAX_NODES=300, MAX_LINKS=1200, MAX_BYTES=2_000_000;
export const MAX_PROJECTS=30, MAX_REVISIONS=20, MAX_REVISION_BYTES=8_000_000;
export const uid = () => crypto.randomUUID();
export function component(kind:Kind, position:Point):Component {
 return {...position,id:uid(),kind,name:catalog[kind][0],detail:'',group:'',host:null,
 capacity:emptyResources(),reserve:emptyResources(),planned:emptyResources(),limits:emptyResources(),
 exposure:'unknown',backup:'',critical:false,cost:null,ports:[]};
}
export function project(name='Novo projeto'):Project {
 const now=new Date().toISOString();
 return {schemaVersion:2,id:uid(),name,description:'',createdAt:now,updatedAt:now,
 nodes:[],links:[],settings:{margin:20,overcommit:1,snap:true},viewport:{x:0,y:0,zoom:1}};
}
export const label:Record<Dimension,string>={cpu:'CPU',ram:'RAM',disk:'Disco'};
export const unit:Record<Dimension,string>={cpu:'mCPU',ram:'MiB',disk:'MiB'};
export function formatResource(value:number|null,key:Dimension):string {
 if(value===null)return 'Desconhecido';
 if(key!=='cpu' && Math.abs(value)>=1024)return new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(value/1024)+' GiB';
 return new Intl.NumberFormat('pt-BR').format(value)+' '+unit[key];
}

export function toMiB(value:number,unit:'MB'|'GB'|'MiB'|'GiB'){
 const multiplier={MB:1_000_000/1_048_576,GB:1_000_000_000/1_048_576,MiB:1,GiB:1024}[unit];
 const result=Math.round(value*multiplier);
 if(!Number.isFinite(value)||value<0||result>1e12)throw new Error('Recurso fora dos limites.');
 return result;
}
