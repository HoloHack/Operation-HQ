import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
const source=readFileSync(new URL('../js/calendar-repository.js',import.meta.url),'utf8');
function fixture(locks){
  const data={},writes=[],hooks={write:async()=>{}};
  const context=vm.createContext({navigator:{locks},structuredClone,crypto:webcrypto,Date,chrome:{storage:{local:{async get(keys){return Object.fromEntries(keys.map(key=>[key,structuredClone(data[key])]));},async set(values){await hooks.write(values);writes.push(structuredClone(values));Object.assign(data,structuredClone(values));}}}}});
  vm.runInContext(source,context);const repo=vm.runInContext('CalendarRepository',context);
  return {repo,data,writes,hooks};
}
const add=(text,id=text)=>({type:'addLegacy',dateKey:'2026-11-30',text,id});
const guard=revision=>({type:'assertRevision',revision});

test('guard is checked in the authoritative queue so only one same-revision writer succeeds',async()=>{
  const f=fixture();
  const results=await Promise.allSettled([f.repo.transaction([guard(0),add('First')]),f.repo.transaction([guard(0),add('Second')])]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(results.filter(result=>result.status==='rejected').length,1);
  assert.match(results.find(result=>result.status==='rejected').reason.message,/changed after preview/);
  assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['First']});assert.equal(f.data.hq_calendar_revision_v1,1);assert.equal(f.writes.length,1);
});

test('a queued unrelated event invalidates an older preview without erasing that event',async()=>{
  const f=fixture();await f.repo.transaction([add('Original')]);
  const revision=(await f.repo.readState()).revision;
  const other=f.repo.transaction([add('New appointment')]);
  const stale=f.repo.transaction([guard(revision),add('Old preview')]);
  await other;const before=structuredClone(f.data);await assert.rejects(stale,/changed after preview/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,2);
});

test('missing, malformed, negative, fractional, unsafe and stale revisions make zero writes',async()=>{
  for(const revision of [undefined,null,'0',-1,0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,1]){
    const f=fixture();const before=structuredClone(f.data);
    await assert.rejects(f.repo.transaction([guard(revision),add('Not applied')]),/changed after preview/);
    assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});

test('guard-only checks do not persist, increment revision or create undo',async()=>{
  const f=fixture();const result=await f.repo.transaction([guard(0),guard(0)]);
  assert.equal(result.state.revision,0);assert.equal(result.inverse.length,0);assert.equal(f.writes.length,0);assert.deepEqual(f.data,{});
});

test('a failed guard anywhere rejects the whole temporary batch and later valid writes recover',async()=>{
  const f=fixture();await f.repo.transaction([add('Original')]);const before=structuredClone(f.data);
  await assert.rejects(f.repo.transaction([add('Temporary'),guard(0),add('Never applied')]),/changed after preview/);
  assert.deepEqual(f.data,before);assert.equal(f.writes.length,1);
  const result=await f.repo.transaction([guard(1),add('Reviewed')]);assert.equal(result.state.revision,2);assert.equal(result.inverse.length,1);
});

test('guard produces no inverse and exact undo preserves later unrelated events',async()=>{
  const f=fixture();await f.repo.transaction([add('Original')]);
  const reviewed=await f.repo.transaction([guard(1),add('Chapter 5'),add('Chapter 7')]);
  assert.equal(reviewed.inverse.length,2);assert(reviewed.inverse.every(action=>action.type==='removeLegacy'));
  await f.repo.transaction([add('Later unrelated appointment')]);
  await f.repo.undo(reviewed.inverse);
  assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['Original','Later unrelated appointment']});
});

test('storage failure leaves the guarded batch unapplied and retryable at the same revision',async()=>{
  const f=fixture();await f.repo.transaction([add('Original')]);const before=structuredClone(f.data);
  f.hooks.write=async()=>{throw Error('Quota');};await assert.rejects(f.repo.transaction([guard(1),add('Reviewed')]),/Quota/);assert.deepEqual(f.data,before);
  f.hooks.write=async()=>{};await f.repo.transaction([guard(1),add('Reviewed')]);assert.equal(f.data.hq_calendar_revision_v1,2);
});

