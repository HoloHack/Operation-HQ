import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const source=fs.readFileSync(new URL('../js/background.js',import.meta.url),'utf8');
function fixture(){
 const node={id:'a',url:'https://example.org/a',title:'Maths',parentId:'from',index:2},classified=structuredClone(node),data={},writes=[],moves=[];let hook=async()=>{};
 const chrome={storage:{local:{async get(keys){return Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,structuredClone(data[k])]));},async set(values){await hook(values,writes.length);writes.push(structuredClone(values));Object.assign(data,structuredClone(values));}}},bookmarks:{async get(){return [structuredClone(node)];},async move(id,{parentId}){assert.equal(data.hq_bookmark_pending_v1.moves[0].phase,'prepared');moves.push(id);node.parentId=parentId;return structuredClone(node);}}};
 const timers=[];
 const ctx=vm.createContext({chrome,crypto:webcrypto,selfMovedIds:new Map(),setTimeout:callback=>timers.push(callback),getBarId:async()=>'1',bookmarkFolderPath:async()=>['Personal']});
 vm.runInContext(source.slice(source.indexOf('async function moveSelf('),source.indexOf('// Queue creation events'))+';this.move=moveSelf',ctx);
 return {node,classified,data,writes,moves,ctx,timers,hook(fn){hook=fn;},move:()=>ctx.move('a','to',classified)};
}
function automaticFixture(){
 const f=fixture(),alarms=new Map();let now=1000;
 Object.assign(f.ctx,{getBarId:async()=>'from',scanLegitFolders:async()=>[],getOrCreateFolderPath:async()=>'to',clearBookmarkDecision:async()=>{},markBookmarkDecision:async()=>assert.fail('Strong classification should move'),Classifier:{shouldNeverSort:()=>false,classify:()=>({path:['School & Academics','Mathematics'],confidence:'high'}),normalizePath:path=>path}});
 vm.runInContext(source.slice(source.indexOf('async function sortAutomaticBookmark('),source.indexOf('const BookmarkAutomation='))+'\nthis.sort=sortAutomaticBookmark;',f.ctx);
 vm.runInContext(fs.readFileSync(new URL('../js/bookmark-automation.js',import.meta.url),'utf8')+'\nthis.Queue=BookmarkAutoQueue;',f.ctx);
 const options={storage:f.ctx.chrome.storage.local,locks:navigator.locks,alarms:{async create(name,value){alarms.set(name,value);},async clear(name){alarms.delete(name);}},sort:entry=>f.ctx.sort(entry),now:()=>now};
 return {...f,alarms,queue:new f.ctx.Queue(options),restart:()=>new f.ctx.Queue(options),advance:milliseconds=>{now+=milliseconds;}};
}
function learningListener(f){
 let handler;const cleared=[];
 const nativeGet=f.ctx.chrome.bookmarks.get;
 f.ctx.chrome.bookmarks.get=async id=>['manual','to'].includes(id)?[{id,title:'Mathematics',parentId:'school'}]:id==='school'?[{id:'school',title:'School & Academics',parentId:'bar'}]:nativeGet(id);
 f.ctx.chrome.bookmarks.onMoved={addListener:fn=>handler=fn};
 Object.assign(f.ctx,{navigator,safely:(_label,fn)=>fn,BookmarkAutomation:f.queue,getBarId:async()=>'bar',Classifier:{normalizePath:path=>path.length===2&&path[0]==='School & Academics'&&path[1]==='Mathematics'?path:null,domainOf:()=>'',fingerprint:()=> 'resource:a'},clearBookmarkDecision:async id=>cleared.push(id)});
 vm.runInContext(source.slice(source.indexOf('async function withBookmarkLock('),source.indexOf('// The service worker is the sole Context Bus writer.'))+source.slice(source.indexOf('function bulkBookmarkOperationActive('),source.indexOf('async function recordBackgroundError(')),f.ctx);
 vm.runInContext(source.slice(source.indexOf('chrome.bookmarks.onMoved.addListener'),source.indexOf('chrome.bookmarks.onRemoved.addListener')),f.ctx);
 return {handler,cleared};
}
test('a manual correction after a rejected automatic move still cancels queued work and learns its destination',async()=>{
 const f=automaticFixture(),listener=learningListener(f);
 f.data[f.queue.key]=[{id:'a',url:f.node.url,parentId:'from',version:1,attempts:1,nextAt:61000}];
 f.ctx.chrome.bookmarks.move=async()=>{throw Error('Temporary native move failure');};
 await assert.rejects(f.move(),/Temporary native move failure/);
 assert.equal(f.ctx.selfMovedIds.has('a'),true);assert.equal(f.data.hq_bookmark_pending_v1.moves[0].phase,'prepared');
 f.node.parentId='manual';await listener.handler('a',{oldParentId:'from',parentId:'manual',oldIndex:2,index:0});
 assert.equal(f.data[f.queue.key].length,0);assert.deepEqual(Array.from(f.data.hq_learned_domains['resource:a']),['School & Academics','Mathematics']);assert.deepEqual(listener.cleared,['a']);
 assert.equal(f.data.hq_bookmark_pending_v1.moves[0].phase,'prepared','Manual correction must not turn uncertain HQ intent into confirmed Undo');
 let mutated=false;await f.ctx.withBookmarkLock(async()=>{mutated=true;});assert.equal(mutated,false,'Learning must not relax the interrupted-mutation gate');
});
test('contended actual learning waits and rejects resource changes before recording a correction',async()=>{
 for(const edit of [null,{url:'https://example.org/replaced'},{title:'Different resource'},{parentId:'elsewhere'}]){
  const f=automaticFixture(),listener=learningListener(f);f.node.parentId='manual';
  let release,ready;const acquired=new Promise(resolve=>ready=resolve);
  const hold=navigator.locks.request('hq-bookmark-mutations',async()=>{ready();await new Promise(resolve=>release=resolve);});await acquired;
  let learning;try{
   learning=listener.handler('a',{oldParentId:'from',parentId:'manual',oldIndex:2,index:2});
   let queued=false;for(let i=0;i<100;i++){if((await navigator.locks.query()).pending.some(lock=>lock.name==='hq-bookmark-mutations')){queued=true;break;}await new Promise(resolve=>setTimeout(resolve,2));}
   assert.equal(queued,true);assert.equal(f.data.hq_learned_domains,undefined);if(edit)Object.assign(f.node,edit);
  }finally{release();await hold;await learning;}
  assert.equal(!!f.data.hq_learned_domains,!edit);
 }
});
test('a delayed event matching uncertain journal intent is not learned after marker loss',async()=>{
 const f=automaticFixture(),listener=learningListener(f);f.ctx.chrome.bookmarks.move=async()=>{throw Error('Uncertain move');};await assert.rejects(f.move(),/Uncertain/);
 f.ctx.selfMovedIds.clear();f.node.parentId='to';const journal=structuredClone(f.data.hq_bookmark_pending_v1);
 f.data[f.queue.key]=[{id:'a',url:f.node.url,parentId:'from',version:1,attempts:1,nextAt:61000}];
 await listener.handler('a',{oldParentId:'from',parentId:'to',oldIndex:2,index:2});
 assert.equal(f.data.hq_learned_domains,undefined);assert.equal(f.data[f.queue.key].length,1);assert.deepEqual(f.data.hq_bookmark_pending_v1,journal);
});
test('bulk-origin events and taxonomy-like paths outside the bar do not become owner corrections',async()=>{
 const bulk=automaticFixture(),listener=learningListener(bulk);bulk.node.parentId='manual';bulk.data.hq_bulk_sort_active={expiresAt:Date.now()+60000};
 await listener.handler('a',{oldParentId:'from',parentId:'manual',oldIndex:2,index:2});bulk.data.hq_bulk_sort_active=null;assert.equal(bulk.data.hq_learned_domains,undefined);
 const outside=automaticFixture(),other=learningListener(outside),get=outside.ctx.chrome.bookmarks.get;outside.node.parentId='manual';
 outside.ctx.chrome.bookmarks.get=async id=>id==='school'?[{id:'school',title:'School & Academics'}]:get(id);
 await other.handler('a',{oldParentId:'from',parentId:'manual',oldIndex:2,index:2});assert.equal(outside.data.hq_learned_domains,undefined);
});
test('only the expected automatic source, target and known indexes suppress a move event',async()=>{
 for(const mismatch of [null,{oldParentId:'other'},{parentId:'manual'},{oldIndex:99},{index:99}]){
  const f=automaticFixture(),listener=learningListener(f);await f.move();
  f.data[f.queue.key]=[{id:'a',url:f.node.url,parentId:'from',version:1,attempts:0,nextAt:1000}];
  const info={oldParentId:'from',parentId:'to',oldIndex:2,index:2,...mismatch};f.node.parentId=info.parentId;await listener.handler('a',info);
  assert.equal(f.data[f.queue.key].length,mismatch?0:1);
  assert.equal(!!f.data.hq_learned_domains,mismatch!==null);
  assert.equal(f.ctx.selfMovedIds.has('a'),mismatch!==null);
 }
});
test('an automatic event arriving before the native acknowledgement is matched and old expiry cannot clear a newer marker',async()=>{
 const f=automaticFixture(),listener=learningListener(f),move=f.ctx.chrome.bookmarks.move;
 f.ctx.chrome.bookmarks.move=async(...args)=>{const moved=await move(...args);await listener.handler('a',{oldParentId:'from',parentId:'to',oldIndex:2,index:moved.index});return moved;};
 await f.move();assert.equal(f.ctx.selfMovedIds.has('a'),false);assert.equal(f.data.hq_learned_domains,undefined);
 const oldTimer=f.timers[0],newMarker={fromParentId:'to',toParentId:'manual'};f.ctx.selfMovedIds.set('a',newMarker);oldTimer();assert.equal(f.ctx.selfMovedIds.get('a'),newMarker);
});
test('failure before issuing the native move does not install a suppression marker',async()=>{
 const f=fixture(),get=f.ctx.chrome.bookmarks.get;let reads=0;
 f.ctx.chrome.bookmarks.get=async(...args)=>{if(++reads===3)throw Error('Final fresh read failed');return get(...args);};
 await assert.rejects(f.move(),/Final fresh read failed/);assert.equal(f.ctx.selfMovedIds.has('a'),false);assert.equal(f.moves.length,0);assert.equal(f.data.hq_bookmark_pending_v1.moves[0].phase,'prepared');
});
test('temporary native bookmark read failure retains actual automatic work across restart and succeeds on retry',async()=>{
 const f=automaticFixture(),get=f.ctx.chrome.bookmarks.get;let unavailable=true,reads=0;
 f.ctx.chrome.bookmarks.get=async(...args)=>{reads++;if(unavailable)throw Error('Temporary Chrome API access failure');return get(...args);};
 await f.queue.enqueue('a',f.classified);
 assert.equal(f.data[f.queue.key].length,1);assert.equal(f.data[f.queue.key][0].attempts,1);assert.match(f.data[f.queue.statusKey].lastError,/access failure/);assert.equal(f.data[f.queue.statusKey].lastOutcome,undefined);assert.equal(f.moves.length,0);assert(f.alarms.has(f.queue.alarm));
 await f.restart().wake();assert.equal(reads,1,'Restart must respect durable retry time');assert.equal(f.data[f.queue.key].length,1);
 unavailable=false;f.advance(60001);await f.restart().wake();assert.equal(f.moves.length,1);assert.equal(f.data[f.queue.key].length,0);assert.equal(f.data[f.queue.statusKey].lastOutcome.outcome,'sorted');assert.equal(f.data.hq_bookmark_undo_v2.length,1);assert(!f.alarms.has(f.queue.alarm));
});
test('ancestor read failures cannot acknowledge an existing bookmark as outside sort scope',async()=>{
 for(const missing of [false,true]){
  const f=automaticFixture(),get=f.ctx.chrome.bookmarks.get;f.node.parentId='child';f.classified.parentId='child';
  f.ctx.chrome.bookmarks.get=async id=>{if(id==='child'){if(missing)return [];throw Error('Ancestor access unavailable');}return get(id);};
  await f.queue.enqueue('a',f.classified);
  assert.equal(f.data[f.queue.key].length,1);assert.equal(f.data[f.queue.key][0].attempts,1);assert.match(f.data[f.queue.statusKey].lastError,/Ancestor access unavailable|ancestor could not be verified/);assert.equal(f.data[f.queue.statusKey].lastOutcome,undefined);assert.equal(f.moves.length,0);assert(f.alarms.has(f.queue.alarm));
 }
});
test('deep or cyclic ancestry stays queued rather than being falsely acknowledged outside scope',async()=>{
 for(const cycle of [false,true]){
  const f=automaticFixture(),get=f.ctx.chrome.bookmarks.get;f.node.parentId='deep-0';f.classified.parentId='deep-0';
  f.ctx.chrome.bookmarks.get=async id=>id==='a'?get(id):[{id,parentId:cycle?'deep-0':Number(id.slice(5))>=33?'from':`deep-${Number(id.slice(5))+1}`}];
  await f.queue.enqueue('a',f.classified);assert.equal(f.data[f.queue.key].length,1);assert.equal(f.data[f.queue.statusKey].lastOutcome,undefined);assert.match(f.data[f.queue.statusKey].lastError,/verification limit/);assert.equal(f.moves.length,0);
 }
 const outside=automaticFixture(),get=outside.ctx.chrome.bookmarks.get;outside.node.parentId='other-root';outside.classified.parentId='other-root';outside.ctx.chrome.bookmarks.get=async id=>id==='a'?get(id):[{id}];
 await outside.queue.enqueue('a',outside.classified);assert.equal(outside.data[outside.queue.key].length,0);assert.equal(outside.data[outside.queue.statusKey].lastOutcome.outcome,'outside-sort-scope');assert.equal(outside.moves.length,0);
});
test('explicit deletion cancellation clears failed work and restart does not resurrect it',async()=>{
 const f=automaticFixture();f.ctx.chrome.bookmarks.get=async()=>{throw Error('Read failed before deletion event');};
 await f.queue.enqueue('a',f.classified);assert.equal(f.data[f.queue.key].length,1);
 await f.queue.cancel('a');assert.equal(f.data[f.queue.key].length,0);assert(!f.alarms.has(f.queue.alarm));
 f.advance(60001);await f.restart().wake();assert.equal(f.data[f.queue.key].length,0);assert.equal(f.moves.length,0);
 const confirmed=automaticFixture();confirmed.ctx.chrome.bookmarks.get=async()=>[];await confirmed.queue.enqueue('a',confirmed.classified);assert.equal(confirmed.data[confirmed.queue.key].length,0);assert.equal(confirmed.data[confirmed.queue.statusKey].lastOutcome.outcome,'deleted');
});
test('actual folder removal listener clears nested deleted work from its single Chrome event',async()=>{
 const f=automaticFixture(),cleared=[];let removed;
 Object.assign(f.ctx,{BookmarkAutomation:f.queue,safely:(_label,handler)=>handler,clearBookmarkDecision:async id=>cleared.push(id)});
 f.ctx.chrome.bookmarks.onRemoved={addListener:handler=>{removed=handler;}};
 vm.runInContext(source.slice(source.indexOf('chrome.bookmarks.onRemoved.addListener'),source.indexOf('// --- Idea Radar')),f.ctx);
 f.data[f.queue.key]=['child','deep','unrelated'].map(id=>({id,url:'https://example.org/'+id,parentId:'folder',version:1,attempts:3,nextAt:null}));
 await removed('folder',{node:{id:'folder',children:[{id:'child',parentId:'folder',url:'https://example.org/child'},{id:'nested',parentId:'folder',children:[{id:'deep',parentId:'nested',url:'https://example.org/deep'}]}]}});
 assert.deepEqual(Array.from(f.data[f.queue.key],entry=>entry.id),['unrelated']);assert.deepEqual(cleared,['folder']);assert.equal(f.data[f.queue.statusKey].needsEvidence,1);
 await f.restart().wake();assert.deepEqual(Array.from(f.data[f.queue.key],entry=>entry.id),['unrelated']);assert.equal(f.moves.length,0);
});
test('actual removal listener without subtree metadata cancels only its verified root',async()=>{
 const f=automaticFixture();let removed;
 Object.assign(f.ctx,{BookmarkAutomation:f.queue,safely:(_label,handler)=>handler,clearBookmarkDecision:async()=>{}});f.ctx.chrome.bookmarks.onRemoved={addListener:handler=>{removed=handler;}};
 vm.runInContext(source.slice(source.indexOf('chrome.bookmarks.onRemoved.addListener'),source.indexOf('// --- Idea Radar')),f.ctx);
 f.data[f.queue.key]=['folder','child'].map(id=>({id,url:'https://example.org/'+id,parentId:'folder',version:1,attempts:3,nextAt:null}));
 await removed('folder');assert.deepEqual(Array.from(f.data[f.queue.key],entry=>entry.id),['child']);
});
test('worker persists prepared intent then applied acknowledgement before committing Undo',async()=>{const f=fixture();await f.move();assert.equal(f.writes[0].hq_bookmark_pending_v1.moves[0].phase,'prepared');assert.equal(f.writes[1].hq_bookmark_pending_v1.moves[0].phase,'applied');assert.equal(f.data.hq_bookmark_undo_v2[0].moves[0].phase,'applied');assert.equal(f.data.hq_bookmark_pending_v1,null);});
test('worker ack failure retains uncertain prepared intent after actual native move',async()=>{const f=fixture();f.hook(async(_v,count)=>{if(count===1)throw Error('ack quota');});await assert.rejects(f.move(),/ack quota/);assert.equal(f.node.parentId,'to');assert.equal(f.data.hq_bookmark_pending_v1.moves[0].phase,'prepared');assert.equal(f.data.hq_bookmark_undo_v2,undefined);});
test('worker final commit failure retains applied recovery instead of dropping it',async()=>{const f=fixture();f.hook(async(_v,count)=>{if(count===2)throw Error('commit quota');});await assert.rejects(f.move(),/commit quota/);assert.equal(f.data.hq_bookmark_pending_v1.moves[0].phase,'applied');});
test('owner move into exact target during journal write is not attributed to HQ',async()=>{const f=fixture();f.hook(async(_v,count)=>{if(count===0)f.node.parentId='to';});await assert.rejects(f.move(),/changed while/);assert.equal(f.moves.length,0);assert.equal(f.data.hq_bookmark_pending_v1.moves[0].phase,'prepared');});
test('worker refuses to overwrite any existing interrupted journal',async()=>{const f=fixture();const old={id:'old',moves:[{id:'other'}]};f.data.hq_bookmark_pending_v1=old;await assert.rejects(f.move(),/recovery review/);assert.deepEqual(f.data.hq_bookmark_pending_v1,old);assert.equal(f.writes.length,0);});
test('unverified native acknowledgement is not marked applied',async()=>{const f=fixture();f.ctx.chrome.bookmarks.move=async()=>({id:'wrong',url:f.node.url,parentId:'to'});await assert.rejects(f.move(),/acknowledgement/);assert.equal(f.data.hq_bookmark_pending_v1.moves[0].phase,'prepared');});
test('automatic moves require the immutable classified resource before their first fresh read',async()=>{
 for(const edit of [{title:'INBOX'},{title:'Piano chords'},{url:'https://example.org/music'},{parentId:'manual'}]){const f=fixture();Object.assign(f.node,edit);await assert.rejects(f.move(),/changed before automatic sort/);assert.equal(f.moves.length,0);assert.equal(f.writes.length,0);assert.equal(f.data.hq_bookmark_pending_v1,undefined);for(const [key,value]of Object.entries(edit))assert.equal(f.node[key],value);}
 const f=fixture();await assert.rejects(f.ctx.move('a','to'),/classified bookmark snapshot/);assert.equal(f.moves.length,0);
});

