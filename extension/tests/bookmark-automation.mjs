import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const ctx=vm.createContext({console,Date});vm.runInContext(fs.readFileSync(new URL('../js/bookmark-automation.js',import.meta.url),'utf8'),ctx);const Queue=vm.runInContext('BookmarkAutoQueue',ctx);
function fixture(){
 const data={},calls=[],alarms=new Map();let busy=false,time=1000,sort=async entry=>{calls.push(entry);return {done:true,outcome:'sorted',title:'Maths'};};
 const storage={async get(keys){return Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,structuredClone(data[k])]));},async set(v){Object.assign(data,structuredClone(v));}};
 const locks={async request(name,opts,run){if(typeof opts==='function')return opts();return run(busy&&name==='hq-bookmark-mutations'?null:{});}};
 const options={storage,locks,alarms:{async create(n,v){alarms.set(n,v);},async clear(n){alarms.delete(n);}},sort:entry=>sort(entry),now:()=>time};
 return {data,calls,alarms,queue:new Queue(options),restart:()=>new Queue(options),busy:v=>busy=v,advance:v=>time+=v,sort:v=>sort=v};
}
const bm={url:'https://example.org/math',parentId:'1'};
test('busy lock keeps new work durable and resumes after a worker restart',async()=>{const f=fixture();f.busy(true);await f.queue.enqueue('one',bm);assert.equal(f.calls.length,0);assert.equal(f.data[f.queue.key].length,1);assert(f.alarms.has(f.queue.alarm));f.busy(false);await f.restart().wake();assert.equal(f.calls.length,1);assert.equal(f.data[f.queue.key].length,0);assert(!f.alarms.has(f.queue.alarm));});
test('late titles coalesce without duplicate moves',async()=>{const f=fixture();f.busy(true);await f.queue.enqueue('one',bm);await f.queue.changed('one',{title:'Maths chapter 7'});f.busy(false);await f.queue.wake();assert.equal(f.calls.length,1);assert.equal(f.calls[0].version,2);});
test('uncertain links stop alarms after three attempts and wake on new evidence',async()=>{const f=fixture();f.sort(async()=>({done:false,outcome:'needs-evidence'}));await f.queue.enqueue('one',bm);for(let i=0;i<2;i++){f.advance(60001);await f.queue.wake();}assert.equal(f.data[f.queue.key][0].nextAt,null);assert(!f.alarms.has(f.queue.alarm));assert.equal(f.data[f.queue.statusKey].needsEvidence,1);f.sort(async()=>({done:true,outcome:'sorted',title:'Chess'}));await f.queue.changed('one',{title:'Chess lesson'});assert.equal(f.data[f.queue.key].length,0);});
test('manual moves and deletion cancel queued work',async()=>{const f=fixture();f.busy(true);await f.queue.enqueue('one',bm);await f.queue.cancel('one');f.busy(false);await f.queue.wake();assert.equal(f.calls.length,0);assert.equal(f.data[f.queue.key].length,0);});
test('links saved while automatic sorting is off never enter its later work',async()=>{const f=fixture();f.data.hq_realtime_sort_enabled=false;await f.queue.enqueue('one',bm);assert.equal(f.calls.length,0);assert.equal(f.data[f.queue.key],undefined);f.data.hq_realtime_sort_enabled=true;await f.queue.wake();assert.equal(f.calls.length,0);});
test('disabling pauses already queued work until re-enabled',async()=>{const f=fixture();f.busy(true);await f.queue.enqueue('one',bm);f.data.hq_realtime_sort_enabled=false;f.busy(false);await f.queue.wake();assert.equal(f.calls.length,0);assert(!f.alarms.has(f.queue.alarm));f.data.hq_realtime_sort_enabled=true;await f.queue.wake();assert.equal(f.calls.length,1);});
test('a failed move keeps its work and a visible error for retry',async()=>{const f=fixture();f.sort(async()=>{throw Error('Chrome move failed');});await f.queue.enqueue('one',bm);assert.equal(f.data[f.queue.key].length,1);assert.match(f.data[f.queue.statusKey].lastError,/Chrome move failed/);assert(f.alarms.has(f.queue.alarm));});
test('an interrupted transaction pauses automation until undo recovery',async()=>{const f=fixture();f.data.hq_bookmark_pending_v1={moves:[{id:'old'}]};await f.queue.enqueue('one',bm);assert.equal(f.calls.length,0);assert.equal(f.data[f.queue.key].length,1);assert.match(f.data[f.queue.statusKey].lastError,/Undo/);});
test('a stale acknowledgement cannot delete newer queued evidence',async()=>{const f=fixture();f.sort(async()=>{await f.queue.edit(items=>items.map(v=>({...v,version:v.version+1,url:'https://example.org/science'})));return {done:true,outcome:'sorted'};});await f.queue.enqueue('one',bm);assert.equal(f.data[f.queue.key].length,1);assert.equal(f.data[f.queue.key][0].url,'https://example.org/science');});
test('corrupt saved work fails closed and remains untouched',async()=>{const f=fixture();f.data[f.queue.key]='corrupt';await assert.rejects(f.queue.enqueue('one',bm),/left untouched/);assert.equal(f.data[f.queue.key],'corrupt');assert.equal(f.calls.length,0);});
test('worker runs handle at most 25 links and retain the remainder',async()=>{const f=fixture();f.data[f.queue.key]=Array.from({length:30},(_,i)=>({id:String(i),...bm,version:1,attempts:0,nextAt:1}));await f.queue.wake();assert.equal(f.calls.length,25);assert.equal(f.data[f.queue.key].length,5);assert(f.alarms.has(f.queue.alarm));});
test('unknown title changes do not enroll the existing collection',async()=>{const f=fixture();await f.queue.changed('unknown',{title:'Maths'});assert.equal(f.calls.length,0);assert.equal(f.data[f.queue.key].length,0);});

