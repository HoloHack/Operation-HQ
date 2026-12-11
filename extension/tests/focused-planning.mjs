import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const source=fs.readFileSync(new URL('../js/schedule.js',import.meta.url),'utf8');
const helper=fs.readFileSync(new URL('../js/focused-planning.js',import.meta.url),'utf8');
const key=(date=new Date())=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
function fixture(blocks=[{s:'16:00',e:'18:00',t:'PM flex / study'}],clock='2026-11-30T08:00:00'){
  class Clock extends Date{constructor(...args){super(...(args.length?args:[clock]));}static now(){return new Date(clock).getTime();}}
  const data={},writes=[],toasts=[],elements=new Map(),loads=[],calendar={revision:0,events:{},details:{},ids:{}},commits=[],hooks={write:()=>{},remove:()=>{},load:()=>{},read:()=>{},commit:()=>{}};let loaded=false;
  const node=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',disabled:false,addEventListener(){},classList:{remove(){},add(){}}});return elements.get(id);};
  const ctx=vm.createContext({Date:Clock,structuredClone,crypto:webcrypto,console,navigator:{locks:navigator.locks},Tasks:{data:[]},Wallpaper:{toast:text=>toasts.push(text)},document:{getElementById:node},hqLocalDateKey:(date=new Clock())=>key(date),escapeHtml:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),chrome:{storage:{local:{async set(values){await hooks.write(values);writes.push(structuredClone(values));Object.assign(data,structuredClone(values));},async remove(keys){await hooks.remove(keys);for(const k of Array.isArray(keys)?keys:[keys])delete data[k];}}}}});
  ctx.CalendarRepository={async readState(){await hooks.read();return structuredClone(calendar);},async transaction(actions){await hooks.commit();if(actions[0].revision!==calendar.revision)throw Error('Calendar changed. Generate another preview.');commits.push(structuredClone(actions));return {state:structuredClone(calendar),inverse:[]};},syncCalendar(){}};ctx.Calendar={async render(){}};ctx.Today={async render(){}};
  ctx.chrome.storage.local.get=async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(key=>Object.hasOwn(data,key)).map(key=>[key,structuredClone(data[key])]));
  vm.runInContext(source,ctx);const schedule=vm.runInContext('Schedule',ctx);
  ctx.ScriptLoader={async load(path){loads.push(path);await hooks.load(path);assert.equal(path,'js/focused-planning.js');if(!loaded){vm.runInContext(helper,ctx);loaded=true;}}};
  schedule.activeId='test';schedule.profiles.test={};schedule.activePhase=()=>null;schedule.blocksFor=(_profile,_day,date)=>typeof blocks==='function'?blocks(key(date)):structuredClone(blocks);
  const build=options=>schedule.buildFocusedPlan({subject:'Maths',chapters:{values:[5,7,8,10]},deadline:'2026-11-30',minutes:25,...options});
  return {ctx,schedule,build,data,writes,toasts,node,hooks,loads,calendar,commits,tasks:ctx.Tasks.data,seedProfile(){data.hq_active_schedule_profile=schedule.activeId;data.hq_schedule_profiles=structuredClone(schedule.profiles);},helperType:()=>vm.runInContext('typeof HQFocusedPlanning',ctx)};
}
test('packs all four exact requested chapters into one two-hour flex block without calendar writes',async()=>{
  const f=fixture(),draft=await f.build();assert.equal(draft.length,4);assert.deepEqual(Array.from(draft,x=>x.text),[5,7,8,10].map(n=>`Maths · Chapter ${n}`));assert.deepEqual(Array.from(draft,x=>[x.s,x.e]),[['16:00','16:25'],['16:25','16:50'],['16:50','17:15'],['17:15','17:40']]);assert.equal(f.schedule._planDraftSummary.unscheduled.length,0);assert.match(f.schedule.focusPlanMessage(),/4\/4/);assert.match(f.node('schedule-smart-plan-preview').innerHTML,/Calendar commitments checked/);assert.equal(f.writes.length,1);assert.deepEqual(Object.keys(f.writes[0]).sort(),['hq_schedule_plan_draft_v1','hq_schedule_plan_summary_v1']);assert.equal(f.commits.length,0);
});
test('subject matching uses nonempty literal terms and never selects unrelated tasks for trailing punctuation',async()=>{
  for(const [subject,expected]of [['Maths ',['Maths practice']],['C++',['C++ pointers']],['C#',['C# classes']],['---',[]],['  ',[]]]){
    const f=fixture();f.tasks.push({id:'math',text:'Maths practice'},{id:'cpp',text:'C++ pointers'},{id:'csharp',text:'C# classes'},{id:'chem',text:'Chemistry review'},{id:'cash',text:'Cash accounting'},{id:'english',text:'English writing'},{id:'done',text:'C++ old',done:true});
    const draft=await f.build({subject,chapters:null});
    const selected=Array.from(draft,item=>item.taskId?item.text:null).filter(Boolean);assert.deepEqual(selected,expected);
    if(!expected.length)assert(draft.every(item=>item.taskId===null));
  }
});
test('actual Schedule init continues its clock registration after optional preview module failure and supports retry',async()=>{
  const original=fixture();await original.build();const f=fixture();Object.assign(f.data,structuredClone(original.data),{hq_schedule_profiles:{test:{},'master-v8':{masterVersion:8}},hq_active_schedule_profile:'test',hq_master_v8_activation_done:true});
  const saved=structuredClone(f.data),registered=[];let highlighted=0;
  f.ctx.PageScheduler={register(...args){registered.push(args);}};f.schedule.renderProfileSelect=()=>{};f.schedule.render=()=>{};f.schedule.renderTodayHighlightOnly=()=>highlighted++;
  f.hooks.load=()=>{throw Error('Could not load packaged module');};
  await assert.doesNotReject(f.schedule.init());assert.equal(f.schedule._planDraft.length,0);assert.equal(registered.length,1);assert.equal(registered[0][0],'schedule-highlight');registered[0][2]();assert.equal(highlighted,1);assert.match(f.toasts.at(-1),/Could not load packaged module/);assert.deepEqual(f.data,saved);assert.equal(f.writes.length,0);
  f.hooks.load=()=>{};await f.schedule.restorePlanDraft(f.data);assert.equal(f.schedule._planDraft.length,4);assert.deepEqual(f.data,saved);assert.equal(f.writes.length,0);
});
test('never counts a shortened session as complete and lists every missing minute even with zero fit',async()=>{
  const f=fixture([{s:'16:00',e:'16:10',t:'Flex study'}]),draft=await f.build({minutes:60});assert.equal(draft.length,0);assert.equal(f.schedule._planDraftSummary.unscheduled.length,4);assert(f.schedule._planDraftSummary.unscheduled.every(x=>x.minutes===60));assert.match(f.schedule.focusPlanMessage(),/240 minutes/);assert.equal(f.node('schedule-apply-plan-btn').disabled,true);assert.match(f.node('schedule-smart-plan-preview').innerHTML,/Unscheduled: Maths/);
});
test('fragmented slots fit only whole requested sessions and retain the exact remainder',async()=>{
  const f=fixture([{s:'16:00',e:'16:20',t:'Flex study'},{s:'17:00',e:'17:30',t:'Flex study'},{s:'18:00',e:'18:20',t:'Flex study'}]);const draft=await f.build();assert.equal(draft.length,1);assert.equal(draft[0].s,'17:00');assert.deepEqual(Array.from(f.schedule._planDraftSummary.unscheduled,x=>x.label),[7,8,10].map(n=>`Maths · Chapter ${n}`));
});
test('overlapping unsorted flex intervals merge, while fixed timetable commitments are excluded',async()=>{
  const f=fixture([{s:'16:30',e:'18:00',t:'Flex study'},{s:'16:00',e:'17:00',t:'Flex study'},{s:'16:30',e:'17:00',t:'Marking job'}]);const draft=await f.build();assert.equal(draft.length,3);assert.deepEqual(Array.from(draft,x=>[x.s,x.e]),[['16:00','16:25'],['17:00','17:25'],['17:25','17:50']]);assert.equal(f.schedule._planDraftSummary.unscheduled.length,1);
});
test('rejects malformed, nonexistent and past dates before replacing the old draft',async()=>{
  const f=fixture();await f.build();const before=structuredClone(f.data);for(const deadline of ['2026-11-31','2026-02-29','2026-11-29','2026-1-01','not-date',undefined]){await assert.rejects(f.build({deadline}),/real deadline/);assert.deepEqual(f.data,before);}
  const leap=fixture(undefined,'2028-02-28T08:00:00');assert.equal((await leap.build({deadline:'2028-02-29'})).length,4);
});
test('ten-block limit keeps later chapters visible and long deadlines show calendar-day horizon',async()=>{
  const f=fixture([{s:'16:00',e:'23:00',t:'Flex study'}]);const draft=await f.build({chapters:{start:1,end:31},deadline:'2027-03-01'});assert.equal(draft.length,10);assert.equal(f.schedule._planDraftSummary.requested,31);assert.equal(f.schedule._planDraftSummary.unscheduled.length,21);assert.equal(f.schedule._planDraftSummary.through,'2026-12-21');assert.equal(f.schedule._planDraftSummary.horizonLimited,true);assert.match(f.schedule.focusPlanMessage(),/21 days/);assert.match(f.schedule.focusPlanMessage(),/10 blocks/);
});
test('invalid or over-limit chapter inputs reject rather than truncate silently',async()=>{
  for(const chapters of [{values:[]},{values:[1.5]},{values:[0]},{values:[-1]},{values:[Infinity]},{start:1,end:Infinity},{start:1,end:32},{start:3.5,end:4},{values:Array.from({length:32},(_,i)=>i+1)}]){const f=fixture();await assert.rejects(f.build({chapters}),/31 positive whole/);assert.equal(f.writes.length,0);}
});
test('matching-profile reload restores summary and exact draft, dismiss removes both together',async()=>{
  const f=fixture();await f.build();const reloaded=fixture();await reloaded.schedule.restorePlanDraft(structuredClone(f.data));assert.deepEqual(JSON.parse(JSON.stringify(reloaded.schedule._planDraft)),JSON.parse(JSON.stringify(f.schedule._planDraft)));assert.match(reloaded.schedule.focusPlanMessage(),/4\/4/);reloaded.data.hq_schedule_plan_draft_v1=f.data.hq_schedule_plan_draft_v1;reloaded.data.hq_schedule_plan_summary_v1=f.data.hq_schedule_plan_summary_v1;await reloaded.schedule.dismissTaskPlan();assert.equal(reloaded.schedule._planDraft.length,0);assert.equal(reloaded.schedule._planDraftSummary,null);assert.deepEqual(reloaded.data,{});
  const other=fixture();other.schedule.activeId='other';await other.schedule.restorePlanDraft(f.data);assert.equal(other.schedule._planDraft.length,0);
});
test('corrupt restored summaries/time/date fail closed without rewriting stored bytes',async()=>{
  const f=fixture();await f.build();for(const mutate of [saved=>saved.hq_schedule_plan_summary_v1.unscheduled=[null],saved=>saved.hq_schedule_plan_summary_v1.sessionMinutes='25',saved=>saved.hq_schedule_plan_draft_v1[0].s='99:00',saved=>saved.hq_schedule_plan_draft_v1[0].dateKey='2026-02-31',saved=>saved.hq_schedule_plan_summary_v1.version=1]){const saved=structuredClone(f.data);mutate(saved);const before=structuredClone(saved),other=fixture();await assert.doesNotReject(other.schedule.restorePlanDraft(saved));assert.equal(other.schedule._planDraft.length,0);assert.deepEqual(saved,before);assert.equal(other.writes.length,0);}
});
test('unscheduled user-controlled text is escaped in preview',async()=>{
  const f=fixture([]);await f.build({subject:'<img src=x>',chapters:{values:[5]}});const html=f.node('schedule-smart-plan-preview').innerHTML;assert(!html.includes('<img'));assert(html.includes('&lt;img'));
});
test('failed focused draft save or dismissal keeps the previously reviewed memory, storage and preview',async()=>{
  const f=fixture();await f.build();const before=structuredClone(f.data),draft=f.schedule._planDraft,summary=f.schedule._planDraftSummary,html=f.node('schedule-smart-plan-preview').innerHTML,capacity=f.node('schedule-plan-capacity').textContent;
  f.hooks.write=()=>{throw Error('Quota');};await assert.rejects(f.build({chapters:{values:[1]},minutes:60}),/Quota/);assert.equal(f.schedule._planDraft,draft);assert.equal(f.schedule._planDraftSummary,summary);assert.deepEqual(f.data,before);assert.equal(f.node('schedule-smart-plan-preview').innerHTML,html);assert.equal(f.node('schedule-plan-capacity').textContent,capacity);assert.equal(f.writes.length,1);
  f.hooks.remove=()=>{throw Error('Remove quota');};await assert.rejects(f.schedule.dismissTaskPlan(),/Remove quota/);assert.equal(f.schedule._planDraft,draft);assert.equal(f.schedule._planDraftSummary,summary);assert.deepEqual(f.data,before);assert.equal(f.node('schedule-smart-plan-preview').innerHTML,html);
});
test('invalid flex or fixed timetable times reject without replacing the old preview; 23:59 is exact',async()=>{
  let blocks=[{s:'16:00',e:'18:00',t:'Flex study'}];const f=fixture(()=>blocks);await f.build();const before=structuredClone(f.data),draft=f.schedule._planDraft,summary=f.schedule._planDraftSummary;
  for(const invalid of [{s:'23:35',e:'24:00',t:'Flex study'},{s:'16:75',e:'18:00',t:'Flex study'},{s:'16:75',e:'18:00',t:'Fixed job'},{s:'18:00',e:'16:00',t:'Fixed job'}]){blocks=[invalid];await assert.rejects(f.build(),/invalid time block/);assert.equal(f.schedule._planDraft,draft);assert.equal(f.schedule._planDraftSummary,summary);assert.deepEqual(f.data,before);}
  blocks=[{s:'23:34',e:'23:59',t:'Flex study'}];const result=await f.build({chapters:{values:[5]}});assert.equal(result.length,1);assert.equal(result[0].s,'23:34');assert.equal(result[0].e,'23:59');assert.equal(f.schedule.toMinutes(result[0].e)-f.schedule.toMinutes(result[0].s),25);
});
test('focused planner helper loads only on explicit request and a loader failure preserves prior state',async()=>{
  const f=fixture();assert.equal(f.helperType(),'undefined');assert.deepEqual(f.loads,[]);const old=[{id:'reviewed',text:'Old reviewed plan'}];f.schedule._planDraft=old;const oldSummary={kind:'prior'};f.schedule._planDraftSummary=oldSummary;f.node('schedule-smart-plan-preview').innerHTML='Old preview';
  f.hooks.load=()=>{throw Error('Offline script');};await assert.rejects(f.build(),/Offline script/);assert.equal(f.helperType(),'undefined');assert.equal(f.schedule._planDraft,old);assert.equal(f.schedule._planDraftSummary,oldSummary);assert.equal(f.node('schedule-smart-plan-preview').innerHTML,'Old preview');assert.equal(f.writes.length,0);
  f.hooks.load=()=>{};const draft=await f.build();assert.equal(draft.length,4);assert.equal(f.helperType(),'object');assert.deepEqual(f.loads,['js/focused-planning.js','js/focused-planning.js']);
});
test('ordinary task planning remains explicitly loaded and retains its existing one-task-per-slot behavior',async()=>{
  const f=fixture([{s:'16:00',e:'16:15',t:'Flex study'},{s:'17:00',e:'17:30',t:'Flex study'}]);f.tasks.push({id:'low',text:'Low task',priority:'low',estMinutes:25},{id:'high',text:'High task',priority:'high',estMinutes:25},{id:'done',text:'Done task',done:true,priority:'high'});assert.equal(f.helperType(),'undefined');await f.schedule.buildTaskPlan();assert.equal(f.helperType(),'object');assert.deepEqual(f.loads,['js/focused-planning.js']);assert.deepEqual(Array.from(f.schedule._planDraft,item=>[item.taskId,item.s,item.e]),[['high','16:00','16:15'],['low','17:00','17:25']]);assert.equal(f.schedule._planDraftSummary.kind,'tasks');assert.equal(f.schedule._planDraftSummary.partial,1);assert.equal(f.commits.length,0);
});