test('malformed saved maps, rows and revisions fail closed without changing raw data',async()=>{
  const invalid=[];
  for(const key of ['hq_calendar_events','hq_calendar_details_v2','hq_calendar_entry_ids_v1'])for(const value of [null,[],false,'broken',new Date('2026-11-30'),new Map(),new Set()])invalid.push({[key]:value});
  for(const values of ['not an array',null,[null],[12],[''],['x'.repeat(501)]])invalid.push({hq_calendar_events:{'2026-11-30':values}});
  invalid.push({hq_calendar_events:{'2026-11-31':['Original']}});
  invalid.push({hq_calendar_entry_ids_v1:{'2026-11-30':null}});
  invalid.push({hq_calendar_entry_ids_v1:{'2026-11-30':'not an array'}});
  for(const revision of [null,'0','broken',-1,0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])invalid.push({hq_calendar_revision_v1:revision});
  for(const saved of invalid){
    const f=fixture();Object.assign(f.data,structuredClone(saved));const before=structuredClone(f.data);
    await assert.rejects(f.repo.transaction([guard(0),add('Do not overwrite')]));
    assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
    await assert.rejects(f.repo.transaction([add('Still do not overwrite')]));
    assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});

test('valid legacy calendar without identifier rows upgrades without discarding content',async()=>{
  const f=fixture();f.data.hq_calendar_events={'2026-11-30':['Legacy original']};
  const before=structuredClone(f.data),read=await f.repo.readState();
  assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);assert.equal(read.revision,0);assert.equal(read.ids['2026-11-30'].length,1);
  const result=await f.repo.transaction([guard(0),add('Reviewed')]);
  assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['Legacy original','Reviewed']});
  assert.equal(f.data.hq_calendar_entry_ids_v1['2026-11-30'].length,2);assert.equal(result.state.revision,1);
  await f.repo.undo(result.inverse);assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['Legacy original']});
});

test('safe-integer revision exhaustion refuses mutation instead of corrupting the counter',async()=>{
  const f=fixture();f.data.hq_calendar_revision_v1=Number.MAX_SAFE_INTEGER;const before=structuredClone(f.data);
  const checked=await f.repo.transaction([guard(Number.MAX_SAFE_INTEGER)]);assert.equal(checked.state.revision,Number.MAX_SAFE_INTEGER);assert.equal(f.writes.length,0);
  await assert.rejects(f.repo.transaction([guard(Number.MAX_SAFE_INTEGER),add('Not applied')]),/revision limit/);
  assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
});

test('schedule Undo is durable in the same guarded storage commit as its calendar additions',async()=>{
  const f=fixture();await f.repo.transaction([add('Original')]);const writes=f.writes.length;
  const result=await f.repo.transaction([guard(1),add('Chapter 5'),add('Chapter 7'),{type:'recordScheduleUndo'}]);
  assert.equal(f.writes.length,writes+1);
  const commit=f.writes.at(-1);assert(commit.hq_calendar_events);assert.deepEqual(commit.hq_schedule_plan_undo_v1.inverse,JSON.parse(JSON.stringify(result.inverse)));
  assert.equal(result.inverse.length,2);assert(result.inverse.every(action=>action.type==='removeLegacy'));assert(Number.isFinite(commit.hq_schedule_plan_undo_v1.createdAt));
  await f.repo.transaction([add('Later unrelated appointment')]);
  await f.repo.undo(f.data.hq_schedule_plan_undo_v1.inverse);
  assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['Original','Later unrelated appointment']});
});

test('schedule Undo quota failure changes neither calendar nor previous Undo and permits safe retry',async()=>{
  const f=fixture();await f.repo.transaction([add('Original')]);f.data.hq_schedule_plan_undo_v1={inverse:[{type:'sentinel'}],createdAt:1};const before=structuredClone(f.data),writes=f.writes.length;
  f.hooks.write=async values=>{assert(values.hq_schedule_plan_undo_v1);throw Error('Quota');};
  await assert.rejects(f.repo.transaction([guard(1),add('Chapter 5'),{type:'recordScheduleUndo'}]),/Quota/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,writes);
  f.hooks.write=async()=>{};await f.repo.transaction([guard(1),add('Chapter 5'),{type:'recordScheduleUndo'}]);assert.equal(f.data.hq_calendar_revision_v1,2);assert.equal(f.data.hq_schedule_plan_undo_v1.inverse.length,1);
});

