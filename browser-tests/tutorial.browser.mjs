import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME={'.css':'text/css','.html':'text/html','.js':'text/javascript','.json':'application/json','.geojson':'application/geo+json','.svg':'image/svg+xml','.png':'image/png'};
const server=http.createServer((req,res)=>{const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);const file=path.resolve(ROOT,pathname==='/'?'index.html':pathname.slice(1));if(!file.startsWith(`${ROOT}${path.sep}`)&&file!==path.join(ROOT,'index.html'))return res.writeHead(403).end();fs.readFile(file,(error,data)=>{if(error)return res.writeHead(404).end();res.writeHead(200,{'content-type':MIME[path.extname(file)]||'application/octet-stream'}).end(data);});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
const engine=process.env.TUTORIAL_BROWSER==='webkit'?webkit:chromium;const browser=await engine.launch({headless:true});
async function open({width=1280,height=800,lang='en',storage,query='',colorScheme='light',textSize,reducedMotion='no-preference'}={}){const context=await browser.newContext({viewport:{width,height},colorScheme,reducedMotion});if(storage!==undefined)await context.addInitScript(v=>localStorage.setItem('madrid-lens-tutorial-v1',v),storage);const page=await context.newPage();page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());await page.goto(`http://127.0.0.1:${port}/?lang=${lang}${query}`,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.MadridLensTutorial&&document.querySelector('#map .leaflet-pane'));if(textSize)await page.evaluate(value=>{const select=document.querySelector('#textSizeSelect');select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));},textSize);return {page,context,errors};}
const start=async p=>{await p.locator('#tutorialHelpButton').click();await p.locator('#tutorialGuide').waitFor();};
const snapshot=p=>p.evaluate(()=>({url:location.href,mode:document.querySelector('#analysisPanel').dataset.mode,radius:document.querySelector('#radiusSlider').value,layers:[...document.querySelectorAll('[data-layer]')].filter(e=>e.checked).map(e=>e.dataset.layer),search:document.querySelector('#geoSearchPanel').dataset.open,question:window.__QUESTION_EXPLORER_TEST__?.snapshot()}));
const reviewShot=async(page,name)=>{if(process.env.TUTORIAL_CAPTURE_DIR)await page.screenshot({path:path.join(process.env.TUTORIAL_CAPTURE_DIR,`${name}.png`)});};

test('legacy preferences, first visit and shared links',async()=>{const a=await open();await a.page.locator('#tutorialInvite').waitFor();await a.page.locator('[data-tutorial-later]').click();assert.equal(await a.page.evaluate(()=>localStorage.getItem('madrid-lens-tutorial-v1')),'1:dismissed');await a.context.close();for(const storage of ['1:dismissed','1:completed']){const b=await open({storage});await b.page.waitForTimeout(300);assert.equal(await b.page.locator('#tutorialInvite').count(),0);await start(b.page);assert.match(await b.page.locator('#tutorialGuide').textContent(),/1 of 9/);await b.context.close();}const c=await open({query:'&v=1'});await c.page.waitForTimeout(300);assert.equal(await c.page.locator('#tutorialInvite').count(),0);await c.context.close();});

test('chapters, progress, language, focus and state safety',async()=>{const {page,context,errors}=await open({storage:'1:completed'});await page.waitForFunction(()=>new URL(location.href).searchParams.has('v'));await page.waitForTimeout(300);const before=await snapshot(page);await start(page);assert.equal(await page.locator('#tutorialGuide').getAttribute('role'),'dialog');assert.equal(await page.locator('#tutorialGuide').getAttribute('aria-modal'),'false');assert.match(await page.locator('.tutorial-progress').textContent(),/1 of 9/);await page.locator('[data-tutorial-next]').click();await page.locator('[data-tutorial-back]').click();assert.match(await page.locator('#tutorialTitle').textContent(),/What happens/);await page.locator('[data-tutorial-chapters]').click();for(const ch of ['intro','spatial','research','evidence'])assert.equal(await page.locator(`[data-chapter="${ch}"]`).count(),1);await page.locator('[data-chapter="research"]').click();assert.match(await page.locator('.tutorial-progress').textContent(),/Research Lab/);assert.match(await page.locator('#tutorialGuide').textContent(),/SOLWEIG/);await page.locator('[data-tutorial-chapters]').click();await page.locator('[data-chapter="evidence"]').click();assert.match(await page.locator('#tutorialGuide').textContent(),/published zero/);await page.keyboard.press('Escape');assert.equal(await page.locator('#tutorialGuide').count(),0);assert.equal(await page.evaluate(()=>document.activeElement?.id),'tutorialHelpButton');assert.deepEqual(await snapshot(page),before);assert.deepEqual(errors,[]);await context.close();});

