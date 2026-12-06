import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

function fixture() {
  const data = {};
  const nodes = new Map();
  const add = node => { nodes.set(node.id, {...node}); return node; };
  add({id:'1',title:'Bookmarks Bar'});
  const tree = id => { const n = {...nodes.get(id)}; if(!n.url)n.children=[...nodes.values()].filter(c=>c.parentId===id).map(c=>tree(c.id)); return n; };
  let reads = 0;
  const chrome = {
    storage:{local:{get:async key=>({[key]:structuredClone(data[key])}),set:async value=>Object.assign(data,structuredClone(value))}},
    bookmarks:{getSubTree:async id=>[tree(id)],get:async id=>{if(!nodes.has(id))throw Error('Missing bookmark');return [{...nodes.get(id)}];}},
  };
  const ctx=vm.createContext({URL,console,chrome,navigator,crypto:webcrypto,TextEncoder,AbortController,setTimeout,clearTimeout,fetch:async()=>{reads++;throw Error('Unexpected fetch');}});
  for(const name of ['classifier','bookmarks'])vm.runInContext(fs.readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8'),ctx);
  return {book:vm.runInContext('Bookmarks',ctx),data,add,ctx,reads:()=>reads};
}

test('hash-router resources never share page evidence or reuse old shell evidence',async()=>{
  const {book,data}=fixture();
  data[book.EVIDENCE_KEY]={'url:https://example.org/':{text:'Old shared shell',at:Date.now()}};
  const seen=[];
  book.readPageContext=async url=>{seen.push(url);return url.endsWith('/math')?'Calculus lesson':'Guitar music';};
  assert.equal(await book.fetchPageContext('https://example.org/#/math'),'Calculus lesson');
  assert.equal(await book.fetchPageContext('https://example.org/#/music'),'Guitar music');
  assert.equal(await book.fetchPageContext('https://example.org/#/math'),'Calculus lesson');
  assert.equal(seen.length,2);
});

test('ordinary document anchors reuse evidence for the same page',async()=>{
  const {book}=fixture();let reads=0;
  book.readPageContext=async()=>{reads++;return 'Chemistry chapter';};
  assert.equal(await book.fetchPageContext('https://example.org/lesson#one'),'Chemistry chapter');
  assert.equal(await book.fetchPageContext('https://example.org/lesson#two'),'Chemistry chapter');
  assert.equal(reads,1);
});

test('static fetch cannot claim evidence for hash-router content',async()=>{
  const f=fixture();
  for(const url of ['https://example.org/#/math','https://example.org/#!/music'])assert.equal(await f.book.fetchPageContext(url),'');
  assert.equal(f.reads(),0);
});

test('Deep Review preserves protected titles in pending, legacy and variable-platform scopes',async()=>{
  const f=fixture();f.add({id:'legacy',parentId:'1',title:'Uncategorized'});
  const protectedLink=f.add({id:'keep',parentId:'legacy',title:' INBOX ',url:'https://youtube.com/watch?v=keep'});
  const regular=f.add({id:'sort',parentId:'legacy',title:'Calculus',url:'https://youtube.com/watch?v=sort'});
  f.book.decisionItems=[{bm:protectedLink},{bm:regular}];
  for(const pendingOnly of [true,false]){
    const candidates=await f.book.collectEvidenceCandidates('1',[protectedLink,regular],{pendingOnly});
    assert.deepEqual(Array.from(candidates,item=>item.id),['sort']);
  }
  assert.equal(protectedLink.parentId,'legacy');
});

test('restored decisions cannot rebind old evidence to changed resources or placements',async()=>{
  const f=fixture();
  const old={id:'changed',parentId:'1',title:'Math resource',url:'https://example.org/math'};
  const stable={id:'stable',parentId:'1',title:'Stable resource',url:'https://example.org/stable'};
  f.book.renderAccuracyGate=()=>{};
  for(const edit of [{url:'https://example.org/music'},{title:'Music resource'},{parentId:'manual-folder'},null]){
    if(edit)f.add({...old,...edit});
    else f.add({...old,id:'different'});
    f.add(stable);
    // For the deletion case, request an ID absent from the mutable tree.
    const saved=edit?old:{...old,id:'deleted'};
    f.data[f.book.DECISIONS_KEY]=[{bm:saved,context:'Old mathematical evidence',suggestedPath:['School & Academics','Mathematics'],candidates:[],reasons:['Old evidence']},{bm:stable,context:'Still applicable',candidates:[],reasons:[]}];
    f.book.decisionSelections.set(saved.id,JSON.stringify(['School & Academics','Mathematics']));
    const restored=await f.book.restoreDecisions();
    assert.deepEqual(Array.from(restored,item=>item.bm.id),['stable']);
    assert.equal(f.book.decisionSelections.has(saved.id),false);
    assert.equal(f.data[f.book.DECISIONS_KEY].length,1);
  }
});

function renamedConfirmationFixture(title = 'INBOX') {
  const f=fixture();
  const reviewed={id:'renamed',parentId:'1',title:'Math page',url:'https://example.org/math'};
  f.add({...reviewed,title});
  f.book.decisionItems=[{bm:{...reviewed},suggestedPath:['School & Academics','Mathematics']}];
  // The real store predates the title edit. Without this seed the batch test
  // accidentally checks disappearance from an empty store, not safe rejection.
  f.data[f.book.DECISIONS_KEY]=structuredClone(f.book.decisionItems);
  f.book.decisionSelections.set(reviewed.id,JSON.stringify(['School & Academics','Mathematics']));
  f.ctx.document={querySelectorAll:()=>[]};
  const calls={destinations:0,moves:0};
  Object.assign(f.book,{
    runExclusive:async(_name,operation)=>operation(),
    getAllBookmarks:async()=>({barId:'1',nodes:[]}),
    getOrCreateFolderPath:async()=>{calls.destinations++;return 'destination';},
    moveAndRecord:async()=>{calls.moves++;return true;},
    getLearnedMap:async()=>({}),
    commitTransaction:async()=>{},
    renderAccuracyGate:()=>{},
    cleanupLegacyHoldingFolders:async()=>0,
    recordAudit:async()=>{},
    refreshInboxCount:async()=>{},
    log:()=>{},
  });
  return {...f,calls,reviewed};
}

test('single confirmation rejects protected and ordinary title-only changes while review stays open',async()=>{
  for(const title of ['INBOX','Music page']){
    const f=renamedConfirmationFixture(title);
    await assert.rejects(f.book.applyCorrection(f.reviewed.id,['School & Academics','Mathematics']),/changed after review/);
    assert.deepEqual(f.calls,{destinations:0,moves:0});
    assert.equal(f.data.hq_learned_domains,undefined);
  }
});

test('batch confirmation rejects protected and ordinary title-only changes before destination creation or learning',async()=>{
  for(const title of ['INBOX','Music page']){
    const f=renamedConfirmationFixture(title);
    await f.book.applySelectedDecisions();
    assert.deepEqual(f.calls,{destinations:0,moves:0});
    assert.deepEqual(f.data.hq_learned_domains,{});
    assert.equal(f.book.decisionItems.length,1);
    assert.equal(f.data[f.book.DECISIONS_KEY][0].bm.title,'Math page');
  }
});

test('persisted decisions require matching live Chrome records and retain unrelated decisions',async()=>{
  const f=fixture();
  const stable=f.add({id:'stable',parentId:'1',title:'Stable page',url:'https://example.org/stable'});
  const old={id:'changed',parentId:'1',title:'Old title',url:'https://example.org/changed'};
  f.add({...old,title:'New title'});
  const missing={id:'missing',parentId:'1',title:'Deleted page',url:'https://example.org/missing'};
  await f.book.persistDecisions([{bm:stable}]);
  await f.book.persistDecisions([{bm:old},{bm:missing}]);
  assert.deepEqual(f.data[f.book.DECISIONS_KEY].map(item=>item.bm.id),['stable']);
  assert.match(f.data[f.book.DECISIONS_KEY][0].resourceIdentity,/^sha256-v1:[a-f0-9]{64}$/);
});

function modelEvidenceFixture(count=13) {
  const f=fixture(),nodes=Array.from({length:count},(_,i)=>({id:String(i),title:'Opaque saved page',parentId:'1',url:`https://example.org/resource/${i}`}));
  const actualClassify=vm.runInContext('Classifier.classify',f.ctx);
  const path=['School & Academics','Mathematics'];
  const calls={inference:0,folders:[],moves:[],commits:[],pending:[],resolved:[]};
  const ai={_engine:{},MODEL_ID:'synthetic-engine',profileId:'fast',_cancelEpoch:0,_unloading:false,isLoadedThisSession:()=>true};
  ai.classifyBookmarks=async batch=>{calls.inference++;return batch.map(item=>({id:item.id,root:path[0],sub:path[1],confidence:'high',reason:'Synthetic test decision'}));};
  f.ctx.LocalAI=ai;
  // Artificially introduce strong deterministic evidence after inference so
  // lifecycle tests can reach the guarded move branch. This is not a model
  // accuracy claim; unchanged weak evidence must remain suggestion-only.
  vm.runInContext('Classifier',f.ctx).classify=()=>({path,confidence:calls.inference?'high':'low'});
  Object.assign(f.book,{
    getAllBookmarks:async()=>({barId:'1',nodes}),collectEvidenceCandidates:async()=>nodes,
    fetchPageContext:async()=>'',getLearnedMap:async()=>({}),scanLegitFolders:async()=>[],
    getOrCreateFolderPath:async()=>{calls.folders.push('destination');return 'destination';},
    moveAndRecord:async(bm,_target,_path,_bar,moves)=>{calls.moves.push(bm.id);moves.push({id:bm.id});},
    releaseLegacyHoldingBookmarks:async()=>0,commitTransaction:async(_type,moves)=>calls.commits.push(Array.from(moves,move=>move.id)),
    mergeDecisions:async(pending,resolved)=>{calls.pending=pending;calls.resolved=resolved;},
    cleanupManagedEmptyFolders:async()=>0,cleanupLegacyHoldingFolders:async()=>0,
    recordAudit:async()=>{},refreshInboxCount:async()=>{},clearLog:()=>{},log:()=>{},setProgress:()=>{},
  });
  return {...f,ai,calls,nodes,actualClassify};
}

test('unreadable pages retain exact and video-alias owner authority before a disagreeing model',async()=>{
  for(const mode of ['exact','alias','legacy-document','title']){
    const f=modelEvidenceFixture(1),classifier=vm.runInContext('Classifier',f.ctx);
    classifier.classify=f.actualClassify;
    const item=f.nodes[0];
    item.title=mode==='title'?'Calculus algebra mathematics homework':'Saved resource';
    item.url=mode==='legacy-document'?'https://docs.google.com/document/d/frozen-doc/edit':mode==='alias'?'https://youtube.com/shorts/frozenVideo':'https://youtube.com/watch?v=frozenVideo';
    const source=mode==='alias'?{url:'https://youtube.com/watch?v=frozenVideo'}:item;
    const key=mode==='legacy-document'?'docs.google.com/document/d/frozen-doc':classifier.fingerprint(source);
    f.book.getLearnedMap=async()=>mode==='title'?{}:{[key]:['School & Academics','Mathematics']};
    f.ai.classifyBookmarks=async()=>{f.calls.inference++;throw Error('Owner or existing strong evidence must resolve before model inference');};
    const result=await f.book.runEvidencePass();
    assert.equal(f.calls.inference,0,mode);assert.equal(result.moved,1,mode);
    assert.deepEqual(Array.from(f.calls.resolved),['0'],mode);assert.equal(f.calls.pending.length,0,mode);
    assert.deepEqual(f.calls.commits,[['0']],mode);
  }
});

test('high model confidence cannot promote matching low or medium deterministic evidence',async()=>{
  for(const confidence of ['low','medium']){
    const f=modelEvidenceFixture(1);
    vm.runInContext('Classifier',f.ctx).classify=()=>({path:['School & Academics','Mathematics'],confidence});
    const result=await f.book.runEvidencePass();
    assert.equal(f.calls.inference,1,confidence);
    assert.equal(f.calls.folders.length,0,confidence);assert.equal(f.calls.moves.length,0,confidence);
    assert.equal(result.uncertain,1,confidence);assert.deepEqual(Array.from(f.calls.resolved),[],confidence);
    assert.deepEqual(Array.from(f.calls.pending[0].suggestedPath),['School & Academics','Mathematics'],confidence);
    assert.equal(f.calls.pending[0].bm.id,'0',confidence);
    assert.equal(f.calls.pending[0].reasons.at(-1),'on-device suggestion needs confirmation',confidence);
  }
});

test('real unverified-placement evidence stays pending when a model repeats its destination',async()=>{
  const f=modelEvidenceFixture(1);
  // Restore the actual deterministic classifier rather than its lifecycle stub.
  vm.runInContext('Classifier',f.ctx).classify=f.actualClassify;
  Object.assign(f.nodes[0],{title:'Saved resource',url:'https://youtube.com/watch?v=opaque123',sourcePath:['School & Academics','Mathematics']});
  const deterministic=vm.runInContext('Classifier',f.ctx).classify(f.nodes[0],{},[]);
  assert.equal(deterministic.confidence,'medium');assert.equal(deterministic.source,'unverified-placement');
  const result=await f.book.runEvidencePass();
  assert.equal(f.calls.inference,1);assert.equal(f.calls.folders.length,0);assert.equal(f.calls.moves.length,0);
  assert.equal(result.uncertain,1);assert.deepEqual(Array.from(f.calls.pending[0].suggestedPath),['School & Academics','Mathematics']);
});

test('Deep Review model cancellation and lifecycle changes stop all later batches without dropping pending resources',async()=>{
  for(const mode of ['cancel-reject','cancel-return','engine','model','profile','unloading']){
    const f=modelEvidenceFixture();
    f.ai.classifyBookmarks=async batch=>{
      f.calls.inference++;
      if(mode.startsWith('cancel'))f.ai._cancelEpoch++;
      if(mode==='engine')f.ai._engine={};
      if(mode==='model')f.ai.MODEL_ID='replacement';
      if(mode==='profile')f.ai.profileId='replacement';
      if(mode==='unloading')f.ai._unloading=true;
      if(mode==='cancel-reject')throw Error('Generation cancelled.');
      return batch.map(item=>({id:item.id,root:'School & Academics',sub:'Mathematics',confidence:'high',reason:'Late synthetic decision'}));
    };
    const result=await f.book.runEvidencePass();
    assert.equal(f.calls.inference,1,mode);assert.equal(f.calls.folders.length,0,mode);assert.equal(f.calls.moves.length,0,mode);
    assert.deepEqual(Array.from(f.calls.pending,item=>item.bm.id),f.nodes.map(item=>item.id),mode);
    assert.equal(result.uncertain,13,mode);assert.deepEqual(f.calls.commits,[[]],mode);
  }
});

test('Deep Review checks cancellation after destination creation before moving a model-reviewed resource',async()=>{
  const f=modelEvidenceFixture();
  f.book.getOrCreateFolderPath=async()=>{f.calls.folders.push('destination');f.ai._cancelEpoch++;return 'destination';};
  await f.book.runEvidencePass();
  assert.equal(f.calls.inference,1);assert.equal(f.calls.folders.length,1);assert.equal(f.calls.moves.length,0);
  assert.deepEqual(Array.from(f.calls.pending,item=>item.bm.id),f.nodes.map(item=>item.id));
});

test('Deep Review cancellation preserves completed model moves in the transaction and queues each untouched resource once',async()=>{
  const f=modelEvidenceFixture();
  f.book.moveAndRecord=async(bm,_target,_path,_bar,moves)=>{f.calls.moves.push(bm.id);moves.push({id:bm.id});f.ai._cancelEpoch++;};
  const result=await f.book.runEvidencePass();
  assert.equal(f.calls.inference,1);assert.deepEqual(f.calls.moves,['0']);
  assert.deepEqual(Array.from(f.calls.resolved),['0']);assert.deepEqual(f.calls.commits,[['0']]);
  assert.deepEqual(Array.from(f.calls.pending,item=>item.bm.id),f.nodes.slice(1).map(item=>item.id));
  assert.equal(result.moved,1);assert.equal(result.uncertain,12);
});

test('Deep Review model cancellation retains earlier deterministic moves and their transaction',async()=>{
  const f=modelEvidenceFixture(14);
  f.book.fetchPageContext=async url=>url.endsWith('/0')?'Deterministic evidence':'';
  vm.runInContext('Classifier.classify=item=>({path:["School & Academics","Mathematics"],confidence:item.id==="0"?"high":"low"})',f.ctx);
  f.ai.classifyBookmarks=async()=>{f.calls.inference++;f.ai._cancelEpoch++;throw Error('Generation cancelled.');};
  const result=await f.book.runEvidencePass();
  assert.equal(f.calls.inference,1);assert.deepEqual(f.calls.moves,['0']);
  assert.deepEqual(f.calls.commits,[['0']]);assert.deepEqual(Array.from(f.calls.resolved),['0']);
  assert.deepEqual(Array.from(f.calls.pending,item=>item.bm.id),f.nodes.slice(1).map(item=>item.id));
  assert.equal(result.moved,1);assert.equal(result.uncertain,13);
});

test('Deep Review partial-batch failure does not requeue completed model moves and later batches still run',async()=>{
  const f=modelEvidenceFixture();
  f.book.getOrCreateFolderPath=async()=>{f.calls.folders.push('destination');if(f.calls.folders.length===2)throw Error('Destination unavailable');return 'destination';};
  const result=await f.book.runEvidencePass();
  assert.equal(f.calls.inference,3);
  assert.deepEqual(f.calls.moves,['0','6','7','8','9','10','11','12']);
  assert.deepEqual(Array.from(f.calls.pending,item=>item.bm.id),['1','2','3','4','5']);
  assert.deepEqual(f.calls.commits,[f.calls.moves]);assert.equal(result.moved,8);assert.equal(result.uncertain,5);
});
