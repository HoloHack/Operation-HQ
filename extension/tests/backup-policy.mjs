import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const ctx=vm.createContext({Date,Object,JSON,Array});vm.runInContext(fs.readFileSync(new URL('../js/backup-policy.js',import.meta.url),'utf8'),ctx);const policy=vm.runInContext('BackupPolicy',ctx);
test('plaintext backups omit credentials, PIN, pairing tokens and bookmark ownership',()=>{const input={hq_tasks:[{id:'1',text:'Maths',priority:'high',provider:{api_key:'NESTED-SECRET'}}],hq_privacy_pin:'1234',hq_key_claude:'SECRET',hq_spotify_refresh_token:'REFRESH',hq_bookmark_managed_folders_v2:{ids:['user']},hq_planning_pair_v2:{token:'PAIR',accountId:'alice',snapshot:{notes:{plain:'My notes'}}}};const result=policy.select(input),json=JSON.stringify(result);for(const secret of ['NESTED-SECRET','1234','SECRET','REFRESH','PAIR','managed_folders'])assert(!json.includes(secret));assert.equal(result.hq_tasks[0].text,'Maths');assert.equal(result.hq_paired_planning_backup_v2.notes.plain,'My notes');});
test('legacy and new envelopes restore data but not control or auth state',()=>{const data={hq_tasks:[{id:'1',text:'Do work'}],hq_bulk_sort_active:true,hq_planning_pair_v2:{token:'unsafe',snapshot:{}}};const value=policy.restore({format:'operation-hq-workspace',version:1,data});assert.equal(value.hq_tasks.length,1);assert.equal(value.hq_bulk_sort_active,undefined);assert.equal(value.hq_planning_pair_v2,undefined);assert.equal(policy.restore(data).hq_tasks[0].id,'1');});
test('reserved-looking task IDs remain values rather than object keys during backup restoration',()=>{
 const tasks=['constructor','prototype','__proto__','x'.repeat(201)].map(id=>({id,text:'Maths practice',done:false,priority:'high'}));
 const restored=policy.restore({format:'operation-hq-workspace',data:{hq_tasks:tasks}});
 assert.deepEqual(JSON.parse(JSON.stringify(restored.hq_tasks)),tasks);
 assert.equal(Object.getPrototypeOf(Object.getPrototypeOf(restored)),null);assert.deepEqual(Object.keys(restored),['hq_tasks']);
 for(const id of [null,42,''])assert.throws(()=>policy.restore({hq_tasks:[{id,text:'Invalid task'}]}),/Task backup/);
});
test('invalid and oversized task/calendar backups fail before mutation',()=>{for(const data of [null,[],{hq_tasks:[{}]},{hq_tasks:Array(2001).fill({id:'1',text:'Work'})},{hq_calendar_events:{'2026-02-30':['Wrong']}},{hq_calendar_events:{'2026-10-13':['x'.repeat(501)]}},{hq_notes_document_v2:{version:2,plain:'Only text'}}])assert.throws(()=>policy.restore(data));});
test('malformed calendar identifier backups reject before a restore writer can run',()=>{
 let writes=0;const write=input=>{const approved=policy.restore(input);writes++;return approved;};
 for(const ids of [null,[],42,'ids',{'2026-11-30':'x'},{'2026-11-30':{}},{'2026-02-30':['legacy:a']},{'bad':['legacy:a']},{'2026-11-30':['']},{'2026-11-30':[null]},{'2026-11-30':[1]},{'2026-11-30':['x'.repeat(201)]},{'2026-11-30':['constructor']},{'2026-11-30':Array(3001).fill('legacy:a')}])assert.throws(()=>write({hq_calendar_entry_ids_v1:ids}),/identifier backup/);
 assert.equal(writes,0);
});
test('valid exported identifiers round-trip while legacy missing rows and short rows remain supported',()=>{
 for(const ids of [undefined,{}, {'2026-11-30':[]},{'2026-11-30':['legacy:a']},{'2026-11-30':['legacy:a','event:club:0']}]){
  const data={hq_calendar_events:{'2026-11-30':['Maths','Club'],'2026-12-01':['Study']}};if(ids!==undefined)data.hq_calendar_entry_ids_v1=ids;
  const exported=policy.select(data),result=policy.restore({format:'operation-hq-workspace',version:1,data:JSON.parse(JSON.stringify(exported))});assert.equal(JSON.stringify(result),JSON.stringify(data));
 }
});
test('details-only and full backups reject non-plain Calendar maps before cleaning or writing',()=>{
 let writes=0;const write=input=>{const approved=policy.restore(input);writes++;return approved;};
 for(const details of [null,[],42,'bad',new Date(),new Map(),Object.create({inherited:true})])for(const full of [false,true]){
  const data={hq_calendar_details_v2:details};if(full){data.hq_calendar_events={'2026-12-02':['Valid']};data.hq_calendar_entry_ids_v1={};}assert.throws(()=>write(data),/Calendar backup/);
 }
 for(const occurrences of [[null],[{}],[{dateKey:'2026-02-30',text:'Bad date'}],[{dateKey:'2026-12-02',text:42}]])assert.throws(()=>write({hq_calendar_details_v2:{event:{occurrences}}}),/Calendar backup/);
 assert.equal(writes,0);
});
test('valid Calendar details and optional legacy collections round-trip without fabricated data',()=>{
 const data={hq_calendar_details_v2:{club:{id:'club',start:'16:00',end:'17:00',occurrences:[{dateKey:'2026-12-02',text:'Club'}]}},hq_calendar_events:{'2026-12-02':['Club']}};
 assert.deepEqual(JSON.parse(JSON.stringify(policy.restore({format:'operation-hq-workspace',data}))),data);assert.equal(JSON.stringify(policy.restore({hq_calendar_details_v2:{}})),JSON.stringify({hq_calendar_details_v2:{}}));
});
test('every Calendar detail event needs a plain record and an occurrences array before restore',()=>{
 let writes=0;const write=input=>{const approved=policy.restore(input);writes++;return approved;};
 for(const event of [{},42,null,[],{occurrences:'x'},{occurrences:null},{occurrences:{}},new Date(),Object.create({occurrences:[]})])for(const full of [false,true]){
  const data={hq_calendar_details_v2:{event}};if(full){data.hq_calendar_events={'2030-01-01':['Existing']};data.hq_calendar_entry_ids_v1={};}
  assert.throws(()=>write(data),/Calendar backup/);
 }
 assert.equal(writes,0);
 const valid={hq_calendar_details_v2:{empty:{occurrences:[]},club:{id:'club',allDay:true,occurrences:[{dateKey:'2030-01-01',text:'Club'}]}}};assert.equal(JSON.stringify(write(valid)),JSON.stringify(valid));assert.equal(writes,1);
});
test('timed backup occurrences obey the planner time contract without rejecting all-day or empty series',()=>{
 let writes=0;const write=input=>{const approved=policy.restore(input);writes++;return approved;};
 for(const times of [{start:'10:00',end:'10:00'},{start:'11:00',end:'10:00'},{start:'10:00'},{end:'11:00'},{start:'10:00',end:'10:0.5'},{start:'24:00',end:'25:00'},{start:['10:00'],end:'11:00'}]){
  for(const full of [false,true]){const data={hq_calendar_details_v2:{bad:{...times,allDay:false,occurrences:[{dateKey:'2030-01-01',text:'Bad'}]}}};if(full)data.hq_calendar_events={'2030-01-01':['Keep']};assert.throws(()=>write(data),/Calendar backup/);}
 }
 assert.equal(writes,0);
 for(const event of [{start:'10:00',end:'11:00',occurrences:[{dateKey:'2030-01-01',text:'Valid'}]},{allDay:true,occurrences:[{dateKey:'2030-01-01',text:'All day'}]},{occurrences:[]}])assert.deepEqual(JSON.parse(JSON.stringify(write({hq_calendar_details_v2:{event}}))),{hq_calendar_details_v2:{event}});
});
