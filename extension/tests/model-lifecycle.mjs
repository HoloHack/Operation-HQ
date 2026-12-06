import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../js/local-ai.js", import.meta.url), "utf8");
function instance(create, storage = { async set() {}, async get() { return {}; } }) {
  const context = vm.createContext({ navigator: { gpu: {}, locks: navigator.locks }, window: { WebLLM: { CreateMLCEngine: create } }, chrome: { storage: { local: storage } }, console });
  vm.runInContext(source, context);
  return vm.runInContext("LocalAI", context);
}
const engine = () => ({ unload: async () => {}, interruptGenerate() {}, chat: { completions: { async create() { return { choices: [{ message: { content: "Ready" } }] }; } } } });

test("rapid load calls allocate only one model", async () => {
  let finish, count = 0;
  const ready = new Promise(r => { finish = r; });
  const ai = instance(async () => { count++; await ready; return engine(); });
  const first = ai.downloadAndLoad();
  await assert.rejects(ai.downloadAndLoad(), /loading or unloading/);
  finish(); await first;
  assert.equal(count, 1);
  await ai.unload();
});

test("separate tabs share one model slot; unload allows the next tab", async () => {
  let count = 0;
  const create = async () => { count++; return engine(); };
  const first = instance(create), second = instance(create);
  await first.downloadAndLoad();
  await assert.rejects(second.downloadAndLoad(), /another HQ tab/);
  assert.equal(count, 1);
  await first.unload();
  await second.downloadAndLoad();
  assert.equal(count, 2);
  await second.unload();
});

test("failed loads release the slot and can be retried", async () => {
  let fail = true;
  const ai = instance(async () => { if (fail) throw new Error("network interrupted"); return engine(); });
  await assert.rejects(ai.downloadAndLoad(), /network interrupted/);
  assert.equal(ai._loading, false);
  fail = false;
  await ai.downloadAndLoad(); await ai.unload();
});

test("unloading waits for cancelled inference before releasing the engine", async () => {
  let finish, requested, unloaded = false;
  const started = new Promise(r => { requested = r; });
  const response = new Promise(r => { finish = r; });
  const model = engine();
  model.chat.completions.create = () => { requested(); return response; };
  model.unload = async () => { unloaded = true; };
  const ai = instance(async () => model);
  await ai.downloadAndLoad();
  const first = ai.run({ system: "help", input: "math" });
  const cancelled = assert.rejects(first, /cancelled/);
  await started;
  ai.cancelActive();
  await assert.rejects(ai.run({ system: "help", input: "more math" }), /another request/);
  const unload = ai.unload();
  assert.equal(unloaded, false);
  finish({ choices: [{ message: { content: "late response" } }] });
  await cancelled; await unload;
  assert.equal(unloaded, true);
  assert.equal(ai.isLoadedThisSession(), false);
});

test("a failed unload retains the engine and lock for a safe retry", async () => {
  const model = engine(); let fail = true;
  model.unload = async () => { if (fail) throw new Error("GPU busy"); };
  const ai = instance(async () => model), other = instance(async () => engine());
  await ai.downloadAndLoad();
  await assert.rejects(ai.unload(), /GPU busy/);
  assert.equal(ai.isLoadedThisSession(), true);
  await assert.rejects(other.downloadAndLoad(), /another HQ tab/);
  fail = false; await ai.unload();
  await other.downloadAndLoad(); await other.unload();
});

test("changing profile while loading is rejected", async () => {
  let release;
  const ready = new Promise(r => { release = r; });
  const ai = instance(async () => { await ready; return engine(); });
  const load = ai.downloadAndLoad();
  await assert.rejects(ai.selectProfile("math"), /Unload/);
  release(); await load; await ai.unload();
  await ai.selectProfile("math");
  assert.equal(ai.profileId, "math");
});

test("failed profile persistence preserves the selected model and next download target", async () => {
  const loaded = [];
  const ai = instance(async id => { loaded.push(id); return engine(); }, { async set() { throw new Error("storage full"); } });
  const initialModel = ai.MODEL_ID;
  await assert.rejects(ai.selectProfile("balanced"), /storage full/);
  assert.equal(ai.profileId, "fast");
  assert.equal(ai.MODEL_ID, initialModel);
  assert.equal(ai._selecting, false);
  await ai.downloadAndLoad();
  assert.deepEqual(loaded, [initialModel]);
  await ai.unload();
});

test("invalid saved profiles fall back to fast without writes or downloads", async () => {
  const invalid = ["constructor", "toString", "__proto__", "hasOwnProperty", "unknown", "", null, undefined, 0, true, [], ["math"], {}];
  for (const profileId of invalid) {
    let writes = 0, downloads = 0;
    const ai = instance(async () => { downloads++; return engine(); }, {
      async get() { return { hq_local_ai_profile_v1: profileId }; },
      async set() { writes++; },
    });
    const restored = await ai.loadPreference();
    assert.equal(ai.profileId, "fast");
    assert.equal(ai.MODEL_ID, ai.MODEL_PROFILES.fast.id);
    assert.equal(restored, ai.MODEL_PROFILES.fast);
    assert.equal(ai._selecting, false);
    assert.equal(writes, 0);
    assert.equal(downloads, 0);
  }
});