test('completion, restart and large dark mobile text',async()=>{const {page,context}=await open({width:390,height:844,storage:'1:dismissed',colorScheme:'dark',textSize:'large'});await start(page);for(let i=0;i<9;i++){await page.locator('[data-tutorial-next]').click();if(i===5)await reviewShot(page,'phone-large-dark');}assert.match(await page.locator('#tutorialTitle').textContent(),/Now make/);await page.locator('[data-tutorial-replay]').click();assert.match(await page.locator('.tutorial-progress').textContent(),/1 of 9/);for(let i=0;i<9;i++)await page.locator('[data-tutorial-next]').click();await page.locator('[data-tutorial-chapters]').click();await page.locator('[data-chapter="spatial"]').click();assert.match(await page.locator('.tutorial-progress').textContent(),/Spatial analysis/);await page.locator('[data-tutorial-close]').click();await start(page);for(let i=0;i<9;i++)await page.locator('[data-tutorial-next]').click();await page.locator('[data-tutorial-finish]').click();assert.equal(await page.evaluate(()=>localStorage.getItem('madrid-lens-tutorial-v1')),'1:completed');await context.close();});

test('projected spotlight, responsive containment and cleanup',async()=>{for(const [width,height] of [[1440,900],[1280,800],[1024,768],[768,1024],[390,844],[360,640],[844,390]]){const {page,context,errors}=await open({width,height,storage:'1:completed'});await start(page);await page.waitForFunction(()=>!!document.querySelector('#tutorialSpotlight mask path'));const info=await page.evaluate(()=>{const api=window.MadridLensTutorial,g=api.geographyPath(),card=document.querySelector('#tutorialGuide').getBoundingClientRect(),svg=document.querySelector('#tutorialSpotlight');return {geometry:!!g,vertices:g?.d.match(/L/g)?.length||0,mask:!!svg.querySelector('mask path'),card:{left:card.left,right:card.right,top:card.top,bottom:card.bottom},viewport:{w:innerWidth,h:innerHeight}};});assert.equal(info.geometry,true,`${width} projected geometry`);assert.ok(info.vertices>=90);assert.equal(info.mask,true);assert.ok(info.card.left>=0&&info.card.right<=width+1&&info.card.top>=0&&info.card.bottom<=height+1,`${width} card contained ${JSON.stringify(info.card)}`);await page.locator('[data-tutorial-next]').click();await page.locator('[data-tutorial-close]').click();assert.equal(await page.locator('#tutorialSpotlight').count(),0);assert.deepEqual(errors,[]);await context.close();}});

