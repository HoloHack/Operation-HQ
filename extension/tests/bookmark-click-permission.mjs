import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../js/newtab.js', import.meta.url), 'utf8');
const start = source.indexOf('function wireBookmarkSorter()');
const end = source.indexOf('\nfunction wireDataBackup()', start);
assert.ok(start >= 0 && end > start, 'bookmark sorter wiring must be extractable');
const wiring = source.slice(start, end);

async function exercise({ permission = 'grant' } = {}) {
  const events = [];
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, checked: false, disabled: false, dataset: {} });
    return elements.get(id);
  };
  const calls = [];
  let resolvePermission;
  const permissionPromise = new Promise((resolve, reject) => {
    resolvePermission = () => permission === 'grant' ? resolve(true) : reject(new Error('owner declined'));
  });
  const context = {
    console,
    document: { getElementById: element },
    chrome: {
      permissions: {
        request(details) {
          events.push(['permission', details]);
          return permissionPromise;
        },
      },
      storage: {
        local: {
          get: async () => ({ hq_realtime_sort_enabled: true }),
          set: async () => {},
        },
      },
    },
    LazyFeatures: {
      async ensure(name) {
        events.push(['ensure', name]);
        return true;
      },
    },
    Bookmarks: {
      async sortAll(scope, result) { calls.push(['sortAll', scope, await result]); },
      async sortInboxOnly(result) { calls.push(['sortInboxOnly', await result]); },
      async refineUncategorized(options, result) { calls.push(['refineUncategorized', options, await result]); },
      async preview() { calls.push(['preview']); },
      async undo() { calls.push(['undo']); },
      async auditSavedDecisions() { calls.push(['auditSavedDecisions']); },
    },
  };
  vm.createContext(context);
  vm.runInContext(`${wiring}\nwireBookmarkSorter();`, context);
  await Promise.resolve();
  return { elements, events, calls, resolvePermission };
}

for (const [buttonId, method] of [
  ['sort-bookmarks-btn', 'sortAll'],
  ['sort-inbox-btn', 'sortInboxOnly'],
  ['refine-uncategorized-btn', 'refineUncategorized'],
]) {
  const run = await exercise();
  const pending = run.elements.get(buttonId).onclick();
  assert.deepEqual(run.events.map(event => event[0]), ['permission', 'ensure'], `${method} must request permission before the first await`);
  assert.deepEqual(Array.from(run.events[0][1].origins), ['https://www.youtube.com/*', 'https://www.tiktok.com/*'], `${method} must request only bounded metadata providers`);
  run.resolvePermission();
  await pending;
  assert.equal(run.events.filter(event => event[0] === 'permission').length, 1, `${method} must request once`);
  assert.equal(run.calls[0][0], method, `${method} receives the click-time result`);
  assert.equal(run.calls[0].at(-1).granted, true);
}

for (const [buttonId, method] of [
  ['preview-bookmarks-btn', 'preview'],
  ['undo-bookmarks-btn', 'undo'],
]) {
  const run = await exercise();
  await run.elements.get(buttonId).onclick();
  assert.equal(run.events.some(event => event[0] === 'permission'), false, `${method} must not request page access`);
  assert.equal(run.calls[0][0], method);
}

{
  const run = await exercise({ permission: 'deny' });
  const pending = run.elements.get('sort-inbox-btn').onclick();
  run.resolvePermission();
  await pending;
  assert.equal(run.calls[0][0], 'sortInboxOnly');
  assert.equal(run.calls[0][1].granted, false, 'denial must reach the inbox sorter');
  assert.equal(run.calls[0][1].error, 'owner declined', 'denial reason must remain visible');
}

console.log('Bookmark click permission regression passed.');
