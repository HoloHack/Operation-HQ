import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({ console, Date, Map, Promise, URL, URLSearchParams, setTimeout, clearTimeout });
vm.runInContext(fs.readFileSync(new URL('../js/bookmarks.js', import.meta.url), 'utf8'), context);
const Bookmarks = vm.runInContext('Bookmarks', context);

test('metadata enrichment rejects action and credential-bearing bookmark URLs', () => {
  const blocked = [
    'https://accounts.example.org/reset-password?token=private',
    'https://news.example.org/unsubscribe?id=42',
    'https://example.org/article?access_token=private',
    'https://example.org/preferences?action=unsubscribe',
    'https://example.org/%72eset/finish?id=42',
    'https://user:password@example.org/article',
    'http://localhost/article',
    'http://127.0.0.1/article',
    'https://127.0.0.1.nip.io/article',
    'https://service.internal/article',
  ];
  for (const url of blocked) assert.deepEqual(Array.from(Bookmarks.evidenceEndpoints(url)), [], url);
});

test('generic pages stay local while known public oEmbed endpoints remain available', () => {
  assert.deepEqual(Array.from(Bookmarks.evidenceEndpoints('https://example.org/research/maths?chapter=7')), []);
  const youtube = Array.from(Bookmarks.evidenceEndpoints('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42'));
  assert.equal(youtube.length, 1);
  assert.match(youtube[0], /^https:\/\/www\.youtube\.com\/oembed\?/);
});

test('legacy generic or sensitive cache entries cannot bypass the endpoint policy', async () => {
  const originalChrome = context.chrome;
  let reads = 0;
  context.chrome = { storage:{ local:{ get:async()=>({ hq_bookmark_evidence_v1:{
    'url:https://example.org/article':{schema:2,resourceKey:'url:https://example.org/article',text:'legacy generic',at:Date.now()},
    'url:https://www.youtube.com/watch?v=safe':{schema:2,resourceKey:'url:https://www.youtube.com/watch?v=safe',text:'legacy unscoped',at:Date.now()},
  }}), set:async()=>{} } } };
  const originalRead = Bookmarks.readPageContext;
  Bookmarks.readPageContext = async () => { reads += 1; return ''; };
  try {
    assert.equal(await Bookmarks.fetchPageContext('https://example.org/article'), '');
    assert.equal(reads, 0, 'generic URLs must be rejected before cache or network');
    assert.equal(await Bookmarks.fetchPageContext('https://www.youtube.com/watch?v=safe'), '');
    assert.equal(reads, 1, 'eligible provider URL ignores an unscoped legacy cache record');
  } finally { Bookmarks.readPageContext = originalRead; context.chrome = originalChrome; }
});

test('Inbox sorting forwards click-time permission and runs the evidence pass', async () => {
  const permission = Promise.resolve({ granted: true });
  const original = {
    getAllBookmarks: Bookmarks.getAllBookmarks,
    findInboxFolder: Bookmarks.findInboxFolder,
    sortAll: Bookmarks.sortAll,
    runExclusive: Bookmarks.runExclusive,
    applySort: Bookmarks.applySort,
    permissionResult: Bookmarks.permissionResult,
    runEvidencePass: Bookmarks.runEvidencePass,
  };
  try {
    Bookmarks.getAllBookmarks = async () => ({ barId: 'bar' });
    Bookmarks.findInboxFolder = async () => ({ id: 'inbox' });
    let forwarded;
    Bookmarks.sortAll = async (...args) => { forwarded = args; };
    await Bookmarks.sortInboxOnly(permission);
    assert.equal(forwarded[0], 'inbox');
    assert.equal(forwarded[1], permission);

    Bookmarks.sortAll = original.sortAll;
    Bookmarks.runExclusive = async (_label, run) => run();
    Bookmarks.applySort = async () => ({ uncertain: 1, failed: 0, transactionId:'baseline' });
    Bookmarks.permissionResult = value => value;
    let evidenceOptions;
    Bookmarks.runEvidencePass = async options => { evidenceOptions = options; return { resolved: 1 }; };
    assert.deepEqual(await Bookmarks.sortAll('inbox', permission), { resolved: 1 });
    assert.equal(evidenceOptions?.pendingOnly, true);
    assert.equal(evidenceOptions?.mergeTransactionId, 'baseline');
    assert.equal(evidenceOptions?.transactionKind, 'inbox-sort');
  } finally {
    Object.assign(Bookmarks, original);
  }
});

test('evidence moves merge into the initiating sort transaction for one-step Undo', async () => {
  let saved={ hq_bookmark_undo_v2:[{id:'baseline',kind:'inbox-sort',createdAt:1,moves:[{id:'a',phase:'applied'}]}], hq_bookmark_pending_v1:{id:'evidence',moves:[{id:'b',phase:'applied'}]} };
  const originalChrome=context.chrome;
  context.chrome={storage:{local:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(key=>[key,saved[key]])),set:async value=>{saved={...saved,...value};}}}};
  Bookmarks.pendingTransaction={id:'evidence',moves:[{id:'b',phase:'applied'}]};
  try {
    const merged=await Bookmarks.commitTransaction('inbox-sort',[{id:'b',phase:'applied'}],{mergeWithId:'baseline'});
    assert.equal(merged.id,'baseline');
    assert.equal(Array.from(merged.moves,move=>move.id).join(','),'a,b');
    assert.equal(saved.hq_bookmark_undo_v2.length,1);
    assert.equal(saved.hq_bookmark_pending_v1,null);
  } finally { Bookmarks.pendingTransaction=null; context.chrome=originalChrome; }
});
