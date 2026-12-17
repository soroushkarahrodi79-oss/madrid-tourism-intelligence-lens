import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import tutorial from '../js/tutorial.js';
const read=p=>fs.readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const source=read('js/tutorial.js'),css=read('css/app.css'),html=read('index.html');

test('legacy preference and bilingual progressive chapter coverage',()=>{
  assert.equal(tutorial.STORAGE_KEY,'madrid-lens-tutorial-v1');
  assert.equal(tutorial.VERSION,'1');
  assert.equal(tutorial.STEP_COUNT,9);
  assert.equal(tutorial.STEPS.filter(s=>s.chapter==='intro').length,9);
  for(const chapter of ['intro','spatial','research','evidence'])assert.ok(tutorial.STEPS.some(s=>s.chapter===chapter));
  for(const step of tutorial.STEPS){assert.ok(step.id&&step.target&&step.en?.[0]&&step.en?.[1]&&step.es?.[0]&&step.es?.[1],step.id);}
  for(const lang of ['en','es'])for(const key of ['start','later','choose','back','next','skip','close','progress','unavailable'])assert.ok(tutorial.COPY[lang][key],`${lang}.${key}`);
});

test('scientific claims stay bounded to the public features',()=>{
  const text=tutorial.STEPS.flatMap(s=>[...s.en,...s.es]).join(' ');
  for(const term of ['SOLWEIG','UTCI','2023','300','500','800','San Isidro','OpenStreetMap','not residents','no son necesariamente turistas','not live','published zero'])assert.ok(text.includes(term),term);
  for(const code of ['M1','M2','M3','K11','K13'])assert.doesNotMatch(text,new RegExp(`\\b${code}\\b`));
  assert.doesNotMatch(text,/Urban What If/);
});

test('guide is visual and does not invoke analytical changes or export paths',()=>{
  assert.match(html,/id="tutorialHelpButton"/);
  assert.match(html,/js\/tutorial\.js\?v=20261217-guided-v2-refine/);
  for(const forbidden of ['setMode(','setBasemap(','setLayerVisible(','setLensRadius(','map.setView(','createQuestionDossier(','.ask(','URL.createObjectURL(','history.replaceState('])assert.equal(source.includes(forbidden),false,forbidden);
  assert.match(source,/activeAnalysisGeometry/);
  assert.match(source,/latLngToContainerPoint/);
  assert.match(source,/ResizeObserver/);
  assert.match(source,/visualViewport/);
  assert.match(source,/cancelAnimationFrame/);
});

test('spotlight, compact sheet and accessibility fallbacks use existing tokens',()=>{
  assert.match(css,/#tutorialSpotlight/);
  assert.match(css,/tutorial-guide-mobile/);
  assert.match(css,/forced-colors:active/);
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(css,/focus-visible/);
  assert.match(source,/aria-modal/,'nonmodal dialog semantics');
  assert.match(source,/aria-live/);
});
