// Actual Settings-handler contract tests with a minimal DOM/storage fixture.
// No model is downloaded or inferred; this does not measure model quality.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

const source=name=>fs.readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8');
const newtab=source('newtab');
const start=newtab.indexOf('async function wireLocalAI() {');
const end=newtab.indexOf('\nlet advancedSettingsInitialized',start);
assert(start>=0&&end>start,'The real Settings wiring function must be available');
const wiring=newtab.slice(start,end);

function fixture(storage={async get(){return {};},async set(){}}){
  const elements=new Map();
  for(const id of ['local-ai-load-btn','local-ai-unload-btn','local-ai-status','local-ai-progress-bar','local-ai-progress-fill','local-ai-run-btn','local-ai-cancel-btn','local-ai-input','local-ai-output','local-ai-mode','local-ai-context-btn','local-ai-context-status','local-ai-profile','local-ai-profile-detail','bookmark-model-evaluation']){
    const classes=new Set();
    elements.set(id,{value:'',textContent:'',disabled:false,style:{},classList:{
      add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name),
      toggle(name,force){const enabled=force??!classes.has(name);if(enabled)classes.add(name);else classes.delete(name);return enabled;},
    }});
  }
  // Evaluation UI is already mounted; its own handler has separate tests.
  const context=vm.createContext({console,navigator:{gpu:{}},window:{},chrome:{storage:{local:storage}},document:{getElementById:id=>elements.get(id)||null}});
  vm.runInContext(source('local-ai'),context);
  vm.runInContext(wiring,context);
  const ai=vm.runInContext('LocalAI',context);
  const element=id=>elements.get(id);
  const wire=async()=>{await vm.runInContext('wireLocalAI()',context);await Promise.resolve();};
  const snapshot=()=>({profileId:ai.profileId,modelId:ai.MODEL_ID,selected:element('local-ai-profile').value,detail:element('local-ai-profile-detail').textContent,download:element('local-ai-load-btn').textContent});
  return {ai,element,wire,snapshot};
}

test('actual profile handler preserves the displayed download target after a rejected preference write',async()=>{
  let writes=0;
  const f=fixture({async get(){return {hq_local_ai_profile_v1:'balanced'};},async set(){writes++;throw Error('Synthetic preference write denied');}});
  await f.wire();const before=f.snapshot(),select=f.element('local-ai-profile');
  select.value='math';await select.onchange({target:select});
  assert.equal(writes,1);assert.deepEqual(f.snapshot(),before);
  assert.match(f.element('local-ai-status').textContent,/Synthetic preference write denied/);
  assert.equal(select.disabled,false);assert.equal(f.ai._selecting,false);assert.equal(f.ai._engine,null);
});

test('actual reentrant profile handlers keep dropdown and download labels aligned with the persisted selection',async()=>{
  let release;const pending=new Promise(resolve=>{release=resolve;}),writes=[];
  const f=fixture({async get(){return {};},async set(value){writes.push(value);await pending;}});
  await f.wire();const select=f.element('local-ai-profile');
  select.value='balanced';const first=select.onchange({target:select});
  try{
    assert.equal(select.disabled,true);assert.equal(f.ai._selecting,true);
    // Exercise defensive reentrancy even though native input is now disabled.
    select.value='math';await select.onchange({target:select});
    assert.equal(writes.length,1);assert.equal(select.disabled,true);assert.equal(f.ai.profileId,'fast');
    assert.match(f.element('local-ai-status').textContent,/profile operation.*progress/);
  }finally{release();await first;}
  assert.equal(writes[0][f.ai.PROFILE_KEY],'balanced');
  assert.equal(f.ai.profileId,'balanced');assert.equal(f.ai.MODEL_ID,f.ai.MODEL_PROFILES.balanced.id);
  assert.equal(select.value,'balanced');assert.equal(select.disabled,false);assert.equal(f.ai._selecting,false);
  assert.match(f.element('local-ai-profile-detail').textContent,/better multi-step planning/);
  assert.equal(f.element('local-ai-load-btn').textContent,`Download & load ${f.ai.MODEL_PROFILES.balanced.label}`);
  assert.equal(f.ai._engine,null);
});

test('actual Settings reinitialization preserves a loaded model without restoring storage over its profile',async()=>{
  let reads=0,writes=0;
  const f=fixture({async get(){reads++;return {hq_local_ai_profile_v1:'balanced'};},async set(){writes++;}});
  await f.wire();const priorReads=reads;
  const engine={syntheticSession:true};f.ai.profileId='math';f.ai.MODEL_ID=f.ai.MODEL_PROFILES.math.id;f.ai._engine=engine;
  f.element('local-ai-input').value='Synthetic input retained';
  await f.wire();
  assert.equal(reads,priorReads);assert.equal(writes,0);assert.equal(f.ai._engine,engine);
  assert.equal(f.ai.profileId,'math');assert.equal(f.ai.MODEL_ID,f.ai.MODEL_PROFILES.math.id);
  assert.equal(f.element('local-ai-profile').value,'math');assert.equal(f.element('local-ai-profile').disabled,true);
  assert.match(f.element('local-ai-status').textContent,/Ready — Math/);
  assert.equal(f.element('local-ai-load-btn').classList.contains('hidden'),true);
  assert.equal(f.element('local-ai-unload-btn').classList.contains('hidden'),false);
  assert.equal(f.element('local-ai-run-btn').disabled,false);
  assert.equal(typeof f.element('local-ai-unload-btn').onclick,'function');
  assert.equal(f.element('local-ai-input').value,'Synthetic input retained');
});
