import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const source=name=>fs.readFileSync(new URL('../js/'+name,import.meta.url),'utf8');
const key=(date=new Date())=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
function fixture(blocks=[{s:'16:00',e:'18:00',t:'Flex study'}]){
 class Clock extends Date{constructor(...args){super(...(args.length?args:['2026-12-02T08:00:00']));}static now(){return new Date('2026-12-02T08:00:00').getTime();}}
 const data={},writes=[],elements=new Map(),hooks={write:()=>{},read:()=>{},load:()=>{},remove:()=>{}};
 const node=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',disabled:false,classList:{remove(){},add(){}}});return elements.get(id);};
 const tasks=[{id:'a',text:'Maths practice',priority:'high',estMinutes:25},{id:'b',text:'English review',priority:'low',estMinutes:25}];
 const storage={async get(keys){await hooks.read(keys);return Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(key=>Object.hasOwn(data,key)).map(key=>[key,structuredClone(data[key])]));},async set(values){await hooks.write(values);writes.push(structuredClone(values));Object.assign(data,structuredClone(values));},async remove(keys){await hooks.remove(keys);for(const key of Array.isArray(keys)?keys:[keys])delete data[key];}};
 const ctx=vm.createContext({Date:Clock,structuredClone,crypto:webcrypto,console,Tasks:{data:tasks},Calendar:{async render(){}},Today:{async render(){}},Wallpaper:{toast(){}},navigator:{locks:navigator.locks},document:{getElementById:node},hqLocalDateKey:(date=new Clock())=>key(date),escapeHtml:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),chrome:{storage:{local:storage}}});
 vm.runInContext(source('calendar-repository.js'),ctx);vm.runInContext(source('schedule.js'),ctx);let loaded=false;
 ctx.ScriptLoader={async load(){await hooks.load();if(!loaded){vm.runInContext(source('focused-planning.js'),ctx);loaded=true;}}};
 const schedule=vm.runInContext('Schedule',ctx),repo=vm.runInContext('CalendarRepository',ctx);
 schedule.activeId='test';schedule.profiles.test={name:'Test',days:{wed:blocks}};schedule.blocksFor=()=>blocks;schedule.activePhase=()=>null;
 const seed=()=>{data.hq_schedule_profiles=structuredClone(schedule.profiles);data.hq_active_schedule_profile='test';data.hq_tasks=structuredClone(tasks);};seed();
 return {ctx,schedule,repo,tasks,data,writes,hooks,node,seed,build:()=>schedule.buildTaskPlan()};
}
test('ordinary planner subtracts fixed and timed Calendar commitments, preserving priority and five-block policy',async()=>{
 const f=fixture([{s:'16:00',e:'18:00',t:'Flex study'},{s:'16:30',e:'17:00',t:'Fixed lesson'}]);
 f.data.hq_calendar_details_v2={club:{start:'17:30',end:'18:00',allDay:false,occurrences:[{dateKey:'2026-12-02',text:'Club'}]}};f.data.hq_calendar_events={'2026-12-02':['Club']};
 const draft=await f.build();assert.deepEqual(Array.from(draft,item=>[item.taskId,item.s,item.e]),[['a','16:00','16:25'],['b','17:00','17:25']]);assert.equal(f.schedule._planDraftSummary.kind,'tasks');assert.equal(f.writes.length,1);assert.equal(f.data.hq_calendar_revision_v1,undefined);
 const capped=fixture(Array.from({length:7},(_,i)=>({s:`${String(9+i*2).padStart(2,'0')}:00`,e:`${String(9+i*2).padStart(2,'0')}:30`,t:'Flex study'})));capped.tasks.push(...Array.from({length:8},(_,i)=>({id:'t'+i,text:'Task '+i,priority:'low',estMinutes:25})));capped.seed();assert.equal((await capped.build()).length,5);
});
test('short slots are visibly partial, never task completion; opaque/all-day dates hold',async()=>{
 const f=fixture([{s:'16:00',e:'16:10',t:'Flex study'}]);await f.build();assert.equal(f.schedule._planDraft[0].partial,true);assert.match(f.node('schedule-smart-plan-preview').innerHTML,/Partial work: 10\/25 min/);assert.match(f.node('schedule-smart-plan-preview').innerHTML,/partial work is not completion/);assert.equal(f.tasks[0].done,undefined);assert.equal(f.schedule._planDraftSummary.remainingMinutes,40);
 for(const allDay of [false,true]){const held=fixture();held.data.hq_calendar_events={'2026-12-02':['Busy']};if(allDay)held.data.hq_calendar_details_v2={day:{allDay:true,occurrences:[{dateKey:'2026-12-02',text:'Busy'}]}};assert.equal((await held.build()).length,0);assert.equal(held.node('schedule-apply-plan-btn').disabled,true);}
});
test('draft save, read, loader and invalid fractional estimates preserve prior reviewed preview',async()=>{
 for(const failure of ['save','read','load','fraction']){const f=fixture();await f.build();const draft=f.schedule._planDraft,summary=f.schedule._planDraftSummary,before=structuredClone(f.data),html=f.node('schedule-smart-plan-preview').innerHTML;
 if(failure==='save')f.hooks.write=()=>{throw Error('Quota');};if(failure==='read')f.hooks.read=()=>{throw Error('Read failed');};if(failure==='load')f.hooks.load=()=>{throw Error('Offline');};if(failure==='fraction')f.tasks[0].estMinutes=25.5;
 await assert.rejects(f.build());assert.equal(f.schedule._planDraft,draft);assert.equal(f.schedule._planDraftSummary,summary);assert.deepEqual(f.data,before);assert.equal(f.node('schedule-smart-plan-preview').innerHTML,html);}
});
test('ordinary Apply rejects changed/completed/removed memory or saved tasks, profiles, calendar and old unguarded previews without writes',async()=>{
 for(const change of [f=>f.tasks[0].done=true,f=>f.tasks[0].text='Changed',f=>f.data.hq_tasks[0].done=true,f=>f.data.hq_tasks.splice(0,1),f=>f.data.hq_schedule_profiles.test.name='Changed',f=>f.data.hq_active_schedule_profile='other',f=>f.data.hq_calendar_revision_v1=1,f=>f.schedule._planDraftSummary=null]){
 const f=fixture();await f.build();const draft=f.schedule._planDraft;change(f);const before=structuredClone(f.data),count=f.writes.length;await assert.rejects(f.schedule.applyTaskPlan());assert.equal(f.writes.length,count);assert.deepEqual(f.data,before);assert.equal(f.schedule._planDraft,draft);}
});
test('ordinary Apply writes events and durable receipt together; exact Undo preserves later unrelated event',async()=>{
 const f=fixture();await f.build();await f.schedule.applyTaskPlan();const commit=f.writes.find(write=>Object.hasOwn(write,'hq_calendar_events'));assert.equal(commit.hq_schedule_plan_undo_v1.inverse.length,1);assert.equal(commit.hq_calendar_events['2026-12-02'].length,1);assert.equal(f.schedule._planDraft.length,0);
 await f.repo.addLegacy('2026-12-02','Later unrelated');await f.schedule.undoTaskPlan();assert.deepEqual(f.data.hq_calendar_events,{'2026-12-02':['Later unrelated']});assert.equal(f.data.hq_schedule_plan_undo_v1,undefined);await f.schedule.applyTaskPlan();assert.deepEqual(f.data.hq_calendar_events,{'2026-12-02':['Later unrelated']});
});
test('quota failure at atomic Apply preserves events and previous Undo receipt',async()=>{
 const f=fixture();await f.build();f.data.hq_schedule_plan_undo_v1={inverse:[{old:true}],createdAt:1};const before=structuredClone(f.data),draft=f.schedule._planDraft;f.hooks.write=values=>{if(Object.hasOwn(values,'hq_calendar_events'))throw Error('Quota');};await assert.rejects(f.schedule.applyTaskPlan(),/Quota/);assert.deepEqual(f.data,before);assert.equal(f.schedule._planDraft,draft);
});
test('ordinary Apply authority rejects a task completed after preliminary checks while waiting for the shared planning lock',async()=>{
 const f=fixture();await f.build();const draft=f.schedule._planDraft;f.data.hq_schedule_plan_undo_v1={inverse:[{old:true}],createdAt:1};
 let entered,release;const held=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{entered=resolve;});
 const holder=navigator.locks.request('hq-planning-write',async()=>{entered();await held;});await started;
 const writer=navigator.locks.request('hq-planning-write',async()=>{const tasks=structuredClone(f.data.hq_tasks);tasks[0].done=true;await f.ctx.chrome.storage.local.set({hq_tasks:tasks});});
 const rejected=assert.rejects(f.schedule.applyTaskPlan(),/Tasks changed/);
 try{let waiting=false;for(let attempt=0;attempt<1000;attempt++){if((await navigator.locks.query()).pending.filter(lock=>lock.name==='hq-planning-write').length>=2){waiting=true;break;}await new Promise(resolve=>setTimeout(resolve,1));}assert.equal(waiting,true);}finally{release();}
 await Promise.all([holder,writer,rejected]);assert.equal(f.data.hq_tasks[0].done,true);assert.equal(f.data.hq_calendar_events,undefined);assert.equal(f.data.hq_calendar_revision_v1,undefined);assert.deepEqual(f.data.hq_schedule_plan_undo_v1,{inverse:[{old:true}],createdAt:1});assert.equal(f.schedule._planDraft,draft);
});
test('calendar race after preliminary read is rejected by authority with unrelated event retained',async()=>{
 const f=fixture();await f.build();const transact=f.repo.transaction.bind(f.repo);let first=true;f.repo.transaction=async actions=>{if(first){first=false;await transact([{type:'addLegacy',dateKey:'2026-12-02',text:'Intervening'}]);}return transact(actions);};await assert.rejects(f.schedule.applyTaskPlan(),/changed/);assert.deepEqual(f.data.hq_calendar_events,{'2026-12-02':['Intervening']});assert.equal(f.schedule._planDraft.length,1);
});
test('newer preview during loader aborts old Apply; newer preview during commit remains visible',async()=>{
 const before=fixture();await before.build();before.hooks.load=async()=>{before.hooks.load=()=>{};await before.build();};await assert.rejects(before.schedule.applyTaskPlan(),/Preview changed/);assert.equal(before.data.hq_calendar_events,undefined);
 const during=fixture();await during.build();const old=during.schedule._planDraft,transaction=during.repo.transaction.bind(during.repo);during.repo.transaction=async actions=>{const result=await transaction(actions);await during.build();return result;};await during.schedule.applyTaskPlan();assert.notEqual(during.schedule._planDraft,old);assert.equal(during.schedule._planDraftSummary.kind,'tasks');
});
test('ordinary restore matches reordered profile keys and rejects corrupted row content or summary metadata',async()=>{
 const f=fixture();await f.build();const saved=structuredClone(f.data);f.schedule.profiles.test={days:{wed:f.schedule.profiles.test.days.wed},name:'Test'};f.schedule._planDraft=[];await f.schedule.restorePlanDraft(saved);assert.equal(f.schedule._planDraft.length,1);
 for(const mutate of [value=>value.hq_schedule_plan_draft_v1[0].text='Not the task',value=>value.hq_schedule_plan_draft_v1[0].requestedMinutes=100,value=>value.hq_schedule_plan_summary_v1.taskIds=['missing']]){const copy=structuredClone(saved);mutate(copy);await f.schedule.restorePlanDraft(copy);assert.equal(f.schedule._planDraft.length,0);}
});

