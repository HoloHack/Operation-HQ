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
  const data={},writes=[],toasts=[],elements=new Map(),loads=[],hooks={write:()=>{},remove:()=>{},load:()=>{}};let loaded=false;
  const node=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',disabled:false,classList:{remove(){},add(){}}});return elements.get(id);};
  const ctx=vm.createContext({Date:Clock,structuredClone,crypto:webcrypto,console,Tasks:{data:[]},Wallpaper:{toast:text=>toasts.push(text)},document:{getElementById:node},hqLocalDateKey:(date=new Clock())=>key(date),escapeHtml:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),chrome:{storage:{local:{async set(values){await hooks.write(values);writes.push(structuredClone(values));Object.assign(data,structuredClone(values));},async remove(keys){await hooks.remove(keys);for(const k of Array.isArray(keys)?keys:[keys])delete data[k];}}}}});
  vm.runInContext(source,ctx);const schedule=vm.runInContext('Schedule',ctx);
  ctx.ScriptLoader={async load(path){loads.push(path);await hooks.load(path);assert.equal(path,'js/focused-planning.js');if(!loaded){vm.runInContext(helper,ctx);loaded=true;}}};
  schedule.activeId='test';schedule.profiles.test={};schedule.activePhase=()=>null;schedule.blocksFor=(_profile,_day,date)=>typeof blocks==='function'?blocks(key(date)):structuredClone(blocks);
  const build=options=>schedule.buildFocusedPlan({subject:'Maths',chapters:{values:[5,7,8,10]},deadline:'2026-11-30',minutes:25,...options});
  return {schedule,build,data,writes,toasts,node,hooks,loads,helperType:()=>vm.runInContext('typeof HQFocusedPlanning',ctx)};
}
test('packs all four exact requested chapters into one two-hour flex block without calendar writes',async()=>{
  const f=fixture(),draft=await f.build();assert.equal(draft.length,4);assert.deepEqual(Array.from(draft,x=>x.text),[5,7,8,10].map(n=>`Maths · Chapter ${n}`));assert.deepEqual(Array.from(draft,x=>[x.s,x.e]),[['16:00','16:25'],['16:25','16:50'],['16:50','17:15'],['17:15','17:40']]);assert.equal(f.schedule._planDraftSummary.unscheduled.length,0);assert.match(f.schedule.focusPlanMessage(),/4\/4/);assert.match(f.node('schedule-smart-plan-preview').innerHTML,/calendar conflicts not yet checked/);assert.equal(f.writes.length,1);assert.deepEqual(Object.keys(f.writes[0]).sort(),['hq_schedule_plan_draft_v1','hq_schedule_plan_summary_v1']);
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
  const f=fixture();await f.build();const reloaded=fixture();reloaded.schedule.restorePlanDraft(structuredClone(f.data));assert.deepEqual(JSON.parse(JSON.stringify(reloaded.schedule._planDraft)),JSON.parse(JSON.stringify(f.schedule._planDraft)));assert.match(reloaded.schedule.focusPlanMessage(),/4\/4/);reloaded.data.hq_schedule_plan_draft_v1=f.data.hq_schedule_plan_draft_v1;reloaded.data.hq_schedule_plan_summary_v1=f.data.hq_schedule_plan_summary_v1;await reloaded.schedule.dismissTaskPlan();assert.equal(reloaded.schedule._planDraft.length,0);assert.equal(reloaded.schedule._planDraftSummary,null);assert.deepEqual(reloaded.data,{});
  const other=fixture();other.schedule.activeId='other';other.schedule.restorePlanDraft(f.data);assert.equal(other.schedule._planDraft.length,0);
});
test('corrupt restored summaries/time/date fail closed without rewriting stored bytes',async()=>{
  const f=fixture();await f.build();for(const mutate of [saved=>saved.hq_schedule_plan_summary_v1.unscheduled=[null],saved=>saved.hq_schedule_plan_summary_v1.sessionMinutes='25',saved=>saved.hq_schedule_plan_draft_v1[0].s='99:00',saved=>saved.hq_schedule_plan_draft_v1[0].dateKey='2026-02-31']){const saved=structuredClone(f.data);mutate(saved);const before=structuredClone(saved),other=fixture();assert.doesNotThrow(()=>other.schedule.restorePlanDraft(saved));assert.equal(other.schedule._planDraft.length,0);assert.deepEqual(saved,before);assert.equal(other.writes.length,0);}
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