test('spotlight reuses the SVG and animates only between navigation steps',async()=>{
  const {page,context}=await open({storage:'1:completed',width:1440,height:900});
  await start(page);
  await page.waitForFunction(()=>!!document.querySelector('#tutorialSpotlight mask path'));
  await page.evaluate(()=>window.__tutorialSvg=document.querySelector('#tutorialSpotlight'));
  await page.locator('[data-tutorial-next]').click();
  await page.waitForFunction(()=>document.querySelectorAll('#tutorialSpotlight [data-tutorial-visual]').length===2);
  await page.waitForTimeout(90);
  assert.equal(await page.evaluate(()=>document.querySelector('#tutorialSpotlight')===window.__tutorialSvg),true);
  await reviewShot(page,'transition-crossfade');
  await page.waitForFunction(()=>document.querySelectorAll('#tutorialSpotlight [data-tutorial-visual]').length===1);
  const fromX=await page.locator('#tutorialSpotlight [data-tutorial-hole]').getAttribute('x');
  await page.evaluate(()=>{
    window.__tutorialMotionSamples=[];
    window.__tutorialMotionObserver=new MutationObserver(()=>{
      const x=Number(document.querySelector('#tutorialSpotlight [data-tutorial-hole]')?.getAttribute('x'));
      if(Number.isFinite(x))window.__tutorialMotionSamples.push(x);
    });
    window.__tutorialMotionObserver.observe(document.querySelector('#tutorialSpotlight'),{subtree:true,childList:true,attributes:true,attributeFilter:['x']});
  });
  await page.locator('[data-tutorial-next]').click();
  await page.waitForFunction(()=>window.__tutorialMotionSamples.length>1);
  assert.equal(await page.evaluate(()=>document.querySelector('#tutorialSpotlight')===window.__tutorialSvg),true);
  await reviewShot(page,'transition-rectangle');
  await page.waitForFunction(()=>document.querySelectorAll('#tutorialSpotlight [data-tutorial-visual]').length===1&&document.querySelector('#tutorialSpotlight [data-tutorial-hole]'));
  await page.waitForTimeout(220);
  const endX=await page.locator('#tutorialSpotlight [data-tutorial-hole]').getAttribute('x');
  const samples=await page.evaluate(()=>{window.__tutorialMotionObserver.disconnect();return window.__tutorialMotionSamples;});
  assert.ok(samples.some(x=>x>Math.min(Number(fromX),Number(endX))&&x<Math.max(Number(fromX),Number(endX))),JSON.stringify({fromX,endX,samples}));
  assert.equal(await page.locator('#tutorialSpotlight [data-tutorial-visual]').count(),1);
  await context.close();
});

test('reduced motion presents the next spotlight without interpolation',async()=>{
  const {page,context}=await open({storage:'1:completed',reducedMotion:'reduce'});
  await start(page);
  await page.waitForFunction(()=>!!document.querySelector('#tutorialSpotlight mask path'));
  await page.locator('[data-tutorial-next]').click();
  await page.waitForFunction(()=>!!document.querySelector('#tutorialSpotlight [data-tutorial-hole]'));
  assert.equal(await page.locator('#tutorialSpotlight [data-tutorial-visual]').count(),1);
  await context.close();
});

test('chapter selector survives orientation, large text and language changes',async()=>{
  const {page,context}=await open({storage:'1:completed',width:390,height:844,textSize:'large'});
  await start(page);
  await page.locator('[data-tutorial-next]').click();
  await page.locator('[data-tutorial-chapters]').click();
  const prior=await page.evaluate(()=>window.MadridLensTutorial.currentStepId());
  await page.setViewportSize({width:844,height:390});
  await page.waitForTimeout(50);
  let box=await page.locator('#tutorialGuide').boundingBox();
  assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=845&&box.y+box.height<=391,JSON.stringify(box));
  await reviewShot(page,'chapters-landscape');
  await page.locator('#languageSelect').selectOption('es');
  assert.equal(await page.locator('.tutorial-chapter-list [data-chapter]').count(),4);
  assert.match(await page.locator('#tutorialTitle').textContent(),/Elegir capítulo/);
  assert.equal(await page.evaluate(()=>window.MadridLensTutorial.currentStepId()),prior);
  box=await page.locator('#tutorialGuide').boundingBox();
  assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=845&&box.y+box.height<=391,JSON.stringify(box));
  await reviewShot(page,'chapters-spanish');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#tutorialGuide').count(),0);
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'tutorialHelpButton');
  await context.close();
});

