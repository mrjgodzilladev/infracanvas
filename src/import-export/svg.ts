import type {Project} from '../domain/model.ts';
import {arrow,artwork,bounds,escape} from '../editor/diagram.ts';

export function svgDocument(p:Project,styles:string){
 const b=bounds(p.nodes,48,88);
 return {width:b.w,height:b.h,text:`<svg xmlns="http://www.w3.org/2000/svg" width="${b.w}" height="${b.h}" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" role="img"><title>${escape(p.name)}</title><style>${styles.replaceAll('cursor:grab','').replaceAll('cursor:crosshair','')}</style><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#0f1930"/><text x="${b.x+24}" y="${b.y+41}" fill="#edf4ff" font-family="system-ui" font-size="20">${escape(p.name)}</text>${arrow}<g>${artwork(p,new Set(),true)}</g></svg>`};
}