test('ordinary Apply retains a newer pending ordinary preview after its atomic Calendar commit',async()=>{
 const f=fixture();await f.build();const old=f.schedule._planDraft;
 let entered,release;const started=new Promise(resolve=>{entered=resolve;}),held=new Promise(resolve=>{release=resolve;});
 f.hooks.write=async values=>{if(values.hq_schedule_plan_summary_v1?.kind==='tasks'){entered();await held;}};
 const newer=f.build();await started;const applied=f.schedule.applyTaskPlan();
 let waited=false;try{for(let attempt=0;attempt<1000;attempt++){if((await navigator.locks.query()).pending.some(lock=>lock.name==='hq-schedule-preview')){waited=true;break;}await new Promise(resolve=>setTimeout(resolve,1));}assert.equal(waited,true);}finally{release();}
 const expected=await newer;await applied;
 assert.notEqual(expected,old);assert.equal(f.schedule._planDraft,expected);
 assert.deepEqual(JSON.parse(JSON.stringify(f.data.hq_schedule_plan_draft_v1)),JSON.parse(JSON.stringify(expected)));
 assert.equal(f.data.hq_calendar_events['2026-12-02'].length,1);assert.equal(f.data.hq_schedule_plan_undo_v1.inverse.length,1);
});

const buildFocusedTasks=f=>f.schedule.buildFocusedPlan({subject:'Maths',deadline:'2026-12-02',minutes:25});
test('task-derived focused Apply uses actual authority for eight selected tasks and exact Undo preserves a later event',async()=>{
 const f=fixture([{s:'16:00',e:'20:00',t:'Flex study'}]);f.tasks.push(...Array.from({length:7},(_,i)=>({id:'math-'+i,text:'Maths '+i,priority:'normal'})));f.seed();const draft=await buildFocusedTasks(f);assert.equal(draft.length,8);
 // The unselected English record can change without invalidating the Maths plan.
 f.data.hq_tasks.find(task=>task.id==='b').text='Unrelated English edit';await f.schedule.applyTaskPlan();assert.equal(f.data.hq_calendar_events['2026-12-02'].length,8);assert.equal(f.data.hq_schedule_plan_undo_v1.inverse.length,8);
 await f.repo.addLegacy('2026-12-02','Later unrelated');await f.schedule.undoTaskPlan();assert.deepEqual(f.data.hq_calendar_events,{'2026-12-02':['Later unrelated']});
});
test('task-derived focused Apply rejects a persisted task completed while waiting for actual authority lock',async()=>{
 const f=fixture();await buildFocusedTasks(f);const draft=f.schedule._planDraft;f.data.hq_schedule_plan_undo_v1={inverse:[{old:true}],createdAt:1};
 let entered,release;const ready=new Promise(resolve=>entered=resolve),held=new Promise(resolve=>release=resolve);
 const holder=navigator.locks.request('hq-planning-write',async()=>{entered();await held;});await ready;
 const writer=navigator.locks.request('hq-planning-write',async()=>{const tasks=structuredClone(f.data.hq_tasks);tasks[0].done=true;await f.ctx.chrome.storage.local.set({hq_tasks:tasks});});
 const rejected=assert.rejects(f.schedule.applyTaskPlan(),/Tasks changed/);
 try{let waiting=false;for(let attempt=0;attempt<1000;attempt++){if((await navigator.locks.query()).pending.filter(lock=>lock.name==='hq-planning-write').length>=2){waiting=true;break;}await new Promise(resolve=>setTimeout(resolve,1));}assert.equal(waiting,true);}finally{release();}
 await Promise.all([holder,writer,rejected]);assert.equal(f.data.hq_calendar_events,undefined);assert.equal(f.data.hq_calendar_revision_v1,undefined);assert.deepEqual(f.data.hq_schedule_plan_undo_v1,{inverse:[{old:true}],createdAt:1});assert.equal(f.schedule._planDraft,draft);
});
test('task-derived focused authority and publication failures keep reviewed data without partial writes',async()=>{
 const f=fixture();await buildFocusedTasks(f);const draft=f.schedule._planDraft,before=structuredClone(f.data);f.hooks.write=values=>{if(Object.hasOwn(values,'hq_calendar_events'))throw Error('Atomic quota');};await assert.rejects(f.schedule.applyTaskPlan(),/Atomic quota/);assert.deepEqual(f.data,before);assert.equal(f.schedule._planDraft,draft);
 f.hooks.write=()=>{};f.tasks.push({id:'more',text:'Maths additional'});f.seed();await buildFocusedTasks(f);const saved=structuredClone(f.data),reviewed=f.schedule._planDraft;f.hooks.write=()=>{throw Error('Draft quota');};await assert.rejects(buildFocusedTasks(f),/Draft quota/);assert.deepEqual(f.data,saved);assert.equal(f.schedule._planDraft,reviewed);
});
