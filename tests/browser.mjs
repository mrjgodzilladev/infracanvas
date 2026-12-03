import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {extname,join,resolve,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const root=resolve('dist');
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
 async function page(width,height,mobile=false){
  const {targetId}=await call('Target.createTarget',{url:'about:blank'});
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
 await click('#link-form button');
 assert.match(await text('#counts'),/1 conexões/);
 await saved();
 const previousDocument=await run('performance.timeOrigin');
 await send('Page.reload');
 await waitFor(async()=>await run('performance.timeOrigin')!==previousDocument&&
  /2 componentes.*1 conexões/.test(await text('#counts')??'')&&
  await text('#save')==='Salvo localmente','restauração após recarregar');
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
 assert.deepEqual(messages,[]);
 console.log('Fluxo Chromium e integração IndexedDB concluídos.');
} finally {
 if(browser&&browser.exitCode===null&&browser.signalCode===null){
  const exited=new Promise(resolve=>browser.once('exit',resolve));
  browser.kill();
  await Promise.race([exited,delay(1500)]);
 }
 server.close();
 await rm(temporary,{recursive:true,force:true});
}