test('structured timed occurrences subtract exact occupied intervals without double-blocking their materialized text',async()=>{
  const f=fixture();f.calendar.details.exam={id:'exam',start:'16:00',end:'17:00',allDay:false,occurrences:[{dateKey:'2026-11-30',text:'16:00 Exam'}]};f.calendar.events['2026-11-30']=['16:00 Exam'];
  const draft=await f.build();assert.deepEqual(Array.from(draft,item=>[item.s,item.e]),[['17:00','17:25'],['17:25','17:50']]);assert.equal(f.schedule._planDraftSummary.unscheduled.length,2);assert.equal(f.commits.length,0);
});
test('a recurring structured event subtracts its interval on every materialized occurrence date',async()=>{
  const f=fixture();f.calendar.details.recurring={id:'recurring',start:'16:00',end:'17:00',allDay:false,occurrences:[{dateKey:'2026-11-30',text:'16:00 Recurring club'},{dateKey:'2026-12-01',text:'16:00 Recurring club'}]};f.calendar.events={'2026-11-30':['16:00 Recurring club'],'2026-12-01':['16:00 Recurring club']};
  const draft=await f.build({deadline:'2026-12-01'});assert.deepEqual(Array.from(draft,item=>[item.dateKey,item.s,item.e]),[['2026-11-30','17:00','17:25'],['2026-11-30','17:25','17:50'],['2026-12-01','17:00','17:25'],['2026-12-01','17:25','17:50']]);assert.equal(f.schedule._planDraftSummary.unscheduled.length,0);
});
test('all-day, opaque legacy and duplicate unstructured text block the date conservatively',async()=>{
  for(const setup of [f=>{f.calendar.details.day={id:'day',allDay:true,occurrences:[{dateKey:'2026-11-30',text:'Excursion'}]};},f=>{f.calendar.events['2026-11-30']=['Dentist'];},f=>{f.calendar.details.exam={id:'exam',start:'16:00',end:'17:00',allDay:false,occurrences:[{dateKey:'2026-11-30',text:'16:00 Exam'}]};f.calendar.events['2026-11-30']=['16:00 Exam','16:00 Exam'];}]){const f=fixture();setup(f);assert.equal((await f.build()).length,0);assert.equal(f.schedule._planDraftSummary.unscheduled.length,4);assert.equal(f.commits.length,0);}
});
test('only exact valid HQ plan legacy format supplies a bounded busy interval',async()=>{
  const f=fixture();f.calendar.events['2026-11-30']=['HQ plan 16:00–16:30: Prior task'];const draft=await f.build();assert.equal(draft[0].s,'16:30');assert.equal(draft.length,3);
  const malformed=fixture();malformed.calendar.events['2026-11-30']=['HQ plan 16:99–17:00: Bad'];assert.equal((await malformed.build()).length,0);
});
test('invalid structured event times or calendar snapshot failures preserve the reviewed preview',async()=>{
  const f=fixture();await f.build();const draft=f.schedule._planDraft,saved=structuredClone(f.data);f.calendar.details.bad={start:'16:99',end:'18:00',occurrences:[{dateKey:'2026-11-30',text:'Bad'}]};await assert.rejects(f.build(),/Calendar event time/);assert.equal(f.schedule._planDraft,draft);assert.deepEqual(f.data,saved);
  delete f.calendar.details.bad;f.hooks.read=()=>{throw Error('Storage read failed');};await assert.rejects(f.build(),/Storage read failed/);assert.equal(f.schedule._planDraft,draft);assert.deepEqual(f.data,saved);
});
test('focused Apply checks persisted profile and calendar freshness and preserves preview on failure',async()=>{
  for(const change of [f=>f.calendar.revision++,f=>f.schedule.profiles.test.changed=true,f=>delete f.data.hq_active_schedule_profile,f=>f.data.hq_schedule_profiles.test.changed=true]){
    const f=fixture();await f.build();f.data.hq_schedule_profiles={test:{}};f.data.hq_active_schedule_profile='test';const preview=f.schedule._planDraft;change(f);await assert.rejects(f.schedule.applyTaskPlan(),/changed/);assert.equal(f.commits.length,0);assert.equal(f.schedule._planDraft,preview);
  }
});
test('focused Apply sends its revision guard first and authority rejects a later calendar race',async()=>{
  const f=fixture();await f.build();f.data.hq_schedule_profiles={test:{}};f.data.hq_active_schedule_profile='test';await f.schedule.applyTaskPlan();assert.equal(f.commits.length,1);assert.equal(f.commits[0][0].type,'assertRevision');assert.equal(f.commits[0][0].revision,0);assert.equal(f.commits[0].length,7);assert.equal(f.commits[0][1].type,'assertScheduleProfile');assert.equal(f.commits[0].at(-1).type,'recordScheduleUndo');assert.equal(f.schedule._planDraft.length,0);
  const stale=fixture();await stale.build();stale.data.hq_schedule_profiles={test:{}};stale.data.hq_active_schedule_profile='test';const preview=stale.schedule._planDraft;stale.hooks.commit=()=>{stale.calendar.revision++;};await assert.rejects(stale.schedule.applyTaskPlan(),/Calendar changed/);assert.equal(stale.commits.length,0);assert.equal(stale.schedule._planDraft,preview);
});
test('focused Apply asks the authority to persist Undo and never performs a second receipt storage write',async()=>{
  const f=fixture();await f.build();f.seedProfile();f.hooks.write=values=>{if(Object.hasOwn(values,'hq_schedule_plan_undo_v1'))throw Error('Separate Undo write must not run');};f.hooks.remove=keys=>{if((Array.isArray(keys)?keys:[keys]).includes('hq_schedule_plan_undo_v1'))throw Error('Separate Undo delete must not run');};await f.schedule.applyTaskPlan();assert.equal(f.commits.length,1);assert.deepEqual(f.commits[0].map(action=>action.type),['assertRevision','assertScheduleProfile','addLegacy','addLegacy','addLegacy','addLegacy','recordScheduleUndo']);
});
test('profile changes during calendar read and old unchecked previews cannot be applied',async()=>{
  const f=fixture();f.hooks.read=()=>{f.schedule.profiles.test.changed=true;};await assert.rejects(f.build(),/Timetable changed/);assert.equal(f.writes.length,0);
  const old=fixture();await old.build();old.schedule._planDraftSummary.version=1;await assert.rejects(old.schedule.applyTaskPlan(),/older preview/);assert.equal(old.commits.length,0);
});
test('applying an earlier preview never dismisses a newer preview prepared during the commit',async()=>{
  const f=fixture();await f.build();f.seedProfile();f.hooks.commit=async()=>{await f.build({chapters:{values:[11]}});};await f.schedule.applyTaskPlan();assert.equal(f.commits.length,1);assert.equal(f.schedule._planDraft.length,1);assert.match(f.schedule._planDraft[0].text,/Chapter 11/);assert.equal(f.data.hq_schedule_plan_draft_v1[0].text,f.schedule._planDraft[0].text);
});
test('a newer preview during helper loading or snapshot read aborts Apply before any commit',async()=>{
  for(const phase of ['load','read']){const f=fixture();await f.build();f.seedProfile();f.hooks[phase]=async()=>{f.hooks[phase]=()=>{};await f.build({chapters:{values:[11]}});};await assert.rejects(f.schedule.applyTaskPlan(),/Preview changed/);assert.equal(f.commits.length,0);assert.match(f.schedule._planDraft[0].text,/Chapter 11/);assert.match(f.data.hq_schedule_plan_draft_v1[0].text,/Chapter 11/);}
});