test('research steps keep their identities across late mount and disappearing controls',async()=>{
  const {page,context}=await open({storage:'1:completed'});
  await page.waitForFunction(()=>document.querySelector('[data-net-ev="rail"]')&&document.querySelector('.reach-rail'));
  await page.evaluate(()=>{
    window.__researchRows=[document.querySelector('[data-net-ev="rail"]'),document.querySelector('.reach-rail')];
    window.__researchRows.forEach(row=>row.remove());
  });
  await start(page);
  await page.locator('[data-tutorial-chapters]').click();
  await page.locator('[data-chapter="research"]').click();
  assert.match(await page.locator('.tutorial-progress').textContent(),/1 of 2/);
  await page.evaluate(()=>window.__researchRows.forEach(row=>document.querySelector('[data-rail-group="research"] .rail-group-content').append(row)));
  await page.locator('[data-tutorial-next]').click();
  assert.equal(await page.evaluate(()=>window.MadridLensTutorial.currentStepId()),'context');
  assert.match(await page.locator('.tutorial-progress').textContent(),/2 of 2/);
  await page.locator('[data-tutorial-chapters]').click();
  await page.locator('[data-chapter="research"]').click();
  assert.match(await page.locator('.tutorial-progress').textContent(),/1 of 4/);
  await page.locator('[data-tutorial-next]').click();
  assert.equal(await page.evaluate(()=>window.MadridLensTutorial.currentStepId()),'gap');
  await page.evaluate(()=>document.querySelector('[data-net-ev="rail"]').remove());
  await page.locator('#tutorialGuide').evaluate(e=>e.dispatchEvent(new Event('transitionend',{bubbles:true})));
  assert.match(await page.locator('#tutorialGuide').textContent(),/straight line/);
  await page.waitForFunction(()=>!document.querySelector('#tutorialGuide .tutorial-fallback').hidden);
  assert.match(await page.locator('.tutorial-progress').textContent(),/2 of 4/);
  await page.locator('[data-tutorial-next]').click();
  assert.equal(await page.evaluate(()=>window.MadridLensTutorial.currentStepId()),'reach');
  await context.close();
});

test('chapter count updates when public research controls mount late',async()=>{
  const {page,context}=await open({storage:'1:completed'});
  await page.waitForFunction(()=>document.querySelector('[data-net-ev="rail"]')&&document.querySelector('.reach-rail'));
  await page.evaluate(()=>{window.__lateRows=[document.querySelector('[data-net-ev="rail"]'),document.querySelector('.reach-rail')];window.__lateRows.forEach(row=>row.remove());});
  await start(page);
  await page.locator('[data-tutorial-chapters]').click();
  assert.equal(await page.locator('[data-chapter="research"] small').textContent(),'2');
  await page.evaluate(()=>window.__lateRows.forEach(row=>document.querySelector('[data-rail-group="research"] .rail-group-content').append(row)));
  await page.waitForFunction(()=>document.querySelector('[data-chapter="research"] small').textContent==='4');
  await page.locator('[data-chapter="research"]').click();
  assert.match(await page.locator('.tutorial-progress').textContent(),/1 of 4/);
  await context.close();
});

test('closed mobile layers drawer still gives research steps a visible target',async()=>{
  const {page,context}=await open({storage:'1:completed',width:390,height:844});
  await page.waitForFunction(()=>document.querySelector('[data-net-ev="rail"]')&&document.querySelector('.reach-rail'));
  await start(page);
  await page.locator('[data-tutorial-chapters]').click();
  await page.locator('[data-chapter="research"]').click();
  assert.equal(await page.locator('#mobileLayersButton').isVisible(),true);
  assert.equal(await page.locator('.tutorial-mobile-hint').isVisible(),true);
  await reviewShot(page,'research-mobile');
  await page.locator('[data-tutorial-next]').click();
  assert.equal(await page.evaluate(()=>window.MadridLensTutorial.currentStepId()),'gap');
  assert.equal(await page.locator('.tutorial-mobile-hint').isVisible(),true);
  await context.close();
});