test('schedule Undo marker accepts only guarded add-only batches with no caller-controlled storage fields',async()=>{
  for(const actions of [
    [{type:'recordScheduleUndo'}],
    [add('Chapter'),{type:'recordScheduleUndo'}],
    [guard(0),{type:'recordScheduleUndo'}],
    [guard(0),{type:'removeEvent',id:'other'},{type:'recordScheduleUndo'}],
    [guard(0),add('Chapter'),{type:'recordScheduleUndo',key:'secret'}],
    [guard(0),{type:'recordScheduleUndo'},add('Chapter')],
    [guard(0),add('Chapter'),{type:'recordScheduleUndo'},{type:'recordScheduleUndo'}],
  ]){const f=fixture();await assert.rejects(f.repo.transaction(actions),/guarded schedule-add/);assert.equal(f.writes.length,0);assert.deepEqual(f.data,{});}
  const f=fixture();await f.repo.transaction([add('Already present')]);const result=await f.repo.transaction([guard(1),add('Already present'),{type:'recordScheduleUndo'}]);assert.equal(result.inverse.length,0);assert.equal(f.data.hq_schedule_plan_undo_v1,null);
});

const reviewedProfile={name:'Study',days:{mon:[{t:'Flex study',s:'16:00',e:'17:00'}]}};
const reviewedBasis='{"days":{"mon":[{"e":"17:00","s":"16:00","t":"Flex study"}]},"name":"Study"}';
const profileGuard=()=>({type:'assertScheduleProfile',profileId:'study',basis:reviewedBasis});
function seedProfile(f){f.data.hq_schedule_profiles={study:structuredClone(reviewedProfile)};f.data.hq_active_schedule_profile='study';}

test('profile guard compares fresh canonical content and keeps calendar plus Undo atomic',async()=>{
  const f=fixture();seedProfile(f);
  const checked=await f.repo.transaction([guard(0),profileGuard()]);assert.equal(checked.inverse.length,0);assert.equal(f.writes.length,0);
  const result=await f.repo.transaction([guard(0),profileGuard(),add('Reviewed session'),{type:'recordScheduleUndo'}]);
  assert.equal(f.writes.length,1);assert.equal(result.inverse.length,1);assert.equal(f.data.hq_schedule_plan_undo_v1.inverse.length,1);
  await f.repo.addLegacy('2026-11-30','Later unrelated');await f.repo.undo(result.inverse);
  assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['Later unrelated']});
});

