import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const entry=fs.readFileSync(new URL('../js/newtab.js',import.meta.url),'utf8');
const helper=entry.slice(entry.indexOf('async function restoreApprovedWorkspaceBackup('),entry.indexOf('// Shows the passphrase modal'));
function fixture(){
  const data={},writes=[];let queue=Promise.resolve();
  const ctx=vm.createContext({structuredClone,crypto:webcrypto,Date,navigator:{locks:{request(name,run){assert.equal(name,'hq-planning-write');const p=queue.then(run);queue=p.catch(()=>{});return p;}}},chrome:{storage:{local:{async get(keys){return Object.fromEntries(keys.map(key=>[key,structuredClone(data[key])]));},async set(values){writes.push(structuredClone(values));Object.assign(data,structuredClone(values));}}}}});
  vm.runInContext(fs.readFileSync(new URL('../js/calendar-repository.js',import.meta.url),'utf8')+'\n'+fs.readFileSync(new URL('../js/backup-policy.js',import.meta.url),'utf8')+'\n'+helper+'\nthis.repo=CalendarRepository;this.restore=restoreApprovedWorkspaceBackup;',ctx);
  return {data,writes,ctx,repo:ctx.repo,restore:ctx.restore};
}
test('actual backup restore writer invalidates previously reviewed calendar revisions',async()=>{
  const f=fixture();await f.repo.addLegacy('2026-11-30','Before');
  const revision=f.data.hq_calendar_revision_v1,approved={hq_calendar_events:{'2026-11-30':['Restored']}};
  await f.restore(approved);assert.equal(f.data.hq_calendar_revision_v1,revision+1);assert.equal(approved.hq_calendar_revision_v1,undefined);
  const before=structuredClone(f.data),count=f.writes.length;
  await assert.rejects(f.repo.transaction([{type:'assertRevision',revision},{type:'addLegacy',dateKey:'2026-11-30',text:'Stale plan'}]),/changed after preview/);
  assert.deepEqual(f.data,before);assert.equal(f.writes.length,count);
});
test('actual restore writer rejects malformed effective calendar maps before any write',async()=>{
  for(const value of [null,[],42,'bad'])for(const full of [false,true]){
    const f=fixture();await f.repo.addLegacy('2026-12-02','Retain');const before=structuredClone(f.data),count=f.writes.length;
    const approved={hq_calendar_details_v2:value};if(full){approved.hq_calendar_events={'2026-12-02':['Replace']};approved.hq_calendar_entry_ids_v1={};}
    await assert.rejects(f.restore(approved),/Calendar backup/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,count);
  }
  for(const [corrupt,approved]of [[{hq_calendar_events:{bad:['Old']}},{hq_calendar_details_v2:{}}],[{hq_calendar_entry_ids_v1:{'2026-12-02':'bad'}},{hq_calendar_events:{}}],[{hq_calendar_details_v2:null},{hq_calendar_events:{}}],[{hq_calendar_details_v2:{event:{occurrences:[null]}}},{hq_calendar_events:{}}]]){
    const f=fixture();Object.assign(f.data,corrupt);const before=structuredClone(f.data);await assert.rejects(f.restore(approved));assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});
test('valid partial Calendar restoration preserves unrelated collections and can repair a malformed replaced map',async()=>{
  const f=fixture();await f.repo.addLegacy('2026-12-02','Retain');const events=structuredClone(f.data.hq_calendar_events),ids=structuredClone(f.data.hq_calendar_entry_ids_v1);
  f.data.hq_calendar_details_v2=null;await f.restore({hq_calendar_details_v2:{}});assert.deepEqual(f.data.hq_calendar_events,events);assert.deepEqual(f.data.hq_calendar_entry_ids_v1,ids);await assert.doesNotReject(f.repo.readState());
  const g=fixture();g.data.hq_calendar_details_v2=null;await g.restore({hq_notes:'Unrelated note'});assert.equal(g.data.hq_notes,'Unrelated note');assert.equal(g.data.hq_calendar_details_v2,null);
});
test('restoring only unrelated notes does not invalidate a calendar preview',async()=>{
  const f=fixture();f.data.hq_calendar_revision_v1=4;await f.restore({hq_notes:'Synthetic notes'});assert.equal(f.data.hq_calendar_revision_v1,4);assert.equal(f.data.hq_notes,'Synthetic notes');
});
test('each calendar collection advances revision and paired or corrupt state fails without writes',async()=>{
  for(const key of ['hq_calendar_events','hq_calendar_details_v2','hq_calendar_entry_ids_v1']){const f=fixture();await f.restore({[key]:{}});assert.equal(f.data.hq_calendar_revision_v1,1);}
  for(const state of [{hq_planning_pair_v2:{token:'synthetic'}},{hq_calendar_revision_v1:-1},{hq_calendar_revision_v1:'4'},{hq_calendar_revision_v1:Number.MAX_SAFE_INTEGER}]){const f=fixture();Object.assign(f.data,state);const before=structuredClone(f.data);await assert.rejects(f.restore({hq_calendar_events:{}}));assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);}
  assert(entry.includes('await restoreApprovedWorkspaceBackup(approved);'));
});