test('a move failure journal stops the rest of its batch and survives subsequent wakes',async()=>{
 const f=fixture();f.busy(true);await f.queue.enqueue('one',bm);await f.queue.enqueue('two',bm);f.busy(false);
 let moves=0;f.sort(async()=>{moves++;f.data.hq_bookmark_pending_v1={moves:[{id:'one'}]};throw Error('journal commit failed');});
 await f.queue.wake();assert.equal(moves,1);assert.equal(f.data[f.queue.key].length,2);
 await f.restart().wake();assert.equal(moves,1);assert.equal(f.data.hq_bookmark_pending_v1.moves[0].id,'one');
});
test('persistent Chrome errors stop automatic polling after three attempts',async()=>{
 const f=fixture();let calls=0;f.sort(async()=>{calls++;throw Error('Chrome unavailable');});await f.queue.enqueue('one',bm);
 for(let i=0;i<4;i++){f.advance(60001);await f.queue.wake();}
 assert.equal(calls,3);assert.equal(f.data[f.queue.key][0].nextAt,null);assert(!f.alarms.has(f.queue.alarm));
 assert.match(f.data[f.queue.statusKey].lastError,/Chrome unavailable/);
});
test('cancelling the last waiting link clears its alarm immediately',async()=>{const f=fixture();f.busy(true);await f.queue.enqueue('one',bm);await f.queue.cancel('one');assert(!f.alarms.has(f.queue.alarm));});