test('polygon spotlight follows the authoritative ring',async()=>{
  const {page,context}=await open({storage:'1:completed',query:'&haloRegressionTest=1'});
  const ring=[{lat:40.410,lon:-3.700},{lat:40.418,lon:-3.700},{lat:40.418,lon:-3.685},{lat:40.410,lon:-3.685}];
  await page.waitForFunction(()=>typeof window.__addVertex==='function');
  await page.evaluate(vertices=>{
    document.querySelector('#geometryModePolygon').click();
    document.querySelector('#polygonDrawButton').click();
    vertices.forEach(vertex=>window.__addVertex(vertex));
    document.querySelector('#polygonFinishButton').click();
  },ring);
  await page.waitForFunction(()=>window.__geometryKind()==='POLYGON');
  await start(page);
  await page.waitForFunction(()=>!!document.querySelector('#tutorialSpotlight mask path'));
  const shape=await page.evaluate(()=>({ring:window.__ring(),path:document.querySelector('#tutorialSpotlight mask path').getAttribute('d')}));
  assert.deepEqual(shape.ring,ring);
  assert.equal((shape.path.match(/L/g)||[]).length,ring.length-1);
  await reviewShot(page,'polygon-spotlight');
  await context.close();
});

test('City uses an honest map fallback',async()=>{const {page,context}=await open({storage:'1:completed'});await page.locator('#modeCityButton').click();await start(page);assert.equal(await page.evaluate(()=>window.MadridLensTutorial.geographyPath()),null);await page.waitForFunction(()=>!!document.querySelector('#tutorialSpotlight mask rect[fill="black"]'));assert.equal(await page.locator('#tutorialSpotlight mask rect[fill="black"]').count(),1);await context.close();});

test('research reveal uses the pilot control and restores the rail',async()=>{const {page,context}=await open({storage:'1:completed',width:1280,height:800});const before=await page.locator('#layerRail').evaluate(e=>e.scrollTop);await start(page);await page.locator('[data-tutorial-chapters]').click();await page.locator('[data-chapter="research"]').click();await page.waitForFunction(()=>!!document.querySelector('#tutorialSpotlight mask rect[fill="black"]'));const focused=await page.evaluate(()=>{const r=document.querySelector('#hatiFrameButton').getBoundingClientRect();return {top:r.top,bottom:r.bottom,open:document.querySelector('[data-rail-group="research"]').open,mask:!!document.querySelector('#tutorialSpotlight mask rect[fill="black"]')};});assert.ok(focused.top>=0&&focused.bottom<=800&&focused.open&&focused.mask,JSON.stringify(focused));await page.locator('[data-tutorial-close]').click();assert.equal(await page.locator('#layerRail').evaluate(e=>e.scrollTop),before);await context.close();});

test('conditional research and bilingual copy',async()=>{const {page,context}=await open({storage:'1:completed',lang:'es'});await start(page);assert.match(await page.locator('#tutorialGuide').textContent(),/¿Qué ocurre alrededor/);await page.locator('[data-tutorial-chapters]').click();await page.locator('[data-chapter="research"]').click();assert.match(await page.locator('#tutorialGuide').textContent(),/21 de agosto de 2023/);const count=await page.evaluate(()=>window.MadridLensTutorial.available('research').length);assert.ok(count>=2&&count<=4);await context.close();});

test('capture Guided Experience review states',async t=>{const out=process.env.TUTORIAL_CAPTURE_DIR;if(!out)return t.skip();fs.mkdirSync(out,{recursive:true});const phase=process.env.TUTORIAL_CAPTURE_PHASE||'after';const shots=phase==='before'?[['desktop-lens',1440,900,'intro',0],['phone-place',390,844,'intro',1]]:[['desktop-lens',1440,900,'intro',0],['desktop-search',1440,900,'intro',1],['phone-lens',390,844,'intro',0],['phone-search',390,844,'intro',1],['phone-dark',390,844,'intro',0,'dark'],['phone-landscape',844,390,'intro',0],['research-lab',1280,800,'research',0],['research-network',1280,800,'research',1],['tablet-lens',768,1024,'intro',0]];for(const [name,width,height,ch,step,colorScheme] of shots){const {page,context}=await open({width,height,storage:'1:completed',colorScheme:colorScheme||'light'});await start(page);if(ch!=='intro'){await page.locator('[data-tutorial-chapters]').click();await page.locator(`[data-chapter="${ch}"]`).click();}for(let i=0;i<step;i++)await page.locator('[data-tutorial-next]').click();await page.waitForTimeout(80);await page.screenshot({path:path.join(out,`${name}.png`)});await context.close();}});

test.after(async()=>{await browser.close();await new Promise(r=>server.close(r));});