test('nested storage property reordering permits focused Apply and matching-profile restore',async()=>{
  const original={name:'Synthetic Maths',days:{mon:[{s:'16:00',e:'18:00',t:'Flex study',meta:{colour:'blue',enabled:true}}]},settings:{rotation:2,alternate:false}};
  const reordered={settings:{alternate:false,rotation:2},days:{mon:[{meta:{enabled:true,colour:'blue'},t:'Flex study',e:'18:00',s:'16:00'}]},name:'Synthetic Maths'};
  assert.notEqual(JSON.stringify(original),JSON.stringify(reordered));
  const f=fixture();f.schedule.profiles.test=original;await f.build();f.seedProfile();f.data.hq_schedule_profiles.test=reordered;
  const saved=structuredClone(f.data),expected=structuredClone(f.schedule._planDraft);
  await f.schedule.applyTaskPlan();assert.equal(f.commits.length,1);assert.equal(f.schedule._planDraft.length,0);
  const reload=fixture();reload.schedule.profiles.test=structuredClone(reordered);await reload.schedule.restorePlanDraft(saved);
  assert.deepEqual(JSON.parse(JSON.stringify(reload.schedule._planDraft)),JSON.parse(JSON.stringify(expected)));assert.equal(reload.writes.length,0);
});

test('canonical profile identity retains array order, changed times and extra fields as meaningful changes',async()=>{
  const original={name:'Synthetic Maths',days:{mon:[{s:'16:00',e:'17:00',t:'Flex study'},{s:'17:00',e:'18:00',t:'Flex study'}]}};
  for(const mutate of [profile=>profile.days.mon.reverse(),profile=>profile.days.mon[0].e='16:45',profile=>profile.extra='changed']){
    const f=fixture();f.schedule.profiles.test=structuredClone(original);await f.build();f.seedProfile();const saved=structuredClone(f.data),preview=f.schedule._planDraft;mutate(f.data.hq_schedule_profiles.test);
    await assert.rejects(f.schedule.applyTaskPlan(),/Saved timetable changed/);assert.equal(f.commits.length,0);assert.equal(f.schedule._planDraft,preview);assert.equal(f.writes.length,1);
    const reload=fixture();reload.schedule.profiles.test=structuredClone(f.data.hq_schedule_profiles.test);await reload.schedule.restorePlanDraft(saved);assert.equal(reload.schedule._planDraft.length,0);assert.equal(reload.writes.length,0);
  }
});