test('one folder removal cancels its verified nested queue entries without resurrecting them after restart',async()=>{
 const f=fixture();f.busy(true);for(const id of ['root','child','deep','unrelated'])await f.queue.enqueue(id,bm);
 const node={id:'root',children:[{id:'child',parentId:'root',url:bm.url},{id:'nested',parentId:'root',children:[{id:'deep',parentId:'nested',url:bm.url}]}]};
 let queueWrites=0;const set=f.queue.storage.set;f.queue.storage.set=async values=>{if(Object.hasOwn(values,f.queue.key))queueWrites++;return set(values);};
 await f.queue.cancel('root',node);assert.equal(queueWrites,1);assert.deepEqual(Array.from(f.data[f.queue.key],entry=>entry.id),['unrelated']);
 f.busy(false);await f.restart().wake();assert.deepEqual(f.calls.map(entry=>entry.id),['unrelated']);assert.equal(f.data[f.queue.key].length,0);
});
test('missing or mismatched removal subtree only authorizes root cancellation',async()=>{
 for(const node of [undefined,{id:'other',children:[{id:'child',parentId:'other'}]},{id:'root'}]){
  const f=fixture();f.busy(true);for(const id of ['root','child'])await f.queue.enqueue(id,bm);await f.queue.cancel('root',node);assert.deepEqual(Array.from(f.data[f.queue.key],entry=>entry.id),['child']);
 }
});
test('malformed, cyclic or oversized removal subtrees preserve all queued bytes',async()=>{
 const cycle={id:'root',parentId:'child',children:[]},child={id:'child',parentId:'root',children:[cycle]};cycle.children.push(child);
 for(const node of [{id:'root',children:[{id:'unrelated',parentId:'elsewhere'}]},{id:'root',children:'bad'},cycle,{id:'root',children:Array.from({length:20000},(_,i)=>({id:'child'+i,parentId:'root'}))}]){
  const f=fixture();f.busy(true);await f.queue.enqueue('root',bm);const before=structuredClone(f.data[f.queue.key]);await assert.rejects(f.queue.cancel('root',node),/could not be verified/);assert.deepEqual(f.data[f.queue.key],before);
 }
});
test('deep removal traversal is iterative and retains a concurrent unrelated queue update',async()=>{
 const f=fixture();f.busy(true);for(const id of ['root','deep','unrelated'])await f.queue.enqueue(id,bm);
 const node={id:'root',children:[]};let parent=node;for(let i=0;i<3000;i++){const child={id:i===2999?'deep':'level'+i,parentId:parent.id,children:[]};parent.children.push(child);parent=child;}
 f.queue.locks=navigator.locks;const other=new Queue(f.queue);let enter,release;const entered=new Promise(resolve=>enter=resolve),gate=new Promise(resolve=>release=resolve);const set=f.queue.storage.set;let hold=true;
 f.queue.storage.set=async values=>{if(Object.hasOwn(values,f.queue.key)&&hold){hold=false;enter();await gate;}return set(values);};
 const removal=f.queue.cancel('root',node);await entered;const update=other.edit(items=>items.map(entry=>entry.id==='unrelated'?{...entry,version:entry.version+1,url:'https://example.org/updated'}:entry));release();await Promise.all([removal,update]);
 assert.deepEqual(Array.from(f.data[f.queue.key],entry=>[entry.id,entry.version,entry.url]),[['unrelated',2,'https://example.org/updated']]);
});

test('overlapping wake callers await the follow-up pass before acknowledging completion',async()=>{
 const f=fixture();f.queue.schedule=async()=>{};
 let finishFirst,finishSecond,signalFirst,signalSecond,calls=0;
 const firstStarted=new Promise(resolve=>signalFirst=resolve),secondStarted=new Promise(resolve=>signalSecond=resolve);
 f.queue.drain=async()=>{calls++;if(calls===1){signalFirst();await new Promise(resolve=>finishFirst=resolve);return {pass:1};}signalSecond();await new Promise(resolve=>finishSecond=resolve);return {pass:2};};
 const first=f.queue.wake();await firstStarted;let secondFinished=false;const second=f.queue.wake().then(v=>{secondFinished=true;return v;});
 await new Promise(setImmediate);finishFirst();await secondStarted;await new Promise(setImmediate);
 assert.equal(secondFinished,false,'A retry returned while its coalesced pass was still running');finishSecond();
 assert.deepEqual(await first,{pass:2});assert.deepEqual(await second,{pass:2});assert.equal(calls,2);
});