test('actual automatic queue preserves changed-title/URL/parent work at the classification-to-move handoff',async()=>{
 for(const edit of [{title:'INBOX'},{title:'Piano chords'},{url:'https://example.org/music'},{parentId:'manual'}]){
  const f=fixture(),alarms=new Map();let reads=0,now=1000;
  const originalGet=f.ctx.chrome.bookmarks.get;
  f.ctx.chrome.bookmarks.get=async(...args)=>{const result=await originalGet(...args);if(++reads===2)Object.assign(f.node,edit);return result;};
  f.data.hq_learned_domains={sentinel:['School & Academics','Mathematics']};
  Object.assign(f.ctx,{getBarId:async()=>'from',scanLegitFolders:async()=>[],getOrCreateFolderPath:async()=>'to',clearBookmarkDecision:async()=>{},markBookmarkDecision:async()=>assert.fail('Strong initial classification should enter the guarded move'),Classifier:{shouldNeverSort:title=>title==='INBOX',classify:()=>({path:['School & Academics','Mathematics'],confidence:'high'}),normalizePath:path=>path}});
  vm.runInContext(source.slice(source.indexOf('async function sortAutomaticBookmark('),source.indexOf('const BookmarkAutomation='))+'\nthis.sort=sortAutomaticBookmark;',f.ctx);
  vm.runInContext(fs.readFileSync(new URL('../js/bookmark-automation.js',import.meta.url),'utf8')+'\nthis.Queue=BookmarkAutoQueue;',f.ctx);
  const options={storage:f.ctx.chrome.storage.local,locks:navigator.locks,alarms:{async create(name,value){alarms.set(name,value);},async clear(name){alarms.delete(name);}},sort:entry=>f.ctx.sort(entry),now:()=>now};
  const queue=new f.ctx.Queue(options);await queue.enqueue('a',f.classified);
  assert.equal(f.moves.length,0);assert.equal(f.data.hq_bookmark_pending_v1,undefined);assert.equal(f.data[queue.key].length,1);assert.match(f.data[queue.statusKey].lastError,/changed before automatic sort/);assert(alarms.has(queue.alarm));assert.deepEqual(f.data.hq_learned_domains,{sentinel:['School & Academics','Mathematics']});for(const [key,value]of Object.entries(edit))assert.equal(f.node[key],value);
  // A restarted worker reads the same durable failed entry rather than having
  // falsely acknowledged it as sorted. Do not re-run before its retry time.
  const restarted=new f.ctx.Queue(options);await restarted.wake();assert.equal(f.data[queue.key].length,1);assert.equal(f.moves.length,0);
 }
});
