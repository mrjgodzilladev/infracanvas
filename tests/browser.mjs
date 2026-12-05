import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {extname,join,resolve,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {distribution,fixture} from '../scripts/benchmark.mjs';

const root=resolve(process.env.BENCHMARK_DIST||'dist');
const temporary=await mkdtemp(join(tmpdir(),'infracanvas-test-'));
const downloads=join(temporary,'downloads');
const screenshotDir=process.env.SCREENSHOTS_DIR||(process.env.E2E_SCREENSHOTS==='1'?'docs/screenshots':undefined);
const chromium=process.env.CHROMIUM_BIN??process.env.CHROMIUM_PATH??'chromium';
const outstanding=new Map();
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css'};
let browser, nextId=0, browserError;
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(!path.startsWith('/infracanvas/'))throw new Error();
  const filename=resolve(root,decodeURIComponent(path.slice(13))||'index.html');
  if(!filename.startsWith(root+sep))throw new Error();
  const file=await readFile(filename);
  res.writeHead(200,{'Content-Type':types[extname(filename)]??'application/octet-stream'}).end(file);
 }catch{res.writeHead(404).end();}
});
function call(method,params={},sessionId){
 if(browserError)return Promise.reject(browserError);
 return new Promise((resolve,reject)=>{
  const id=++nextId,timer=setTimeout(()=>{
   outstanding.delete(id);reject(new Error('Tempo excedido no Chromium: '+method));
  },8000);
  outstanding.set(id,data=>{
   clearTimeout(timer);
   if(data.error)reject(new Error(method+': '+data.error.message));else resolve(data.result);
  });
  browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
 });
}
function fail(error){
 browserError=error;
 for(const done of outstanding.values())done({error});
 outstanding.clear();
}
async function waitFor(check,text){
 for(let i=0;i<70;i++){if(await check())return;await delay(100);}
 throw new Error('Condição não atingida: '+text);
}
const messages=[];
try{
 await readFile(join(root,'index.html'));
 await mkdir(downloads);
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port+'/infracanvas/';
 browser=spawn(chromium,[
  '--headless','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking',
  '--disable-component-update','--no-first-run','--remote-debugging-pipe',
  '--user-data-dir='+join(temporary,'profile'),
  ...(process.env.CHROMIUM_NO_SANDBOX==='1'?['--no-sandbox']:[]),'about:blank',
 ],{stdio:['ignore','ignore','pipe','pipe','pipe']});
 browser.stderr.on('data',chunk=>process.stderr.write(chunk));
 browser.on('error',fail);browser.on('exit',(code,signal)=>fail(new Error('Chromium encerrou: '+(signal??code))));
 browser.stdio[3].on('error',fail);
 let buffer='';
 browser.stdio[4].setEncoding('utf8').on('data',chunk=>{
  buffer+=chunk;
  const packets=buffer.split('\0');buffer=packets.pop();
  for(const packet of packets){
   const data=JSON.parse(packet);
   if(data.method==='Runtime.exceptionThrown')messages.push(data.params.exceptionDetails.text+' '+(data.params.exceptionDetails.exception?.description??''));
   const done=outstanding.get(data.id);
   if(done){outstanding.delete(data.id);done(data);}
  }
 });
 await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
 async function page(width,height,mobile=false,browserContextId){
  const {targetId}=await call('Target.createTarget',{url:'about:blank',browserContextId});
  const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
  const send=(method,params)=>call(method,params,sessionId);
  const run=async(expression)=>{
   const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
   if(exceptionDetails)throw new Error(exceptionDetails.exception?.description??exceptionDetails.text);
   return result.value;
  };
  const click=(selector)=>run('document.querySelector('+JSON.stringify(selector)+').click()');
  const set=(selector,value)=>run(`(() => {
   const input=document.querySelector(${JSON.stringify(selector)});
   input.value=${JSON.stringify(value)};
   input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  const text=(selector)=>run('document.querySelector('+JSON.stringify(selector)+')?.textContent');
  const key=async(key,modifiers=0)=>{
   const definitions={
    Enter:{code:'Enter',windowsVirtualKeyCode:13},
    Tab:{code:'Tab',windowsVirtualKeyCode:9},
    Delete:{code:'Delete',windowsVirtualKeyCode:46},
    Escape:{code:'Escape',windowsVirtualKeyCode:27},
    d:{code:'KeyD',windowsVirtualKeyCode:68},
    z:{code:'KeyZ',windowsVirtualKeyCode:90},
   };
   const definition=definitions[key];
   assert.ok(definition,'Tecla sem definição: '+key);
   const event={key,modifiers,...definition};
   await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...event});
   // Chromium uses the character event to perform native Enter activation.
   if(key==='Enter'&&!modifiers){
    await send('Input.dispatchKeyEvent',{type:'char',...event,text:'\r',unmodifiedText:'\r'});
   }
   await send('Input.dispatchKeyEvent',{type:'keyUp',...event});
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
  await send('Page.navigate',{url});
  await waitFor(()=>run('Boolean(document.querySelector("#board"))'),'editor inicial');
  return {send,run,click,set,text,key,targetId};
 }
 async function upload(client,path){
  const {root:{nodeId}}=await client.send('DOM.getDocument');
  const input=await client.send('DOM.querySelector',{nodeId,selector:'#import-file'});
  await client.send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[path]});
 }
 async function browserBenchmark(){
  const model=await import('../src/domain/model.ts');
  const output=[];
  for(const count of [10,50,200]){
   const project=fixture(model,count,Boolean(process.env.BENCHMARK_DIST));
   const client=await page(1440,900);
   const path=join(temporary,`graph-${count}.json`);
   await writeFile(path,JSON.stringify(project));
   const nav=await client.run(`(() => {
    const entry=performance.getEntriesByType('navigation')[0];
    return {domContentLoaded:entry.domContentLoadedEventEnd,load:entry.loadEventEnd};
   })()`);
   const importStart=performance.now();
   await upload(client,path);
   await waitFor(async()=>await client.text('#counts')===`${count} componentes  ·  ${count*2} conexões`,'diagrama de benchmark importado');
   const importMs=performance.now()-importStart;
   await waitFor(async()=>await client.text('#save')==='Salvo localmente','benchmark persistido');
   await client.click('#fit');
   const [x,y]=await client.run(`(() => {
    const rect=document.querySelector('.diagram-node .node-box').getBoundingClientRect();
    return [Math.round(rect.left+rect.width/2),Math.round(rect.top+rect.height/2)];
   })()`);
   assert.equal(await client.run(`Boolean(document.elementFromPoint(${x},${y})?.closest('[data-node]'))`),true);
   const wire=()=>client.run('document.querySelector(".wire path").getAttribute("d")');
   const initial=await wire();
   await client.run(`(() => {
    window.__frames=[];window.__longTasks=[];
    window.__observer=new PerformanceObserver(list=>window.__longTasks.push(...list.getEntries().map(e=>e.duration)));
    window.__observer.observe({type:'longtask'});
    const frame=(t)=>{window.__frames.push(t);window.__raf=requestAnimationFrame(frame);};
    window.__raf=requestAnimationFrame(frame);
   })()`);
   const mouse=(type,x,y)=>client.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
   await mouse('mousePressed',x,y);
   await client.run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
   const interactions=[];
   for(let i=0;i<20;i++){
    const start=performance.now();
    await mouse('mouseMoved',x+45+i*4,y+35+i*2);
    await client.run('new Promise(resolve=>requestAnimationFrame(resolve))');
    interactions.push(performance.now()-start);
   }
   const finalPreview=await wire();
   if(!process.env.BENCHMARK_DIST)assert.notEqual(finalPreview,initial);
   await mouse('mouseReleased',x+121,y+73);
   const samples=await client.run(`(() => {
    cancelAnimationFrame(window.__raf);window.__observer.disconnect();
    const frames=window.__frames;
    return {intervals:frames.slice(1).map((t,i)=>t-frames[i]),longTasks:window.__longTasks,heap:performance.memory?.usedJSHeapSize};
   })()`);
   await client.click('#export');
   const exportStart=performance.now();
   await client.click('[data-export=png]');
   const filename=`Grafo-fictício-${count}.png`;
   await waitFor(async()=>(await readdir(downloads)).includes(filename),'download PNG');
   const exportMs=performance.now()-exportStart;
   const persisted=await client.run(`new Promise((resolve,reject)=>{
    const request=indexedDB.open('infracanvas');
    request.onsuccess=()=>{
     const db=request.result;
     const row=db.transaction('projects').objectStore('projects').get(localStorage.getItem('infracanvas-active'));
     row.onerror=()=>{db.close();reject(row.error);};
     row.onsuccess=()=>{db.close();resolve(new Blob([JSON.stringify(row.result)]).size);};
    };
    request.onerror=()=>reject(request.error);
   })`);
   output.push({nodes:count,links:count*2,nav,importMs,exportMs,persistedBytes:persisted,
    jsHeapBytes:samples.heap,dragRoundTripMs:distribution(interactions),frameIntervalMs:distribution(samples.intervals),
    longTasksMs:samples.longTasks,previewWireMoved:initial!==finalPreview});
   await call('Target.closeTarget',{targetId:client.targetId});
  }
  console.log(JSON.stringify({chromium:await call('Browser.getVersion'),graphs:output},null,2));
 }
 if(process.env.BENCHMARK_ONLY)await browserBenchmark();
 else{
 const desktop=await page(1440,900);
 if(screenshotDir){
  await mkdir(screenshotDir,{recursive:true});
  for(const [name,width,height,mobile] of [
   ['desktop',1920,1080,false],
   ['desktop',1440,900,false],
   ['tablet',768,1024,true],
   ['mobile',375,812,true],
  ]){
   const capture=width===1440?desktop:await page(width,height,mobile);
   await capture.send('Page.bringToFront');
   await waitFor(async()=>await capture.text('#project-name')==='VPS pessoal','template fictício para captura');
   await capture.run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
   const {data}=await capture.send('Page.captureScreenshot',{format:'png'});
   const png=Buffer.from(data,'base64');
   assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[width,height]);
   await writeFile(join(screenshotDir,`${name}-${width}x${height}.png`),png);
   if(capture!==desktop)await call('Target.closeTarget',{targetId:capture.targetId});
  }
 }
 await desktop.send('Page.bringToFront');
 const {run,click,set,text,key,send}=desktop;
 const prop=name=>'#properties [name="'+name+'"]';
 const saved=()=>waitFor(async()=>await text('#save')==='Salvo localmente','salvamento local');
 const selectNode=async(name)=>{
  await click('#inventory');
  const selector=await run(`[...document.querySelectorAll('[data-locate]')].find(n=>n.querySelector('span').textContent===${JSON.stringify(name)}).dataset.locate`);
  await click('[data-locate="'+selector+'"]');
  return selector;
 };
 await click('#projects');await waitFor(()=>run('Boolean(document.querySelector("#new-project"))'),'projetos');
 await click('#new-project');
 await waitFor(async()=>await text('#project-name')==='Novo projeto','novo projeto');
 await run('document.querySelector("#search").focus()');
 await key('Tab');
 assert.equal(await run('document.activeElement.dataset.kind'),'server','Tab move o foco da busca ao primeiro componente');
 await key('Enter');
 await waitFor(async()=>await text('#counts')==='1 componentes  ·  0 conexões','adição pelo teclado');
 await set(prop('capacity.cpu'),'2000');await set(prop('capacity.ram'),'1024');await set(prop('capacity.disk'),'4096');
 await set(prop('reserve.cpu'),'100');await set(prop('reserve.ram'),'128');await set(prop('reserve.disk'),'256');
 const host=await selectNode('Servidor / VPS');
 await click('[data-kind=backend]');
 await set(prop('host'),host);await set(prop('planned.cpu'),'500');await set(prop('planned.ram'),'1500');await set(prop('planned.disk'),'512');
 assert.match(await text('#findings'),/RAM acima da capacidade/);
 await set(prop('planned.ram'),'512');
 assert.doesNotMatch(await text('#findings'),/RAM acima da capacidade/);
 // With an editor field focused, native text editing must not change the diagram.
 await run(`(() => {
  const input=document.querySelector(${JSON.stringify(prop('name'))});
  input.focus();
  input.setSelectionRange(input.value.length,input.value.length);
 })()`);
 await key('z',2);await key('d',2);await key('Delete');
 assert.equal(await text('#counts'),'2 componentes  ·  0 conexões');
 assert.doesNotMatch(await text('#findings'),/RAM acima da capacidade/);
 await run('document.querySelector("#board").focus()');await key('z',2);
 assert.match(await text('#findings'),/RAM acima da capacidade/);
 await key('z',10);assert.doesNotMatch(await text('#findings'),/RAM acima da capacidade/);
 await click('#inventory');await click('#new-link');
 const target=await run('document.querySelector("#link-form [name=target] option:last-child").value');
 await set('#link-form [name=source]',host);await set('#link-form [name=target]',target);
 await set('#link-form [name=label]','Fluxo fictício');
 await click('#link-form button');
 assert.match(await text('#counts'),/1 conexões/);
 await saved();
 const wire=()=>run('document.querySelector(".wire path").getAttribute("d")');
 const transform=()=>run(`document.querySelector('[data-node="${host}"]').getAttribute("transform")`);
 const mouse=async(type,x,y,modifiers=0)=>{
  await send('Input.dispatchMouseEvent',{type,x,y,modifiers,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
  await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 };
 await selectNode('Servidor / VPS');
 await set(prop('x'),'0');await set(prop('y'),'0');await set(prop('group'),'Grupo de teste');
 await click('#fit');
 await click('#out');
 await click('#pan');
 const viewportTransform=()=>run('document.querySelector("#world").getAttribute("transform")');
 const beforePan=await viewportTransform();
 const [panX,panY]=await run(`(() => {
  const rect=document.querySelector('#board').getBoundingClientRect();
  return [rect.left+150,rect.top+50];
 })()`);
 assert.equal(await run(`document.elementFromPoint(${panX},${panY})?.closest('#board')?.id`),'board');
 await mouse('mousePressed',panX,panY);
 await mouse('mouseMoved',panX+35,panY+20);
 await mouse('mouseReleased',panX+35,panY+20);
 assert.notEqual(await viewportTransform(),beforePan);
 await click('#pan');
 await selectNode('Servidor / VPS');
 await saved();
 const pointFor=(id)=>run(`(() => {
  const rect=document.querySelector('[data-node="${id}"] .node-box').getBoundingClientRect();
  for(let y=Math.ceil(rect.top)+12;y<rect.bottom-12;y+=8)for(let x=Math.ceil(rect.left)+12;x<rect.right-12;x+=8){
   const hit=document.elementFromPoint(x,y);
   if(hit?.closest('[data-node]')?.dataset.node===${JSON.stringify(id)}&&!hit.hasAttribute('data-handle'))return [x,y];
  }
  throw new Error('Host sem área atingível');
 })()`);
 const [x,y]=await pointFor(host);
 const zoneX=()=>run('document.querySelector(".zone rect").getAttribute("x")');
 const wireLabel=()=>run('document.querySelector(".wire text").getAttribute("x")');
 const beforeZone=await zoneX(),beforeLabel=await wireLabel();
 const beforeWire=await wire(),beforeNode=await transform();
 await mouse('mousePressed',x,y);
 await mouse('mouseMoved',x+80,y+40);
 await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 assert.notEqual(await transform(),beforeNode,'o componente se move antes de soltar');
 assert.notEqual(await wire(),beforeWire,'IC-01: a conexão acompanha o componente antes de soltar');
 assert.notEqual(await zoneX(),beforeZone);
 assert.notEqual(await wireLabel(),beforeLabel);
 assert.equal(await text('#save'),'Salvo localmente','o preview não inicia gravação');
 const previewWire=await wire(),previewNode=await transform();
 await key('Escape');
 assert.equal(await wire(),beforeWire);
 assert.equal(await transform(),beforeNode);
 await mouse('mouseReleased',x+80,y+40);
 assert.equal(await text('#save'),'Salvo localmente','cancelar descarta o preview sem gravar');
 await run(`document.querySelector('#board').addEventListener('pointerdown',e=>window.__testPointer=e.pointerId,{once:true})`);
 await mouse('mousePressed',x,y);
 await mouse('mouseMoved',x+80,y+40);
 assert.equal(await wire(),previewWire);
 await run(`document.querySelector('#board').releasePointerCapture(window.__testPointer)`);
 await mouse('mouseMoved',x+81,y+41);
 assert.equal(await wire(),beforeWire,'perder captura descarta a conexão em preview');
 await mouse('mouseReleased',x+81,y+41);
 assert.equal(await transform(),beforeNode);
 await mouse('mousePressed',x,y);await mouse('mouseMoved',x+80,y+40);
 assert.notEqual(await transform(),beforeNode);
 await click('#export');await click('[data-export=svg]');
 const previewFile=join(downloads,'Novo-projeto.svg');
 await waitFor(async()=>(await readdir(downloads)).includes('Novo-projeto.svg'),'exportação durante arraste');
 const exported=await readFile(previewFile,'utf8');
 assert.ok(exported.includes('d="'+beforeWire+'"'));
 assert.ok(exported.includes('transform="'+beforeNode+'"'));
 assert.doesNotMatch(exported,/data-(?:node|wire|zone|handle)=/);
 await click('#close-dialog');await mouse('mouseReleased',x+80,y+40);
 const [tx,ty]=await pointFor(target);
 await mouse('mousePressed',tx,ty,8);await mouse('mouseReleased',tx,ty,8);
 assert.equal(await run('document.querySelectorAll(".diagram-node.selected").length'),2);
 const targetTransform=()=>run(`document.querySelector('[data-node="${target}"]').getAttribute('transform')`);
 const initialTarget=await targetTransform();
 await mouse('mousePressed',x,y);await mouse('mouseMoved',x+80,y+40);
 assert.notEqual(await targetTransform(),initialTarget);
 assert.notEqual(await transform(),beforeNode);
 assert.notEqual(await wire(),beforeWire);
 await key('Escape');await mouse('mouseReleased',x+80,y+40);
 assert.equal(await targetTransform(),initialTarget);
 await mouse('mousePressed',tx,ty,8);await mouse('mouseReleased',tx,ty,8);
 assert.equal(await run('document.querySelectorAll(".diagram-node.selected").length'),1);
 await mouse('mousePressed',x,y);
 await mouse('mouseMoved',x+80,y+40);
 await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 assert.equal(await wire(),previewWire);
 await mouse('mouseReleased',x+80,y+40);
 const confirmedWire=await wire(),confirmedNode=await transform();
 assert.equal(confirmedWire,previewWire);
 assert.equal(confirmedNode,previewNode);
 await click('#undo');
 assert.equal(await wire(),beforeWire);
 assert.equal(await transform(),beforeNode);
 await click('#redo');
 assert.equal(await wire(),confirmedWire);
 assert.equal(await transform(),confirmedNode);
 await saved();
 const previousDocument=await run('performance.timeOrigin');
 await send('Page.reload');
 await waitFor(async()=>await run('performance.timeOrigin')!==previousDocument&&
  /2 componentes.*1 conexões/.test(await text('#counts')??'')&&
  await text('#save')==='Salvo localmente','restauração após recarregar');
 assert.equal(await wire(),confirmedWire);
 assert.equal(await transform(),confirmedNode);
 await click('#export');await click('[data-export=json]');await click('[data-export=png]');
 await waitFor(async()=>{
  const files=await readdir(downloads);
  return files.some(name=>name.endsWith('.json'))&&files.some(name=>name.endsWith('.png'));
 },'downloads JSON e PNG');
 const files=await readdir(downloads),backup=join(downloads,files.find(name=>name.endsWith('.json')));
 assert.equal(JSON.parse(await readFile(backup,'utf8')).nodes.length,2);
 assert.equal((await readFile(join(downloads,files.find(name=>name.endsWith('.png'))))).subarray(1,4).toString(),'PNG');
 await click('#close-dialog');await click('#projects');
 await waitFor(()=>run('Boolean(document.querySelector("#import"))'),'ação de importação');
 const {root:{nodeId}}=await send('DOM.getDocument');
 const fileInput=await send('DOM.querySelector',{nodeId,selector:'#import-file'});
 await send('DOM.setFileInputFiles',{nodeId:fileInput.nodeId,files:[backup]});
 await waitFor(async()=>!(await run('document.querySelector("#dialog").open')),'importação como cópia');
 await saved();
 await click('#theme');assert.equal(await run('document.documentElement.dataset.theme'),'light');

 const second=await page(1200,800);
 await waitFor(async()=>await second.text('#save')==='Salvo localmente','segunda aba recarregada');
 await selectNode('Backend');await set(prop('planned.ram'),'600');await saved();
 await second.click('#inventory');
 await second.run('[...document.querySelectorAll("[data-locate]")].find(n=>n.querySelector("span").textContent==="Backend").click()');
 await second.set(prop('planned.ram'),'700');
 await waitFor(async()=>await second.text('#save')==='Falha ao salvar','conflito de revisão entre abas');
 assert.match(await second.run('document.querySelector("#save").title'),/outra aba/);
 // Reload in the winning tab to confirm the rejected write did not reach IndexedDB.
 const winningDocument=await run('performance.timeOrigin');
 await send('Page.reload');
 await waitFor(async()=>await run('performance.timeOrigin')!==winningDocument&&
  await text('#save')==='Salvo localmente','reabertura da revisão vencedora');
 await selectNode('Backend');
 assert.equal(await run(`document.querySelector(${JSON.stringify(prop('planned.ram'))}).value`),'600');
 await call('Target.closeTarget',{targetId:second.targetId});
 await click('#projects');
 await waitFor(()=>run('Boolean(document.querySelector("#project-search"))'),'busca de projetos');
 await run(`(() => {
  const search=document.querySelector('#project-search');search.value='zzzzsemresultado';
  search.dispatchEvent(new Event('input',{bubbles:true}));
 })()`);
 assert.equal(await run('document.querySelectorAll("#project-results button:not([hidden])").length'),0);
 await click('#archive-project');
 await waitFor(async()=>/Arquivado/.test(await text('#project-results')??''),'arquivamento');
 await click('#project-revisions');
 await waitFor(()=>run('Boolean(document.querySelector("#save-revision"))'),'revisões');
 await click('#save-revision');
 await waitFor(()=>run('Boolean(document.querySelector("[data-restore]"))'),'revisão gravada');
 await click('#close-dialog');
 await selectNode('Backend');await set(prop('planned.ram'),'800');await saved();
 await click('#projects');
 await waitFor(()=>run('Boolean(document.querySelector("#project-revisions"))'),'projetos reabertos');
 await click('#project-revisions');
 await waitFor(()=>run('Boolean(document.querySelector("[data-restore]"))'),'revisão disponível');
 await click('[data-restore]');await click('[data-confirm-restore]');
 await waitFor(()=>run('document.querySelectorAll("[data-restore]").length===2'),'revisão de recuperação');
 await click('#close-dialog');await selectNode('Backend');
 assert.equal(await run(`document.querySelector(${JSON.stringify(prop('planned.ram'))}).value`),'600');
 // Build the integrated fictional architecture through the editor.
 await click('#projects');
 await waitFor(()=>run('Boolean(document.querySelector("#new-project"))'),'novo cenário integrado');
 await click('#new-project');
 await waitFor(async()=>await text('#counts')==='0 componentes  ·  0 conexões','projeto integrado vazio');
 await click('#projects');
 await waitFor(()=>run('Boolean(document.querySelector("#edit-project"))'),'editar nome e descrição');
 await click('#edit-project');await set('#project-form [name=name]','Estúdio Horizonte');
 await set('#project-form [name=description]','Arquitetura fictícia de referência.');
 await click('#project-form button');
 await click('[data-kind=server]');
 await set(prop('name'),'VPS Horizonte');await set(prop('x'),'360');await set(prop('y'),'30');
 for(const [key,value] of Object.entries({cpu:4000,ram:12288,disk:81920})){
  await set(prop('capacity.'+key),String(value));
  await set(prop('reserve.'+key),'0');
 }
 const horizonHost=await selectNode('VPS Horizonte');
 await click('[data-kind=network]');
 await set(prop('name'),'Zona Horizonte');await set(prop('x'),'670');await set(prop('y'),'30');
 const zone=await selectNode('Zona Horizonte');
 const work=[];
 for(const [kind,name,ram,x,y] of [
  ['proxy','Ingresso Horizonte',512,360,150],
  ['frontend','Portal Horizonte',1024,50,280],
  ['backend','API Horizonte',2048,360,280],
  ['database','Dados Horizonte',4096,670,280],
 ]){
  await click('[data-kind='+kind+']');
  await set(prop('name'),name);await set(prop('host'),horizonHost);await set(prop('zone'),zone);
  await set(prop('x'),String(x));await set(prop('y'),String(y));
  await set(prop('planned.cpu'),'500');await set(prop('planned.ram'),String(ram));await set(prop('planned.disk'),'2048');
  work.push(await selectNode(name));
 }
 for(const [source,target,relation,tls] of [[work[0],work[1],'communication','yes'],[work[1],work[2],'data','yes'],[work[2],work[3],'dependency','']]){
  await click('#inventory');await click('#new-link');
  await set('#link-form [name=source]',source);await set('#link-form [name=target]',target);
  await set('#link-form [name=relation]',relation);await set('#link-form [name=tls]',tls);
  await click('#link-form button');
 }
 await selectNode('Dados Horizonte');await set(prop('exposure'),'public');
 assert.match(await text('#findings'),/Banco exposto à internet/);
 await set(prop('exposure'),'private');await set(prop('backup'),'Cópia diária fictícia');
 assert.doesNotMatch(await text('#findings'),/Banco exposto à internet/);
 assert.match(await text('#findings'),/Serviços compartilham um domínio de falha/);
 await selectNode('VPS Horizonte');await set(prop('cost'),'8999');
 assert.match(await text('#properties'),/Planejável 9,6 GiB · margem 2,1 GiB/);
 await click('#fit');
 await run('document.querySelector("#board").focus()');await key('Escape');
 assert.match(await text('#properties'),/1\.079,88/);
 await saved();
 if(screenshotDir){
  await desktop.send('Page.bringToFront');
  await waitFor(()=>run('document.querySelector("#toast").hidden'),'captura sem mensagem transitória');
  await desktop.run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const {data}=await send('Page.captureScreenshot',{format:'png'});
  await writeFile(join(screenshotDir,'cenario-integrado-1440x900.png'),Buffer.from(data,'base64'));
 }
 await click('#export');
 for(const format of ['md','svg','png','json'])await click('[data-export='+format+']');
 await waitFor(async()=>{
  const names=await readdir(downloads);
  return ['md','svg','png','json'].every(ext=>names.includes('Estúdio-Horizonte.'+ext));
 },'quatro formatos exportados');
 const report=await readFile(join(downloads,'Estúdio-Horizonte.md'),'utf8');
 assert.match(report,/1\.079,88/);assert.match(report,/margem planejável 2,1 GiB/);
 const diagram=await readFile(join(downloads,'Estúdio-Horizonte.svg'),'utf8');
 assert.doesNotMatch(diagram,/data-node=|data-handle=|class="[^"]*selected/);
 const original=JSON.parse(await readFile(join(downloads,'Estúdio-Horizonte.json'),'utf8'));
 assert.equal(original.nodes.length,6);assert.equal(original.links.length,3);
 await click('#close-dialog');await click('#projects');
 await waitFor(()=>run('Boolean(document.querySelector("#copy-project"))'),'duplicação do cenário');
 await click('#copy-project');
 await waitFor(async()=>await text('#project-name')==='Estúdio Horizonte (cópia)','cenário independente');
 await click('[data-kind=server]');await set(prop('name'),'VPS Neblina');
 await set(prop('cost'),'4999');await saved();
 await click('#projects');
 await waitFor(()=>run('Boolean(document.querySelector("#compare-project"))'),'comparação de cenários');
 await click('#compare-project');
 await set('#compare-form [name=candidate]',original.id);
 await click('#compare-form button');
 const comparison=await text('#dialog-body');
 assert.match(comparison,/2 hosts/);assert.match(comparison,/1 hosts/);assert.match(comparison,/VPS Neblina/);
 await click('#close-dialog');await click('#projects');
 await waitFor(()=>run(`Boolean(document.querySelector('[data-project="${original.id}"]'))`),'cenário original preservado');
 await click(`[data-project="${original.id}"]`);
 await waitFor(async()=>await text('#project-name')===original.name,'retorno ao original');
 assert.equal(await text('#counts'),'6 componentes  ·  3 conexões');
 assert.match(await text('#properties'),/89,99/);
 // Verify the actual IndexedDB upgrade in a separate origin-storage context.
 const {browserContextId}=await call('Target.createBrowserContext');
 const isolated=await page(1440,900,false,browserContextId);
 await waitFor(async()=>await isolated.text('#save')==='Exemplo local','contexto de armazenamento isolado');
 await upload(isolated,join(downloads,'Estúdio-Horizonte.json'));
 await waitFor(async()=>await isolated.text('#save')==='Salvo localmente'&&/6 componentes.*3 conexões/.test(await isolated.text('#counts')),'backup em armazenamento isolado');
 assert.match(await isolated.text('#properties'),/1\.079,88/);
 await isolated.run(`new Promise((resolve,reject)=>{
  const request=indexedDB.deleteDatabase('infracanvas');
  request.onblocked=()=>reject(new Error('Banco de teste bloqueado'));
  request.onsuccess=()=>resolve(true);
  request.onerror=()=>reject(request.error);
 })`);
 await isolated.click('[data-kind=note]');
 await waitFor(async()=>await isolated.text('#save')==='Falha ao salvar','falha de armazenamento após fechar conexão');
 assert.match(await isolated.text('#counts'),/7 componentes/);
 const legacy=JSON.parse(await readFile(backup,'utf8'));
 legacy.schemaVersion=1;
 await isolated.run(`new Promise((resolve,reject)=>{
  const project=${JSON.stringify(legacy)};
  const request=indexedDB.open('infracanvas',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('projects',{keyPath:'id'});
  request.onsuccess=()=>{
   const db=request.result,tx=db.transaction('projects','readwrite');
   tx.objectStore('projects').put({id:project.id,revision:1,project});
   tx.oncomplete=()=>{localStorage.setItem('infracanvas-active',project.id);db.close();resolve(true);};
   tx.onerror=()=>reject(tx.error);
  };
  request.onerror=()=>reject(request.error);
 })`);
 await isolated.send('Page.reload');
 await waitFor(async()=>await isolated.text('#project-name')===legacy.name&&await isolated.text('#save')==='Salvo localmente','migração IndexedDB V1 → V2');
 assert.deepEqual(await isolated.run(`new Promise(resolve=>{
  const request=indexedDB.open('infracanvas');request.onsuccess=()=>{
   resolve([request.result.version,[...request.result.objectStoreNames]]);request.result.close();
  };
 })`),[2,['projects','snapshots']]);
 await call('Target.disposeBrowserContext',{browserContextId});
 assert.deepEqual(messages,[]);
 console.log('Fluxo Chromium e integração IndexedDB concluídos.');
 }
} finally {
 if(browser&&browser.exitCode===null&&browser.signalCode===null){
  const exited=new Promise(resolve=>browser.once('exit',resolve));
  browser.kill();
  await Promise.race([exited,delay(1500)]);
 }
 server.close();
 await rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