test('profile edit during Calendar lock wait invalidates Apply with zero event or Undo writes',async()=>{
  const f=fixture(navigator.locks);seedProfile(f);let release,entered;
  const waiting=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
  const editor=navigator.locks.request('hq-planning-write',async()=>{entered();await waiting;f.data.hq_schedule_profiles.study.days.mon[0].s='16:30';});
  await started;
  const apply=f.repo.transaction([guard(0),profileGuard(),add('Stale session'),{type:'recordScheduleUndo'}]);
  release();await editor;const before=structuredClone(f.data);
  await assert.rejects(apply,/Timetable changed after preview/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
});

test('active identity and meaningful profile changes reject despite unchanged calendar revision',async()=>{
  for(const change of [f=>f.data.hq_active_schedule_profile='other',f=>delete f.data.hq_active_schedule_profile,f=>f.data.hq_schedule_profiles.study.name='Changed',f=>f.data.hq_schedule_profiles.study.days.mon[0].e='18:00',f=>f.data.hq_schedule_profiles.study.days.mon.push({s:'18:00',e:'19:00',t:'Job'})]){
    const f=fixture();seedProfile(f);change(f);const before=structuredClone(f.data);
    await assert.rejects(f.repo.transaction([guard(0),profileGuard(),add('Not applied'),{type:'recordScheduleUndo'}]),/Timetable changed after preview/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});

test('malformed profile guards or persisted non-JSON profiles reject without writes',async()=>{
  for(const changes of [{profileId:''},{profileId:'__proto__'},{basis:null},{basis:4},{basis:'x'.repeat(200001)},{extra:true}]){
    const f=fixture();seedProfile(f);const before=structuredClone(f.data);
    await assert.rejects(f.repo.transaction([guard(0),{...profileGuard(),...changes},add('Not applied')]));assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
  for(const profile of [null,[],new Date(),{name:undefined},{name:NaN}]){
    const f=fixture();seedProfile(f);f.data.hq_schedule_profiles.study=profile;const before=structuredClone(f.data);
    await assert.rejects(f.repo.transaction([guard(0),profileGuard(),add('Not applied')]));assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});

const reviewedTask={id:'math',text:'Maths practice',priority:'high',estMinutes:25,venture:'Maths'};
const taskBasis=JSON.stringify({tasks:[{created:null,done:false,dueAt:null,estMinutes:25,id:'math',priority:'high',text:'Maths practice',venture:'Maths'}]});
const taskGuard=()=>({type:'assertScheduleTasks',ids:['math'],basis:taskBasis});
function seedTasks(f){seedProfile(f);f.data.hq_tasks=[structuredClone(reviewedTask),{id:'other',text:'Unrelated task',done:false}];}
const taskBatch=()=>[guard(0),profileGuard(),taskGuard(),add('Reviewed task session'),{type:'recordScheduleUndo'}];

test('task precondition matches the planner basis, ignores unrelated task edits and adds only event inverses',async()=>{
  const context=vm.createContext({});
  vm.runInContext(readFileSync(new URL('../js/focused-planning.js',import.meta.url),'utf8'),context);
  context.tasks=[structuredClone(reviewedTask)];
  assert.equal(vm.runInContext('HQFocusedPlanning.taskBasis(tasks,["math"])',context),taskBasis);
  const f=fixture();seedTasks(f);f.data.hq_tasks.reverse();f.data.hq_tasks[0].text='Changed unrelated task';
  const before=structuredClone(f.data),check=await f.repo.transaction([guard(0),profileGuard(),taskGuard()]);
  assert.equal(check.inverse.length,0);assert.equal(check.state.revision,0);assert.equal(f.writes.length,0);assert.deepEqual(f.data,before);
  const result=await f.repo.transaction(taskBatch());assert.equal(f.writes.length,1);assert.equal(result.inverse.length,1);assert.equal(result.inverse[0].type,'removeLegacy');
  assert.deepEqual(f.data.hq_schedule_plan_undo_v1.inverse,JSON.parse(JSON.stringify(result.inverse)));
  await f.repo.addLegacy('2026-11-30','Later unrelated event');f.data.hq_tasks[0].text='Another unrelated edit';
  await f.repo.undo(result.inverse);assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['Later unrelated event']});assert.equal(f.data.hq_tasks[0].text,'Another unrelated edit');
});

test('selected task changes while Apply waits for the shared authority lock reject without Calendar or Undo writes',async()=>{
  for(const change of [task=>task.text='Changed text',task=>task.done=true,task=>task.estMinutes=60,task=>task.priority='low',task=>task.venture='Science',task=>task.dueAt='2026-12-03',task=>task.created=123]){
    const f=fixture(navigator.locks);seedTasks(f);let release,entered;
    const hold=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
    const edit=navigator.locks.request('hq-planning-write',async()=>{entered();await hold;change(f.data.hq_tasks[0]);});
    await started;const apply=f.repo.transaction(taskBatch());release();await edit;const before=structuredClone(f.data);
    await assert.rejects(apply,/Tasks changed after preview/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});

test('missing, duplicated, completed or invalid selected saved tasks refuse the entire guarded batch',async()=>{
  for(const change of [f=>delete f.data.hq_tasks,f=>f.data.hq_tasks={},f=>f.data.hq_tasks=[],f=>f.data.hq_tasks.push(structuredClone(reviewedTask)),f=>f.data.hq_tasks[0].done=true,f=>f.data.hq_tasks[0].text='',f=>f.data.hq_tasks[0].estMinutes=NaN,f=>f.data.hq_tasks[0].id='different']){
    const f=fixture();seedTasks(f);change(f);const before=structuredClone(f.data);
    await assert.rejects(f.repo.transaction(taskBatch()));assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});

test('malformed task guard arguments and extra properties fail closed without writes',async()=>{
  for(const changes of [{ids:null},{ids:[]},{ids:['math','math']},{ids:Array.from({length:9},(_,i)=>String(i))},{ids:[null]},{ids:[42]},{ids:['']},{basis:null},{basis:0},{basis:'x'.repeat(10001)},{extra:'not allowed'}]){
    const f=fixture();seedTasks(f);const before=structuredClone(f.data);
    await assert.rejects(f.repo.transaction([guard(0),{...taskGuard(),...changes},add('Not applied')]));
    assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});

test('task precondition quota failure preserves the prior calendar and Undo and permits same-revision retry',async()=>{
  const f=fixture();seedTasks(f);f.data.hq_schedule_plan_undo_v1={inverse:[{type:'sentinel'}],createdAt:1};const before=structuredClone(f.data);
  f.hooks.write=async()=>{throw Error('Quota');};await assert.rejects(f.repo.transaction(taskBatch()),/Quota/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  f.hooks.write=async()=>{};await f.repo.transaction(taskBatch());assert.equal(f.data.hq_calendar_revision_v1,1);assert.equal(f.data.hq_schedule_plan_undo_v1.inverse.length,1);
});

test('durable schedule Undo rejects misplaced task preconditions rather than accepting arbitrary guard order',async()=>{
  for(const actions of [[guard(0),taskGuard(),add('Not applied'),{type:'recordScheduleUndo'}],[guard(0),profileGuard(),add('Not applied'),taskGuard(),{type:'recordScheduleUndo'}],[guard(0),profileGuard(),taskGuard(),taskGuard(),add('Not applied'),{type:'recordScheduleUndo'}]]){
    const f=fixture();seedTasks(f);const before=structuredClone(f.data);
    await assert.rejects(f.repo.transaction(actions),/guarded schedule-add/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);
  }
});

function restoredTasksAndBasis(tasks){
  const context=vm.createContext({tasks,ids:tasks.map(task=>task.id),Date,Object,JSON,Array});
  vm.runInContext(readFileSync(new URL('../js/backup-policy.js',import.meta.url),'utf8'),context);
  vm.runInContext(readFileSync(new URL('../js/focused-planning.js',import.meta.url),'utf8'),context);
  const restored=vm.runInContext('BackupPolicy.restore({hq_tasks:tasks}).hq_tasks',context);
  context.tasks=restored;
  return {tasks:JSON.parse(JSON.stringify(restored)),basis:vm.runInContext('HQFocusedPlanning.taskBasis(tasks,ids)',context)};
}

test('restored reserved task IDs are safe array comparators and keep Calendar map identifiers protected',async()=>{
  for(const id of ['constructor','prototype','__proto__','x'.repeat(201)]){
    const f=fixture();seedProfile(f);
    const reviewed=restoredTasksAndBasis([{...reviewedTask,id}]);f.data.hq_tasks=reviewed.tasks;
    const action={type:'assertScheduleTasks',ids:[id],basis:reviewed.basis};
    const result=await f.repo.transaction([guard(0),profileGuard(),action,add('Reviewed reserved-id task'),{type:'recordScheduleUndo'}]);
    assert.equal(result.inverse.length,1);assert.equal(f.data.hq_schedule_plan_undo_v1.inverse.length,1);
    await f.repo.addLegacy('2026-11-30','Later unrelated event');await f.repo.undo(result.inverse);
    assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['Later unrelated event']});assert.equal(f.data.hq_tasks[0].id,id);
    const before=structuredClone(f.data),writeCount=f.writes.length;
    await assert.rejects(f.repo.transaction([add('Not a task comparator',id)]),/Calendar identifier/);
    assert.deepEqual(f.data,before);assert.equal(f.writes.length,writeCount);
  }
});

test('eight selected focused tasks may be guarded while nine remain outside the bounded contract',async()=>{
  for(const count of [8,9]){
    const f=fixture();seedProfile(f);
    const reviewed=restoredTasksAndBasis(Array.from({length:count},(_,index)=>({...reviewedTask,id:'task-'+index,text:'Maths task '+index})));
    f.data.hq_tasks=reviewed.tasks;const before=structuredClone(f.data);
    const action={type:'assertScheduleTasks',ids:reviewed.tasks.map(task=>task.id),basis:reviewed.basis};
    if(count===9){await assert.rejects(f.repo.transaction([guard(0),profileGuard(),action,add('Not applied'),{type:'recordScheduleUndo'}]),/Task guard/);assert.deepEqual(f.data,before);assert.equal(f.writes.length,0);continue;}
    const checked=await f.repo.transaction([guard(0),profileGuard(),action]);assert.equal(checked.inverse.length,0);assert.equal(f.writes.length,0);
    const result=await f.repo.transaction([guard(0),profileGuard(),action,...reviewed.tasks.map((task,index)=>add('Session '+index)),{type:'recordScheduleUndo'}]);
    assert.equal(result.inverse.length,8);assert.equal(f.data.hq_schedule_plan_undo_v1.inverse.length,8);
    await f.repo.addLegacy('2026-11-30','Later unrelated event');await f.repo.undo(result.inverse);
    assert.deepEqual(f.data.hq_calendar_events,{'2026-11-30':['Later unrelated event']});assert.deepEqual(f.data.hq_tasks,reviewed.tasks);
  }
});