test("profile lookup rejects inherited and coerced keys", () => {
  const ai = instance(async () => engine());
  for (const profileId of ["constructor", "toString", "__proto__", ["math"], {}]) {
    ai.profileId = profileId;
    assert.equal(ai.profile(), ai.MODEL_PROFILES.fast);
  }
});

test("invalid profile selection rejects without writes, downloads or identity changes", async () => {
  let writes = 0, downloads = 0;
  const ai = instance(async () => { downloads++; return engine(); }, {
    async set() { writes++; },
  });
  await ai.selectProfile("math");
  writes = 0;
  const initialModel = ai.MODEL_ID;
  for (const profileId of ["constructor", "toString", "__proto__", "hasOwnProperty", "unknown", "", null, undefined, 0, true, [], ["fast"], {}]) {
    await assert.rejects(ai.selectProfile(profileId), /Unknown local model profile/);
    assert.equal(ai.profileId, "math");
    assert.equal(ai.MODEL_ID, initialModel);
    assert.equal(ai._selecting, false);
    assert.equal(writes, 0);
    assert.equal(downloads, 0);
  }
});

test("profile persistence blocks concurrent selection, preference restore, load and unload", async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const writes = [], loaded = [];
  const ai = instance(async id => { loaded.push(id); return engine(); }, { async set(value) { writes.push(value); await pending; } });
  const initialModel = ai.MODEL_ID;
  const selection = ai.selectProfile("balanced");
  assert.equal(ai.profileId, "fast");
  assert.equal(ai.MODEL_ID, initialModel);
  assert.equal(ai._selecting, true);
  await assert.rejects(ai.selectProfile("math"), /profile operation.*progress/);
  await assert.rejects(ai.loadPreference(), /profile operation.*progress/);
  await assert.rejects(ai.downloadAndLoad(), /profile operation.*progress/);
  await assert.rejects(ai.unload(), /profile operation.*progress/);
  assert.equal(writes.length, 1);
  assert.deepEqual(loaded, []);
  finish();
  const selected = await selection;
  assert.equal(ai._selecting, false);
  assert.equal(ai.profileId, "balanced");
  assert.equal(ai.MODEL_ID, ai.MODEL_PROFILES.balanced.id);
  assert.equal(selected.id, ai.MODEL_ID);
  assert.equal(writes[0][ai.PROFILE_KEY], "balanced");
  await ai.downloadAndLoad();
  assert.deepEqual(loaded, [ai.MODEL_PROFILES.balanced.id]);
  await ai.unload();
});

test("preference restoration holds the same lifecycle guard until its read completes", async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const ai = instance(async () => engine(), { async get() { return pending; } });
  const restore = ai.loadPreference();
  await assert.rejects(ai.selectProfile("balanced"), /profile operation.*progress/);
  await assert.rejects(ai.loadPreference(), /profile operation.*progress/);
  await assert.rejects(ai.downloadAndLoad(), /profile operation.*progress/);
  await assert.rejects(ai.unload(), /profile operation.*progress/);
  finish({ [ai.PROFILE_KEY]: "math" });
  await restore;
  assert.equal(ai._selecting, false);
  assert.equal(ai.profileId, "math");
  assert.equal(ai.MODEL_ID, ai.MODEL_PROFILES.math.id);
  await ai.downloadAndLoad();
  assert.equal((await ai.loadPreference()).id, ai.MODEL_PROFILES.math.id);
  await ai.unload();
});

test("preference reinitialization preserves active, loading and unloading model identity without storage reads", async () => {
  let finishLoad, finishUnload, reads = 0;
  const loadReady = new Promise(resolve => { finishLoad = resolve; });
  const unloadReady = new Promise(resolve => { finishUnload = resolve; });
  const model = engine();
  model.unload = async () => { await unloadReady; };
  const ai = instance(async () => { await loadReady; return model; }, {
    async set() {},
    async get() { reads++; return { hq_local_ai_profile_v1: "balanced" }; },
  });
  await ai.selectProfile("math");
  const expected = ai.MODEL_PROFILES.math.id;
  const unchanged = async () => {
    assert.equal((await ai.loadPreference()).id, expected);
    assert.equal(ai.profileId, "math");
    assert.equal(ai.MODEL_ID, expected);
    assert.equal(ai._selecting, false);
    assert.equal(reads, 0);
  };
  const loading = ai.downloadAndLoad();
  assert.equal(ai._loading, true);
  await unchanged();
  finishLoad(); await loading;
  assert.equal(ai._engine, model);
  await unchanged();
  const unloading = ai.unload();
  assert.equal(ai._unloading, true);
  await unchanged();
  assert.equal(ai._engine, model);
  finishUnload(); await unloading;
  assert.equal((await ai.loadPreference()).id, ai.MODEL_PROFILES.balanced.id);
  assert.equal(reads, 1);
});

test("failed preference restoration releases the guard without changing the model", async () => {
  const ai = instance(async () => engine(), { async get() { throw new Error("storage unavailable"); }, async set() {} });
  const initialModel = ai.MODEL_ID;
  await assert.rejects(ai.loadPreference(), /storage unavailable/);
  assert.equal(ai._selecting, false);
  assert.equal(ai.profileId, "fast");
  assert.equal(ai.MODEL_ID, initialModel);
  await ai.selectProfile("math");
  assert.equal(ai.profileId, "math");
});