test('non-JSON and cyclic timetable profile values reject before any preview write',async()=>{
  const values=[undefined,Infinity,NaN,()=>{},Symbol('invalid'),new Date('2026-11-30'),new Map(),new Set()];
  const cycle={};cycle.self=cycle;values.push(cycle);
  const symbolKeyed={};symbolKeyed[Symbol('hidden')]=true;values.push(symbolKeyed);
  for(const value of values){const f=fixture();f.schedule.profiles.test={name:'Invalid profile',value};await assert.rejects(f.build(),/unsupported data/);assert.equal(f.writes.length,0);assert.equal(f.commits.length,0);assert.equal(f.schedule._planDraft.length,0);}
});

test('unsupported profile object and array shapes reject without evaluating accessors',async()=>{
  let getterCalls=0;
  class ProfileClass{constructor(){this.name='Class profile';}}
  const inherited=Object.create({days:{mon:[{s:'16:00',e:'18:00',t:'Flex study'}]}});inherited.name='Inherited profile';
  const accessor={};Object.defineProperty(accessor,'days',{enumerable:true,get(){getterCalls++;return {};}});
  const nonenumerable={};Object.defineProperty(nonenumerable,'hidden',{value:'unrepresented',enumerable:false});
  const extraArray=[];extraArray.extra='unrepresented';
  const symbolArray=[];symbolArray[Symbol('hidden')]=true;
  const accessorArray=[];Object.defineProperty(accessorArray,'0',{enumerable:true,get(){getterCalls++;return 'hidden';}});
  const sparseArray=Array(1);
  for(const value of [new ProfileClass(),inherited,accessor,nonenumerable,extraArray,symbolArray,accessorArray,sparseArray]){
    const f=fixture();f.schedule.profiles.test={name:'Invalid nested shape',value};await assert.rejects(f.build(),/unsupported data/);assert.equal(f.writes.length,0);assert.equal(f.commits.length,0);
  }
  const f=fixture();f.schedule.profiles.test=inherited;await assert.rejects(f.build(),/unsupported data/);assert.equal(f.writes.length,0);assert.equal(getterCalls,0);
});

