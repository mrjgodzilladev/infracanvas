import type {Project} from '../domain/model.ts';
import {arrow,artwork,bounds,escape} from '../editor/diagram.ts';

const MAX_PNG_EDGE=4096,MAX_PNG_PIXELS=8_388_608;

export function svgDocument(p:Project,styles:string,raster=false){
 const b=bounds(p.nodes,48,88);
 const scale=raster?Math.min(2,MAX_PNG_EDGE/Math.max(b.w,b.h),Math.sqrt(MAX_PNG_PIXELS/(b.w*b.h))):1;
 const width=Math.max(1,Math.floor(b.w*scale)),height=Math.max(1,Math.floor(b.h*scale));
 return {width,height,text:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" role="img"><title>${escape(p.name)}</title><style>${styles.replaceAll('cursor:grab','').replaceAll('cursor:crosshair','')}</style><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#101f2b"/><text x="${b.x+24}" y="${b.y+41}" fill="#e3ecef" font-family="system-ui" font-size="20">${escape(p.name)}</text>${arrow}<g>${artwork(p,new Set(),true)}</g></svg>`};
}
