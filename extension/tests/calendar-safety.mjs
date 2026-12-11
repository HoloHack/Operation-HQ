import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
const data={};
const context=vm.createContext({chrome:{storage:{local:{async get(keys){return Object.fromEntries(keys.map(k=>[k,structuredClone(data[k])]));},async set(values){Object.assign(data,structuredClone(values));}}}},structuredClone,crypto:webcrypto,Date});
vm.runInContext(readFileSync(new URL('../js/calendar-repository.js',import.meta.url),'utf8'),context);
const repo=vm.runInContext('CalendarRepository',context);
await repo.addLegacy('2026-10-08','Original');const before=JSON.stringify(data);
for(const actions of [
 Array.from({length:251},()=>({type:'addLegacy',dateKey:'2026-10-08',text:'Extra'})),
 [{type:'addLegacy',dateKey:'2026-02-31',text:'Impossible'}],
 [{type:'addLegacy',dateKey:'2026-10-08',text:'x'.repeat(501)}],
 [{type:'upsertEvent',event:{id:'constructor',date:'2026-10-08',title:'Bad ID',occurrences:[{dateKey:'2026-10-08',text:'Bad'}]}}],
 [{type:'upsertEvent',event:{id:'too-many',date:'2026-10-08',title:'Too many',occurrences:Array.from({length:201},()=>({dateKey:'2026-10-08',text:'Overflow'}))}}],
 [{type:'addLegacy',dateKey:'2026-10-08',text:'First'},{type:'addLegacy',dateKey:'invalid',text:'Second'}],
]){await assert.rejects(repo.transaction(actions));assert.equal(JSON.stringify(data),before,'Rejected transaction changed storage');}
const success=await repo.addLegacy('2026-10-09','Valid afterwards');assert.equal(data.hq_calendar_revision_v1,2);
await repo.undo(success.inverse);assert.deepEqual(data.hq_calendar_events,{'2026-10-08':['Original']});
console.log('✓ Calendar rejects oversized/invalid transactions atomically, preserves content, and recovers after rejection');

function quickFixture(value){
 const saved={},writes=[],nodes=new Map();let rendered=0,materialized=0;
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',classList:{add(){},remove(){}}});return nodes.get(id);};
 const ctx=vm.createContext({structuredClone,crypto:webcrypto,Date,chrome:{storage:{local:{async get(keys){return Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>Object.hasOwn(saved,k)).map(k=>[k,structuredClone(saved[k])]));},async set(values){writes.push(structuredClone(values));Object.assign(saved,structuredClone(values));},async remove(keys){for(const key of Array.isArray(keys)?keys:[keys])delete saved[key];}}}}});
 vm.runInContext(readFileSync(new URL('../js/calendar-repository.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('../js/calendar.js',import.meta.url),'utf8')+'\nthis.calendar=Calendar;this.repository=CalendarRepository;',ctx);
 const calendar=ctx.calendar,original=calendar.materialize;calendar.el=node;calendar.render=async()=>{rendered++;};calendar.materialize=event=>{materialized++;return original.call(calendar,event);};node('cal-quick-input').value=value;
 return {saved,writes,node,calendar,repo:ctx.repository,counts:()=>({rendered,materialized})};
}
for(const input of ['Lesson 2030-01-01 at 10:00 for 0m','Lesson 2030-01-01 at 23:59 for 1m','Lesson 2030-01-01 at 10:00 for 1.5m']){
 const f=quickFixture(input);await f.repo.addLegacy('2030-01-01','Keep existing');const before=structuredClone(f.saved),count=f.writes.length;
 await f.calendar.quickAdd();assert.deepEqual(f.saved,before);assert.equal(f.writes.length,count);assert.equal(f.node('cal-quick-input').value,input);assert.match(f.node('cal-quick-status').textContent,/End time must be after start time/);assert.deepEqual(f.counts(),{rendered:0,materialized:0});
}
for(const [input,start,end,allDay]of [['Lesson 2030-01-01 at 10:00 for 45m','10:00','10:45',false],['Lesson 2030-01-01','','',true],['Lesson 2030-01-01 at 10:00 for 0.5h','10:00','10:30',false]]){
 const f=quickFixture(input);await f.calendar.quickAdd();const event=Object.values(f.saved.hq_calendar_details_v2)[0];assert.equal(event.start,start);assert.equal(event.end,end);assert.equal(event.allDay,allDay);assert.equal(event.occurrences.length,1);assert.equal(f.saved.hq_calendar_events['2030-01-01'].length,1);assert.equal(f.node('cal-quick-input').value,'');assert.deepEqual(f.counts(),{rendered:1,materialized:1});assert.equal(f.saved.hq_calendar_undo_v2.inverse.length,1);
}
console.log('✓ Actual Calendar quick add validates timed events before materialization or writes, preserves rejected input, and accepts positive/all-day events');