test('ordinary cross-realm and null-prototype plain profile objects remain supported',async()=>{
  const crossRealm=vm.runInNewContext("({name:'Cross realm',days:{mon:[{s:'16:00',e:'18:00',t:'Flex study'}]}})");
  const nullPrototype=Object.assign(Object.create(null),{name:'Null prototype',days:Object.assign(Object.create(null),{mon:[{s:'16:00',e:'18:00',t:'Flex study'}]})});
  for(const profile of [crossRealm,nullPrototype]){const f=fixture();f.schedule.profiles.test=profile;assert.equal((await f.build()).length,4);assert.equal(f.writes.length,1);}
});

function gate(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
async function previewWaiter(){for(let attempt=0;attempt<1000;attempt++){if((await navigator.locks.query()).pending.some(lock=>lock.name==='hq-schedule-preview'))return;await new Promise(resolve=>setTimeout(resolve,1));}assert.fail('Preview operation did not wait on the shared lock.');}

test('pending focused or ordinary publication survives an older Apply conditional dismissal',async()=>{
  for(const kind of ['focused','tasks']){
    const f=fixture();await f.build();f.seedProfile();f.tasks.push({id:'new-task',text:'New ordinary preview',priority:'high',estMinutes:25});f.data.hq_tasks=structuredClone(f.tasks);
    const entered=gate(),release=gate();let removals=0;
    f.hooks.write=async values=>{if(values.hq_schedule_plan_summary_v1?.kind===kind){entered.resolve();await release.promise;}};
    f.hooks.remove=()=>{removals++;};
    const newer=kind==='focused'?f.build({chapters:{values:[11]}}):f.schedule.buildTaskPlan();
    await entered.promise;
    const applied=f.schedule.applyTaskPlan();
    try{await previewWaiter();assert.equal(removals,0);}finally{release.resolve();}
    const expected=await newer;await applied;
    assert.equal(f.commits.length,1);assert.equal(removals,0);assert.equal(f.schedule._planDraft,expected);assert.equal(f.schedule._planDraftSummary.kind,kind);
    assert.deepEqual(JSON.parse(JSON.stringify(f.data.hq_schedule_plan_draft_v1)),JSON.parse(JSON.stringify(expected)));
    assert.equal(f.data.hq_schedule_plan_summary_v1.kind,kind);
  }
});

test('new publication queued during older Apply removal appears after removal completes',async()=>{
  const f=fixture();await f.build();f.seedProfile();const entered=gate(),release=gate();
  f.hooks.remove=async()=>{entered.resolve();await release.promise;};
  const applied=f.schedule.applyTaskPlan();await entered.promise;
  const newer=f.build({chapters:{values:[11]}});
  try{await previewWaiter();}finally{release.resolve();}
  await applied;const expected=await newer;
  assert.equal(f.schedule._planDraft,expected);assert.match(f.data.hq_schedule_plan_draft_v1[0].text,/Chapter 11/);
  assert.deepEqual(JSON.parse(JSON.stringify(f.schedule._planDraftSummary)),JSON.parse(JSON.stringify(f.data.hq_schedule_plan_summary_v1)));
});

test('failed older removal releases preview lock and preserves later publication',async()=>{
  const f=fixture();await f.build();f.seedProfile();const entered=gate(),release=gate();
  f.hooks.remove=async()=>{entered.resolve();await release.promise;throw Error('Remove quota');};
  const applied=f.schedule.applyTaskPlan();const refused=assert.rejects(applied,/Remove quota/);await entered.promise;
  const newer=f.build({chapters:{values:[11]}});
  try{await previewWaiter();}finally{release.resolve();}
  await refused;const expected=await newer;
  assert.equal(f.schedule._planDraft,expected);assert.match(f.data.hq_schedule_plan_draft_v1[0].text,/Chapter 11/);
});

test('older page Apply cannot remove another page durable preview even with unchanged local references',async()=>{
  const f=fixture();await f.build();f.seedProfile();const reviewed=f.schedule._planDraft;
  const other=fixture();await other.build({chapters:{values:[99]}});
  f.ctx.Calendar.render=async()=>{Object.assign(f.data,structuredClone(other.data));};
  let removals=0;f.hooks.remove=()=>{removals++;};
  await f.schedule.applyTaskPlan();
  assert.equal(removals,0);assert.equal(f.schedule._planDraft,reviewed);assert.match(f.data.hq_schedule_plan_draft_v1[0].text,/Chapter 99/);
});

function seedFocusedTasks(f,tasks=[{id:'math-a',text:'Maths practice',priority:'high',estMinutes:25}]){
  f.tasks.push(...structuredClone(tasks));f.seedProfile();f.data.hq_tasks=structuredClone(f.tasks);
}
test('task-derived focused previews retain all eight selected resources and request the authority guard',async()=>{
  const f=fixture([{s:'16:00',e:'20:00',t:'Flex study'}]);seedFocusedTasks(f,Array.from({length:8},(_,i)=>({id:'math-'+i,text:'Maths practice '+i,priority:'high'})));
  const draft=await f.build({chapters:undefined});assert.equal(draft.length,8);assert.equal(f.schedule._planDraftSummary.taskDerived,true);assert.equal(f.schedule._planDraftSummary.taskIds.length,8);
  await f.schedule.applyTaskPlan();const guard=f.commits[0].find(action=>action.type==='assertScheduleTasks');assert.deepEqual(guard.ids,Array.from({length:8},(_,i)=>'math-'+i));assert.equal(JSON.parse(guard.basis).tasks.length,8);
});
test('task-derived focused Apply rejects edited, completed, missing and duplicate memory or persisted tasks without losing preview',async()=>{
  for(const change of [f=>f.tasks[0].done=true,f=>f.tasks[0].text='Changed',f=>f.tasks.splice(0,1),f=>f.tasks.push({...f.tasks[0]}),f=>f.data.hq_tasks[0].done=true,f=>f.data.hq_tasks[0].text='Changed',f=>f.data.hq_tasks.splice(0,1),f=>f.data.hq_tasks.push({...f.data.hq_tasks[0]}),f=>f.data.hq_tasks[0].estMinutes=60]){
    const f=fixture();seedFocusedTasks(f);await f.build({chapters:undefined});const preview=f.schedule._planDraft;change(f);const before=structuredClone(f.data);
    await assert.rejects(f.schedule.applyTaskPlan(),/Tasks changed/);assert.equal(f.commits.length,0);assert.equal(f.schedule._planDraft,preview);assert.deepEqual(f.data,before);
  }
});
test('task-derived focused restore binds task identities, texts, remainder and exact draft while legacy linked drafts require rebuild',async()=>{
  const f=fixture([{s:'16:00',e:'16:30',t:'Flex study'}]);seedFocusedTasks(f,[{id:'a',text:'Maths one'},{id:'b',text:'Maths two'}]);await f.build({chapters:undefined});const saved=structuredClone(f.data);
  const reload=fixture();seedFocusedTasks(reload,[{text:'Maths two',id:'b'},{text:'Maths one',id:'a'}]);await reload.schedule.restorePlanDraft(saved);assert.equal(reload.schedule._planDraft.length,1);
  for(const mutate of [copy=>copy.hq_schedule_plan_draft_v1[0].text='Wrong task',copy=>copy.hq_schedule_plan_draft_v1[0].taskId='b',copy=>copy.hq_schedule_plan_summary_v1.unscheduled[0].label='Wrong remainder',copy=>copy.hq_schedule_plan_summary_v1.taskIds=['b','a'],copy=>{delete copy.hq_schedule_plan_summary_v1.taskDerived;delete copy.hq_schedule_plan_summary_v1.taskIds;delete copy.hq_schedule_plan_summary_v1.taskBasis;delete copy.hq_schedule_plan_summary_v1.draftBasis;}]){
    const copy=structuredClone(saved);mutate(copy);const before=structuredClone(copy);await reload.schedule.restorePlanDraft(copy);assert.equal(reload.schedule._planDraft.length,0);assert.deepEqual(copy,before);
    f.schedule._planDraft=copy.hq_schedule_plan_draft_v1;f.schedule._planDraftSummary=copy.hq_schedule_plan_summary_v1;await assert.rejects(f.schedule.applyTaskPlan(),/rebuild/i);assert.equal(f.commits.length,0);
  }
  reload.tasks[0].done=true;await reload.schedule.restorePlanDraft(saved);assert.equal(reload.schedule._planDraft.length,0);
});
test('a selected but unscheduled focused task remains part of the reviewed task basis',async()=>{
  const f=fixture([{s:'16:00',e:'16:30',t:'Flex study'}]);seedFocusedTasks(f,[{id:'a',text:'Maths one'},{id:'b',text:'Maths two'}]);await f.build({chapters:undefined});const draft=f.schedule._planDraft;assert.equal(draft.length,1);assert.equal(f.schedule._planDraftSummary.unscheduled.length,1);f.data.hq_tasks[1].text='Changed remainder';await assert.rejects(f.schedule.applyTaskPlan(),/Tasks changed/);assert.equal(f.commits.length,0);assert.equal(f.schedule._planDraft,draft);
});
test('chapter and generated-label focused previews remain independent of unrelated task edits',async()=>{
  for(const options of [{chapters:{values:[5]}},{chapters:undefined,subject:'History'}]){
    const f=fixture();seedFocusedTasks(f);await f.build(options);assert.equal(f.schedule._planDraftSummary.taskDerived,undefined);f.tasks[0].done=true;f.data.hq_tasks[0].text='Changed';await f.schedule.applyTaskPlan();assert.equal(f.commits.length,1);assert(!f.commits[0].some(action=>action.type==='assertScheduleTasks'));
  }
});
test('failed or oversized task-derived focused publication preserves the old reviewed draft and saved pair',async()=>{
  const f=fixture();seedFocusedTasks(f);await f.build({chapters:undefined});const preview=f.schedule._planDraft,before=structuredClone(f.data);f.hooks.write=()=>{throw Error('Quota');};await assert.rejects(f.build({chapters:undefined,minutes:60}),/Quota/);assert.equal(f.schedule._planDraft,preview);assert.deepEqual(f.data,before);
  const big=fixture();seedFocusedTasks(big,[{id:'a',text:'Maths one',venture:'x'.repeat(10000)}]);await assert.rejects(big.build({chapters:undefined}),/planning limit/);assert.equal(big.writes.length,0);assert.equal(big.commits.length,0);
});
