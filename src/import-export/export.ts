import type {Project} from '../domain/model.ts';
import styles from '../editor/artwork.css?raw';
import {svgDocument} from './svg.ts';
import {markdown} from './report.ts';

export function download(blob:Blob,name:string){
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.download=name;a.href=url;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export async function exportProject(p:Project,format:string){
 const filename=p.name.replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,60)||'infracanvas';
 if(format==='json')return download(new Blob([JSON.stringify(p,null,2)],{type:'application/json'}),filename+'.json');
 if(format==='md')return download(new Blob([markdown(p)],{type:'text/markdown'}),filename+'.md');
 const diagram=svgDocument(p,styles),blob=new Blob([diagram.text],{type:'image/svg+xml;charset=utf-8'});
 if(format==='svg')return download(blob,filename+'.svg');
 const url=URL.createObjectURL(blob);
 try{
  const image=new Image();image.src=url;await image.decode();
  const canvas=document.createElement('canvas'),scale=Math.min(2,4096/Math.max(diagram.width,diagram.height));
  canvas.width=Math.max(1,Math.round(diagram.width*scale));canvas.height=Math.max(1,Math.round(diagram.height*scale));
  const context=canvas.getContext('2d');
  if(!context)throw new Error('Rasterização indisponível.');
  context.drawImage(image,0,0,canvas.width,canvas.height);
  const png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!png)throw new Error('Falha ao gerar PNG.');
  download(png,filename+'.png');
 }finally{URL.revokeObjectURL(url);}
}
