// bookmarks.js v7 — evidence-first topic sorting with a guarded mutation
// layer. Classification is automatic only where evidence is strong. An
// unresolved bookmark never gets moved to a fake catch-all folder: it stays
// in place until page evidence or the owner's explicit choice resolves it.
// Same-site clustering is intentionally retired: a platform is not a topic.

const INBOX_NAME = "Inbox";

const Bookmarks = {
  MANAGED_KEY: "hq_bookmark_managed_folders_v2",
  UNDO_KEY: "hq_bookmark_undo_v2",
  JOURNAL_KEY: "hq_bookmark_pending_v1",
  DECISIONS_KEY: "hq_bookmark_decisions_v1",
  EVIDENCE_KEY: "hq_bookmark_evidence_v1",
  decisionFilter: "",
  decisionSelections: new Map(),
  existingFolders: [],
  decisionItems: [],
  decisionPage: 0,
  DECISION_PAGE_SIZE: 20,
  busy: false,
  activeOperation: "",
  operationToken: "",

  el(id) { return typeof document === "undefined" ? null : document.getElementById(id); },

  async recordAudit(action, details) {
    const { hq_bookmark_audit_v1 } = await chrome.storage.local.get("hq_bookmark_audit_v1");
    const audit = Array.isArray(hq_bookmark_audit_v1) ? hq_bookmark_audit_v1 : [];
    audit.unshift({ at: Date.now(), action, ...details });
    await chrome.storage.local.set({ hq_bookmark_audit_v1: audit.slice(0, 40) });
  },

  log(msg, success = false) {
    const el = this.el("bookmark-log");
    if (!el) return;
    const row = document.createElement("div");
    row.textContent = String(msg);
    if (success) row.classList.add("bookmark-log-done");
    el.prepend(row);
  },

  clearLog() {
    const el = this.el("bookmark-log");
    if (el) el.replaceChildren();
  },

  setProgress(done, total, isDone = false) {
    const bar = this.el("bookmark-progress-fill");
    const label = this.el("bookmark-progress-label");
    if (!bar || !label) return;
    const pct = total ? Math.round((done / total) * 100) : 0;
    bar.style.width = `${pct}%`;
    bar.classList.toggle("done", isDone);
    label.textContent = isDone ? "Complete" : (total ? `${done} / ${total} (${pct}%)` : "");
  },

  setBusy(busy, label = "") {
    this.busy = busy;
    this.activeOperation = busy ? label : "";
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-bookmark-operation]").forEach(button => {
      button.disabled = busy || (button.id === "undo-bookmarks-btn" && button.dataset.hasUndo !== "true");
      button.setAttribute("aria-busy", busy ? "true" : "false");
    });
    document.querySelectorAll("[data-bookmark-review-action]").forEach(button => {
      if (button.id === "bookmark-complete-decisions") {
        button.disabled = busy || ![...document.querySelectorAll("#bookmark-review-list select")].some(select => select.value) && ![...this.decisionSelections.values()].some(Boolean);
      } else {
        button.disabled = busy || !button.closest(".bookmark-review-controls")?.querySelector("select")?.value;
      }
    });
    document.querySelectorAll("[data-bookmark-page]").forEach(button => {
      const last = Math.max(0, Math.ceil(this.decisionItems.length / this.DECISION_PAGE_SIZE) - 1);
      button.disabled = busy || (button.dataset.bookmarkPage === "previous" ? this.decisionPage === 0 : this.decisionPage === last);
    });
    const status = this.el("bookmark-operation-state");
    if (status) status.textContent = busy ? `${label} in progress…` : "Ready";
  },

  async runExclusive(label, operation) {
    if (this.busy) {
      this.log(`${this.activeOperation || "Another bookmark operation"} is already running. No second operation was started.`);
      return { blocked: true };
    }
    this.setBusy(true, label);
    this.operationToken = crypto.randomUUID();
    try {
      if (!globalThis.navigator?.locks?.request) throw new Error("Browser coordination is unavailable. No bookmarks were changed.");
      return await navigator.locks.request("hq-bookmark-foreground", { ifAvailable: true }, async foreground => {
        if (!foreground) { this.log("Another bookmark operation is running. Nothing was changed."); return { blocked: true }; }
        // Wait for a bounded background batch instead of dropping the owner's click.
        return navigator.locks.request("hq-bookmark-mutations", async () => {
        const saved = await chrome.storage.local.get(this.JOURNAL_KEY);
        if (saved[this.JOURNAL_KEY]?.moves?.length && !["Undo", "Keep current recovery"].includes(label)) {
          throw new Error("An interrupted sort has recovery steps. Review recovery/Undo before starting another sort.");
        }
        this.pendingTransaction = null;
        this.journalFailed = false;
        return await operation();
        });
      });
    } catch (error) {
      this.log(`${label} stopped safely: ${String(error?.message || error)}`);
      try { await this.recordAudit("operation-error", { label, message: String(error?.message || error).slice(0, 400) }); } catch { /* Storage failure must not trap the controls. */ }
      return { error: true };
    } finally {
      this.operationToken = "";
      this.setBusy(false);
      try { await this.updateUndoButton(); } catch { this.log("Recovery history could not be read. Try again when storage is available."); }
    }
  },

  async getLearnedMap() {
    const { hq_learned_domains } = await chrome.storage.local.get("hq_learned_domains");
    return hq_learned_domains && typeof hq_learned_domains === "object" ? hq_learned_domains : {};
  },

  async scanLegitFolders(barId) {
    const roots = (await chrome.bookmarks.getChildren(barId)).filter(node => !node.url && Classifier.isRoot(node.title));
    const legit = [];
    for (const root of roots) {
      const children = await chrome.bookmarks.getChildren(root.id);
      children.filter(node => !node.url && Classifier.isManagedPath([root.title, node.title], { allowOperational: false }))
        .forEach(node => legit.push({ title: node.title, parentTitle: root.title }));
    }
    this.existingFolders = legit;
    return legit;
  },

  async findInboxFolder(barId) {
    return (await chrome.bookmarks.getChildren(barId)).find(node => !node.url && node.title === INBOX_NAME) || null;
  },

  async folderPath(parentId, barId) {
    if (!parentId || parentId === barId) return [];
    const path = [];
    let currentId = parentId;
    for (let depth = 0; depth < 12 && currentId && currentId !== barId; depth += 1) {
      try {
        const [node] = await chrome.bookmarks.get(currentId);
        if (!node) break;
        path.unshift(node.title);
        currentId = node.parentId;
      } catch { break; }
    }
    return path;
  },

  async getAllBookmarks(scopeParentId) {
    const tree = await chrome.bookmarks.getTree();
    const barId = tree[0].children[0].id;
    // A full sort owns the Bookmark Bar only. Chrome's Other Bookmarks and
    // mobile roots remain exactly where the user placed them.
    const roots = scopeParentId ? await chrome.bookmarks.getSubTree(scopeParentId) : [tree[0].children[0]];
    const nodes = [];
    const walk = (items, path = []) => (items || []).forEach(node => {
      if (node.url) nodes.push({ ...node, sourcePath:[...path] });
      if (node.children) walk(node.children, [...path, node.title].filter(Boolean));
    });
    for (const root of roots) {
      if (root.url) {
        nodes.push({ ...root, sourcePath:await this.folderPath(root.parentId, barId) });
      } else {
        const rootPath = root.id === barId ? [] : await this.folderPath(root.id, barId);
        walk(root.children, rootPath);
      }
    }
    return { barId, nodes };
  },

  async computePlan(scopeParentId) {
    const { barId, nodes } = await this.getAllBookmarks(scopeParentId);
    const legitFolders = await this.scanLegitFolders(barId);
    const learnedMap = await this.getLearnedMap();
    const plan = nodes.map(bm => {
      if (Classifier.shouldNeverSort(bm.title)) return { bm, path: null, keep: true, needsDecision: false };
      const result = Classifier.classify(bm, learnedMap, legitFolders);
      const path = Classifier.normalizePath(result.path, { allowOperational:false });
      const needsDecision = !path || result.confidence !== "high";
      return {
        bm, path:needsDecision ? null : path, suggestedPath:path, keep:false, needsDecision,
        confidence: result.confidence, source: result.source,
        reasons: result.reasons || [],
        candidates:result.candidates || [],
      };
    });
    return { barId, plan };
  },

  destinationOptions(select) {
    for (const root of Classifier.ROOTS) {
      const group = document.createElement("optgroup");
      group.label = root;
      const rootOption = document.createElement("option");
      rootOption.value = JSON.stringify([root]);
      rootOption.textContent = `${root} · general`;
      group.append(rootOption);
      for (const sub of Classifier.MANAGED_SUBFOLDERS[root] || []) {
        const option = document.createElement("option");
        option.value = JSON.stringify([root, sub]);
        option.textContent = sub;
        group.append(option);
      }
      select.append(group);
    }
  },

  async serializeDecision(item) {
    const resourceIdentity = item.resourceIdentity ?? await Classifier.decisionIdentity(item.bm);
    if (!/^sha256-v1:[a-f0-9]{64}$/.test(resourceIdentity)) throw new Error("Invalid bookmark decision identity; refresh Preview.");
    return {
      resourceIdentity,
      bm:{ id:String(item.bm.id), title:String(item.bm.title || "").slice(0,500), url:String(item.bm.url || "").slice(0,3000), parentId:String(item.bm.parentId || ""), sourcePath:Array.isArray(item.bm.sourcePath) ? item.bm.sourcePath.slice(0,12) : [] },
      context:String(item.context || "").slice(0,3000),
      reasons:(item.reasons || []).map(String).slice(0,6),
      suggestedPath:Classifier.normalizePath(item.suggestedPath, { allowOperational:false }),
      candidates:(item.candidates || []).map(candidate => ({ path:Classifier.normalizePath(candidate.path, { allowOperational:false }), score:Number(candidate.score) || 0, reasons:(candidate.reasons || []).map(String).slice(0,3) })).filter(candidate => candidate.path).slice(0,3),
      createdAt:Number(item.createdAt) || Date.now(),
    };
  },

  adoptDecisions(items) {
    const previous = new Map(this.decisionItems.map(item => [String(item.bm.id), item]));
    const next = new Map(items.map(item => [String(item.bm.id), item]));
    for (const id of this.decisionSelections.keys()) if (!Classifier.sameDecisionRecord(previous.get(id), next.get(id))) this.decisionSelections.delete(id);
    this.decisionItems = items;
    return items;
  },

  async persistDecisions(items = [], removedIds = [], expectedItems = this.decisionItems) {
    const upserts = items.map(item => ({ ...item, bm:item?.bm && { ...item.bm } }));
    const removals = removedIds.map(String);
    const expected = new Map(expectedItems.map(item => [String(item.bm.id), { ...item, bm:{ ...item.bm } }]));
    const next = await Classifier.updateDecisionStore(async current => {
      const byId = new Map(current.map(item => [String(item.bm.id), item]));
      // Absence from this tab's snapshot is never a deletion intent.
      for (const id of removals) if (Classifier.sameDecisionRecord(expected.get(id), byId.get(id))) byId.delete(id);
      for (const item of upserts) {
        if (!item?.bm?.id || !item?.bm?.url) continue;
        let live;try{[live]=await chrome.bookmarks.get(String(item.bm.id));}catch{continue;}
        if (await this.decisionMatches(item, live)) byId.set(String(item.bm.id), await this.serializeDecision(item));
      }
      return [...byId.values()];
    });
    return this.adoptDecisions(next);
  },

  async decisionMatches(item, bookmark) {
    return Classifier.decisionRecordMatches(item, bookmark);
  },

  async inspectDecision(item) {
    try {
      const [bookmark] = await chrome.bookmarks.get(String(item?.bm?.id || ""));
      if (!await this.decisionMatches(item, bookmark)) throw new Error("Bookmark changed after review. Refresh Preview before inspecting it.");
      const url = new URL(bookmark.url);
      if (!["https:", "http:"].includes(url.protocol)) throw new Error("Inspect supports web links only.");
      await chrome.tabs.create({ url:bookmark.url });
      return true;
    } catch (error) {
      this.log(`Could not inspect bookmark: ${String(error?.message || error)}`);
      return false;
    }
  },

  async restoreDecisions() {
    const next = await Classifier.updateDecisionStore(async raw => {
      const current = [];
      for (const item of raw) {
        let bm;
        try { [bm] = await chrome.bookmarks.get(String(item?.bm?.id || "")); }
        catch { this.decisionSelections.delete(String(item?.bm?.id || "")); continue; }
        // Hash/serialization failure aborts, rather than erasing pending data.
        if (await this.decisionMatches(item, bm)) current.push(await this.serializeDecision({ ...item, bm:{ ...item.bm, ...bm } }));
        else this.decisionSelections.delete(String(item?.bm?.id || ""));
      }
      return current;
    });
    this.adoptDecisions(next);
    this.renderAccuracyGate(next);
    return next;
  },

  async mergeDecisions(items = [], resolvedIds = []) {
    await this.persistDecisions(items.map(item => ({ ...item, createdAt:item.createdAt || Date.now() })), resolvedIds);
    this.renderAccuracyGate();
  },

  renderAccuracyGate(items = this.decisionItems) {
    const board = this.el("bookmark-review-board");
    const list = this.el("bookmark-review-list");
    const count = this.el("bookmark-review-count");
    if (!board || !list || !count) return;
    this.adoptDecisions(items);
    const ids=new Set(items.map(item=>String(item.bm.id)));for(const id of this.decisionSelections.keys())if(!ids.has(id))this.decisionSelections.delete(id);
    const query=this.decisionFilter.toLowerCase().trim();
    const visible=query?items.filter(item=>[item.bm.title,item.bm.url,...(item.reasons||[])].join(" ").toLowerCase().includes(query)):items;
    const pages = Math.max(1, Math.ceil(visible.length / this.DECISION_PAGE_SIZE));
    this.decisionPage = Math.max(0, Math.min(this.decisionPage, pages - 1));
    count.textContent = query?`${visible.length} of ${items.length}`:String(items.length);
    board.classList.toggle("hidden", items.length === 0);
    list.replaceChildren();
    if (pages > 1) {
      const navigation = document.createElement("nav");
      navigation.className = "bookmark-pagination";
      navigation.setAttribute("aria-label", "Bookmark topic decisions");
      const label = document.createElement("span");
      label.textContent = `Page ${this.decisionPage + 1} of ${pages} · all ${items.length} decisions retained`;
      const previous = document.createElement("button"), next = document.createElement("button");
      previous.type = next.type = "button";
      previous.textContent = "Previous"; next.textContent = "Next";
      previous.disabled = this.busy || this.decisionPage === 0;
      next.disabled = this.busy || this.decisionPage === pages - 1;
      previous.dataset.bookmarkPage = "previous"; next.dataset.bookmarkPage = "next";
      previous.onclick = () => { if (!this.busy && this.decisionPage > 0) { this.decisionPage -= 1; this.renderAccuracyGate(); } };
      next.onclick = () => { if (!this.busy && this.decisionPage < pages - 1) { this.decisionPage += 1; this.renderAccuracyGate(); } };
      navigation.append(previous, label, next); list.append(navigation);
    }
    const start = this.decisionPage * this.DECISION_PAGE_SIZE;
    visible.slice(start, start + this.DECISION_PAGE_SIZE).forEach(item => {
      const row = document.createElement("article");
      row.className = "bookmark-review-row";
      row.dataset.bookmarkDecisionId = String(item.bm.id);
      const copy = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = item.bm.title || item.bm.url;
      const meta = document.createElement("span");
      const suggested = Classifier.normalizePath(item.suggestedPath, { allowOperational:false });
      const current = Array.isArray(item.bm.sourcePath) && item.bm.sourcePath.length ? item.bm.sourcePath.join(" › ") : "Bookmark Bar";
      meta.textContent = `${Classifier.domainOf(item.bm.url)} · currently: ${current} · ${item.reasons.join(" / ") || "more evidence needed"}`;
      const candidateCopy = document.createElement("small");
      const candidates = (item.candidates || []).map(candidate => Classifier.normalizePath(candidate.path, { allowOperational:false })).filter(Boolean);
      candidateCopy.textContent = candidates.length ? `Evidence suggests: ${candidates.map(path => path.join(" › ")).join(" · ")}` : "No safe automatic guess was made.";
      copy.append(title, meta, candidateCopy);
      const controls = document.createElement("div");
      controls.className = "bookmark-review-controls";
      const select = document.createElement("select");
      select.setAttribute("aria-label", `Category for ${title.textContent}`);
      select.dataset.bookmarkDecisionId = String(item.bm.id);
      const prompt = document.createElement("option");
      prompt.value = "";
      prompt.textContent = "Choose the verified topic…";
      select.append(prompt);
      this.destinationOptions(select);
      const move = document.createElement("button");
      move.type = "button";
      move.dataset.bookmarkReviewAction = "true";
      move.textContent = "Confirm + learn";
      if (this.decisionSelections.has(String(item.bm.id)))select.value=this.decisionSelections.get(String(item.bm.id));
      else if (suggested) select.value = JSON.stringify(suggested);
      move.disabled = this.busy || !select.value;
      select.onchange = () => {
        this.decisionSelections.set(String(item.bm.id),select.value);
        move.disabled = !select.value || this.busy;
        const complete = this.el("bookmark-complete-decisions");
        if (complete) complete.disabled = this.busy || ![...list.querySelectorAll("select")].some(candidate => candidate.value) && ![...this.decisionSelections.values()].some(Boolean);
      };
      move.onclick = () => {
        let path;
        try { path = JSON.parse(select.value); } catch { return; }
        this.applyCorrection(item.bm.id, path, item);
      };
      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary-btn";
      open.textContent = "Inspect";
      open.onclick = () => this.inspectDecision(item);
      controls.append(select, move, open);
      row.append(copy, controls);
      list.append(row);
    });
    const complete = this.el("bookmark-complete-decisions");
    if (complete) complete.disabled = this.busy || !this.decisionItems.length || ![...list.querySelectorAll("select")].some(select => select.value) && ![...this.decisionSelections.values()].some(Boolean);
  },

  async preview(scopeParentId) {
    return this.runExclusive("Preview", async () => {
      this.clearLog();
      this.setProgress(0, 0);
      this.log("Building a non-destructive preview…");
      const { plan } = await this.computePlan(scopeParentId);
      const grouped = {};
      plan.forEach(item => {
        if (!item.keep && item.path) grouped[item.path.join(" › ")] = (grouped[item.path.join(" › ")] || 0) + 1;
      });
      this.clearLog();
      Object.entries(grouped).sort((a, b) => b[1] - a[1]).forEach(([path, count]) => this.log(`${count} → ${path}`));
      const uncertain = plan.filter(item => item.needsDecision);
      await this.mergeDecisions(uncertain, plan.filter(item => !item.needsDecision).map(item => item.bm.id));
      this.log(`${plan.filter(item => item.keep).length} stay pinned at root.`);
      this.log(uncertain.length
        ? `${uncertain.length} item${uncertain.length === 1 ? " needs" : "s need"} a verified destination. Each remains exactly where it is.`
        : "All unpinned links in this preview have a strong classifier match. Review the suggested destinations before sorting.", !uncertain.length);
      this.log("Preview only. Nothing moved.");
      await this.recordAudit("preview", { reviewed: plan.length, uncertain: uncertain.length });
    });
  },

  async auditSavedDecisions() {
    return this.runExclusive("Saved decision review",async()=>{
      const {nodes}=await this.getAllBookmarks(),learned=await this.getLearnedMap(),conflicts=[];
      for(const bm of nodes){const remembered=Classifier.normalizePath(learned[Classifier.fingerprint(bm)]||learned[Classifier.legacyFingerprint(bm)]||learned[Classifier.domainOf(bm.url)],{allowOperational:false});if(!remembered)continue;
        const topic=Classifier.scoredKeywordMatch({title:bm.title,url:bm.url});const path=Classifier.normalizePath(topic?.path,{allowOperational:false});
        if(path&&topic.confidence==='high'&&path.join(' / ')!==remembered.join(' / '))conflicts.push({bm,suggestedPath:path,reasons:['Saved correction differs from the page topic; choose which to keep'],candidates:[{path,score:9,reasons:topic.reasons||[]},{path:remembered,score:8,reasons:['your saved decision']}]});
      }
      await this.mergeDecisions(conflicts);this.log(`${conflicts.length} saved decision${conflicts.length===1?'':'s'} need a second look. No bookmarks moved and no learning was erased. Confirm only the destinations you want.`,!conflicts.length);await this.refreshInboxCount();await this.recordAudit('saved-decision-review',{conflicts:conflicts.length});return {conflicts:conflicts.length};
    });
  },

  async ensureContentPermission() {
    const origins = ["https://www.youtube.com/*", "https://www.tiktok.com/*"];
    try{return await chrome.permissions.request({ origins });}catch(error){if(await chrome.permissions.contains({origins}))return true;throw error;}
  },

  permissionResult(permission) {
    let request;try{request=permission||this.ensureContentPermission();}catch(error){request=Promise.reject(error);}
    return Promise.resolve(request).then(value=>typeof value==='object'&&value?value:{granted:Boolean(value)},error=>({granted:false,error:String(error?.message||error)}));
  },

  isSensitiveMetadataUrl(rawUrl) {
    try {
      const url = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
      const sensitiveKey = /^(?:access_?token|auth(?:orization)?|code|confirm(?:ation)?(?:_?token)?|credential|jwt|key|magic(?:_?token)?|nonce|oauth(?:_?token)?|password|recover(?:y)?(?:_?token)?|reset(?:_?token)?|secret|session(?:id|_?token)?|sig(?:nature)?|state|ticket|token|unsubscribe(?:_?token)?|verify(?:_?token)?)$/i;
      const sensitiveAction = /^(?:activate|authorize|confirm|delete|disable|invite|magic[-_ ]?login|recover|remove|reset|revoke|sign[-_ ]?in|unsubscribe|verify)$/i;
      for (const [key, value] of url.searchParams) {
        if (sensitiveKey.test(key) || (/^(?:action|intent|mode|operation|task|type)$/i.test(key) && sensitiveAction.test(value))) return true;
      }
      let path = url.pathname;
      try { path = decodeURIComponent(path); } catch {}
      const segments = path.toLowerCase().split(/[/.;_-]+/).filter(Boolean);
      return segments.some(segment => /^(?:activate|auth|authorize|confirm|delete|disable|forgot|invite|magiclink|recover|recovery|remove|reset|revoke|signin|unsubscribe|verify)$/.test(segment));
    } catch { return true; }
  },

  evidenceEndpoints(rawUrl) {
    try {
      const url = new URL(rawUrl);
      if (!/^https?:$/.test(url.protocol)) return [];
      const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
      if(url.username||url.password)return [];
      const isPrivate = !host.includes(".") || /\.(internal|lan|home|corp|intranet|test|invalid)$/.test(host) || /\.\d+$/.test(host) || host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".localhost") || /(?:^|\.)(?:localtest\.me|lvh\.me|nip\.io|sslip\.io)$/.test(host) || host.includes(":")
        || /^169\.254\./.test(host) || /^0\./.test(host)
        || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)
        || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
      if (isPrivate) return [];
      const endpoints = [];
      // Even a credential-omitted GET can consume a reset/unsubscribe token or
      // trigger an action. Those URLs never leave the device for enrichment.
      if (this.isSensitiveMetadataUrl(url)) return endpoints;
      if (["youtube.com", "www.youtube.com", "youtu.be"].includes(host)) {
        endpoints.push(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`);
      }
      if (["tiktok.com", "www.tiktok.com"].includes(host)) {
        endpoints.push(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url.href)}`);
      }
      // Do not GET an arbitrary saved URL just because broad host permission
      // exists. Even credential-omitted reads can consume one-time actions,
      // hit DNS-rebound private services, or disclose a secret URL. Generic
      // pages remain on local title/URL evidence until a per-page capture path
      // can prove the exact document was explicitly authorized.
      return endpoints;
    } catch { return []; }
  },

  async fetchPageContext(url) {
    let key;try{const parsed=new URL(url);if(!/^#!?\//.test(parsed.hash))parsed.hash="";key="url:"+parsed.href;}catch{return "";}
    const endpoints=this.evidenceEndpoints(url);if(!endpoints.length)return "";
    try{const cache=(await chrome.storage.local.get(this.EVIDENCE_KEY))[this.EVIDENCE_KEY]||{},entry=cache[key],age=Date.now()-entry?.at;if(entry?.schema===2&&entry.source==='bounded-provider'&&entry.resourceKey===key&&typeof entry.text==='string'&&entry.text&&Number.isFinite(age)&&age>=0&&age<7*86400000)return entry.text.slice(0,3000);}catch{}
    const text=await this.readPageContext(url);
    if(text){try{await (this._evidenceWrite=(this._evidenceWrite||Promise.resolve()).catch(()=>{}).then(async()=>{const cache=(await chrome.storage.local.get(this.EVIDENCE_KEY))[this.EVIDENCE_KEY]||{};cache[key]={schema:2,source:'bounded-provider',resourceKey:key,text,at:Date.now()};const entries=Object.entries(cache).sort((a,b)=>b[1].at-a[1].at).slice(0,600);await chrome.storage.local.set({[this.EVIDENCE_KEY]:Object.fromEntries(entries)});}));}catch{}}
    return text;
  },

  async boundedPageText(response) {
    if(!response.body?.getReader)return ""; // No unbounded fallback in engines without streaming.
    const reader=response.body.getReader(),decoder=new TextDecoder();let text='',bytes=0;
    try{while(bytes<128000){const {value,done}=await reader.read();if(done)break;const part=value.subarray(0,128000-bytes);bytes+=part.byteLength;text+=decoder.decode(part,{stream:true});}return text+decoder.decode();}
    finally{await reader.cancel().catch(()=>{});}
  },

  async readPageContext(url) {
    // A fragment route identifies content rendered by the site's own app.
    // Fetching its HTML returns only the shared shell, not that route's page.
    // Do not turn generic shell metadata into evidence for every saved route.
    try { if (/^#!?\//.test(new URL(url).hash)) return ""; } catch { return ""; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      for (const endpoint of this.evidenceEndpoints(url)) {
        try {
          // A public redirect can still be an unrelated login/home/topic page.
          // Never fetch the redirect target or attribute its text to this link.
          const response = await fetch(endpoint, { signal: controller.signal, credentials: "omit", redirect:"error" });
          if (!response.ok || response.redirected || !response.url) continue;
          const expectedUrl=new URL(endpoint),actualUrl=new URL(response.url);
          expectedUrl.hash="";actualUrl.hash=""; // HTTP never sends ordinary anchors.
          if(actualUrl.href!==expectedUrl.href)continue;
          const type = (response.headers.get("content-type") || "").toLowerCase();
          if (type.includes("application/json")) {
            const data = JSON.parse(await this.boundedPageText(response));
            const context = [data?.title, data?.author_name, data?.provider_name, data?.description, data?.category].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
            if (context && !/^(sign in|log in|access denied|just a moment|before you continue)/i.test(context)) return context.slice(0, 3000);
            continue;
          }
          if (!type.includes("text/html")) continue;
          const html = await this.boundedPageText(response);
          const doc = new DOMParser().parseFromString(html.slice(0, 120000), "text/html");
          const context = [
            doc.querySelector('meta[property="og:title"]')?.getAttribute("content") || doc.querySelector('meta[name="twitter:title"]')?.getAttribute("content") || doc.querySelector("title")?.textContent || "",
            doc.querySelector('meta[name="description"]')?.getAttribute("content") || doc.querySelector('meta[property="og:description"]')?.getAttribute("content") || "",
            doc.querySelector('meta[name="keywords"]')?.getAttribute("content") || "",
            doc.querySelector("h1")?.textContent || "",
          ].join(" ").replace(/\s+/g, " ").trim();
          if (context && !/^(sign in|log in|access denied|just a moment|before you continue)/i.test(context)) return context.slice(0, 3000);
        } catch (error) {
          if (controller.signal.aborted) break;
        }
      }
      return "";
    } catch { return ""; }
    finally { clearTimeout(timer); }
  },

  async collectEvidenceCandidates(barId, allBookmarks, { pendingOnly = false } = {}) {
    const [root] = await chrome.bookmarks.getSubTree(barId);
    const legacyHoldingDescendants = new Set();
    const walk = (items, insideLegacyHolder = false) => (items || []).forEach(node => {
      const nextInside = insideLegacyHolder || (!node.url && ["Uncategorized", "Review Queue"].includes(node.title));
      if (nextInside && node.url) legacyHoldingDescendants.add(node.id);
      if (node.children) walk(node.children, nextInside);
    });
    walk(root?.children);
    const pendingIds = new Set(this.decisionItems.map(item => String(item.bm.id)));
    return allBookmarks.filter(bm => !Classifier.shouldNeverSort(bm.title) && (pendingIds.has(String(bm.id)) || legacyHoldingDescendants.has(bm.id) || (!pendingOnly && Classifier.isContentVariesDomain(Classifier.domainOf(bm.url)))));
  },

  async refineUncategorized({ pendingOnly = false } = {}, permission) {
    const access=this.permissionResult(permission);
    return this.runExclusive("Page evidence",async()=>{
      const outcome=await access;if(!outcome.granted){this.log(outcome.error?`Page-reading permission could not be requested: ${outcome.error}. Retry from the button.`:"Page-reading permission was declined. Remaining bookmarks were kept in place.");return {permissionDenied:!outcome.error,permissionError:outcome.error};}
      return this.runEvidencePass({pendingOnly});
    });
  },

  async runEvidencePass({pendingOnly=false,mergeTransactionId=null,transactionKind='deep-topic-review'}={}) {
      const { barId, nodes } = await this.getAllBookmarks();
      const bookmarks = await this.collectEvidenceCandidates(barId, nodes, { pendingOnly });
      if (!bookmarks.length) { this.log("No ambiguous bookmarks need a deep review.", true); return; }
      this.clearLog();
      this.log(`Reading real page titles and descriptions for ${bookmarks.length} bookmark(s)…`);
      this.setProgress(0, bookmarks.length);
      const learnedMap = await this.getLearnedMap();
      const legitFolders = await this.scanLegitFolders(barId);
      const moves = [];
      const resolvedIds = [];
      let stillUncertain = [];
      let reviewed = 0;
      for (let start = 0; start < bookmarks.length; start += 4) {
        const batch = bookmarks.slice(start, start + 4);
        const contexts = await Promise.all(batch.map(bm => this.fetchPageContext(bm.url)));
        for (let index = 0; index < batch.length; index += 1) {
          const bm = batch[index];
          const context = contexts[index];
          // Missing page metadata does not erase exact owner corrections or
          // evidence already present in the saved title/URL.
          const result = Classifier.classify(context ? { ...bm, title: `${bm.title} ${context}` } : bm, learnedMap, legitFolders);
          const path = Classifier.normalizePath(result.path, { allowOperational:false });
          if (path && result.confidence === "high") {
            const targetParent = await this.getOrCreateFolderPath(path, barId);
            await this.moveAndRecord(bm, targetParent, path, barId, moves);
            resolvedIds.push(bm.id);
          } else {
            stillUncertain.push({ bm, context, reasons: result.reasons || ["topic remains ambiguous"], suggestedPath:path, candidates:result.candidates || [] });
          }
          reviewed += 1;
          this.setProgress(reviewed, bookmarks.length);
        }
      }
      let locallyClassified = 0;
      if (stillUncertain.length && typeof LocalAI !== "undefined" && LocalAI.isLoadedThisSession()) {
        this.log(`Using the loaded on-device model on ${stillUncertain.length} still-ambiguous page${stillUncertain.length === 1 ? "" : "s"}…`);
        const taxonomy = Object.fromEntries(Classifier.ROOTS.map(root => [root, Classifier.MANAGED_SUBFOLDERS[root] || []]));
        const engine=LocalAI._engine,model=LocalAI.MODEL_ID,profile=LocalAI.profileId,epoch=LocalAI._cancelEpoch;
        const stopped=()=>LocalAI._unloading||LocalAI._engine!==engine||LocalAI.MODEL_ID!==model||LocalAI.profileId!==profile||LocalAI._cancelEpoch!==epoch;
        const check=()=>{if(stopped())throw new Error("Generation cancelled.");};
        const remaining = [];
        for (let start = 0; start < stillUncertain.length; start += 6) {
          const batch = stillUncertain.slice(start, start + 6);
          let index=0;
          try {
            check();
            const decisions = await LocalAI.classifyBookmarks(batch.map(item => ({ id:item.bm.id, title:item.bm.title, url:item.bm.url, pageContext:item.context })), taxonomy);
            check();
            const byId = new Map(decisions.map(decision => [String(decision.id), decision]));
            for (;index<batch.length;index++) {
              check();
              const item=batch[index];
              const decision = byId.get(String(item.bm.id));
              const path = Classifier.normalizePath([decision?.root, decision?.sub].filter(Boolean), { allowOperational:false });
              const confidence = String(decision?.confidence || "low").toLowerCase();
              // Model confidence is not independent evidence. A model-only
              // destination stays a suggestion until the user confirms it.
              const corroboration = Classifier.classify({ ...item.bm, title: `${item.bm.title} ${item.context || ""}` }, learnedMap, legitFolders);
              const corroboratedPath = Classifier.normalizePath(corroboration.path, { allowOperational:false });
              if (path && confidence === "high" && corroboration.confidence === "high" && corroboratedPath?.join("\n") === path.join("\n")) {
                const targetParent = await this.getOrCreateFolderPath(path, barId);
                check();
                await this.moveAndRecord(item.bm, targetParent, path, barId, moves);
                locallyClassified += 1;
                resolvedIds.push(item.bm.id);
              } else {
                remaining.push({ ...item, suggestedPath:path || item.suggestedPath, candidates:path ? [{ path, score:confidence === "medium" ? 5 : 2, reasons:[decision?.reason || "on-device suggestion"] }, ...(item.candidates || [])] : item.candidates, reasons:[decision?.reason || item.reasons?.[0] || "topic remains ambiguous", ["high", "medium"].includes(confidence) ? "on-device suggestion needs confirmation" : "low model confidence"] });
              }
            }
          } catch (error) {
            batch.slice(index).forEach(item => remaining.push({ ...item, reasons:[...(item.reasons || []), `local model stopped: ${String(error.message || error).slice(0,120)}`] }));
            if(stopped()){remaining.push(...stillUncertain.slice(start+batch.length));break;}
          }
        }
        stillUncertain = remaining;
      }
      const released = await this.releaseLegacyHoldingBookmarks(stillUncertain, barId, moves);
      await this.commitTransaction(transactionKind, moves, {mergeWithId:mergeTransactionId});
      const removed = await this.cleanupManagedEmptyFolders(barId);
      await this.mergeDecisions(stillUncertain, resolvedIds);
      const retired = await this.cleanupLegacyHoldingFolders(barId);
      await this.recordAudit("deep-topic-review", { reviewed, moved: moves.length, locallyClassified, released, uncertain: stillUncertain.length, removed });
      this.clearLog();
      this.log(stillUncertain.length
        ? `Evidence pass filed ${moves.length - released}${locallyClassified ? ` (${locallyClassified} by the loaded on-device model)` : ""}. ${stillUncertain.length} still need a verified destination and received no guessed category${released ? `; ${released} were released from an obsolete holding folder to the Bookmark Bar` : ""}. ${removed + retired} obsolete folder(s) removed.`
        : `Accuracy gate complete: ${moves.length} filed and ${removed + retired} obsolete folder(s) removed.`, !stillUncertain.length);
      this.setProgress(reviewed - stillUncertain.length, bookmarks.length, !stillUncertain.length);
      await this.refreshInboxCount();
      return { reviewed, moved:moves.length - released, released, uncertain:stillUncertain.length };
  },

  async readManagedRegistry() {
    const saved = await chrome.storage.local.get(this.MANAGED_KEY);
    return Array.isArray(saved[this.MANAGED_KEY]) ? saved[this.MANAGED_KEY] : [];
  },

  async registerManagedFolder(node, path) {
    const registry = await this.readManagedRegistry();
    const entry = { id: node.id, parentId: node.parentId, title: node.title, path: [...path], createdAt: Date.now() };
    const next = [...registry.filter(item => item.id !== node.id), entry].slice(-120);
    await chrome.storage.local.set({ [this.MANAGED_KEY]: next });
  },

  async getOrCreateFolderPath(pathArr, barId) {
    const path = Classifier.normalizePath(pathArr);
    if (!path) throw new Error("Blocked an invalid bookmark destination.");
    let parentId = barId;
    for (let index = 0; index < path.length; index += 1) {
      const name = path[index];
      const existing = (await chrome.bookmarks.getChildren(parentId)).find(node => !node.url && node.title.toLowerCase() === name.toLowerCase());
      if (existing) parentId = existing.id;
      else {
        const created = await chrome.bookmarks.create({ parentId, title: name });
        parentId = created.id;
        await this.registerManagedFolder(created, path.slice(0, index + 1));
      }
    }
    return parentId;
  },

  async getOrCreateInbox(barId) {
    const existing = await this.findInboxFolder(barId);
    if (existing) return existing.id;
    return (await chrome.bookmarks.create({ parentId: barId, title: INBOX_NAME })).id;
  },

  async cleanupManagedEmptyFolders(barId) {
    let registry = await this.readManagedRegistry();
    const protectedIds = new Set((await this.readUndoStack()).flatMap(transaction => transaction.moves || []).map(move => String(move.fromParentId)));
    let removed = 0;
    let changed = true;
    while (changed) {
      changed = false;
      const ordered = [...registry].sort((a, b) => (b.path?.length || 0) - (a.path?.length || 0));
      for (const entry of ordered) {
        if (protectedIds.has(String(entry.id))) continue;
        try {
          const [node] = await chrome.bookmarks.get(entry.id);
          if (!node || node.url) { registry = registry.filter(item => item.id !== entry.id); continue; }
          const actualPath = await this.folderPath(node.id, barId);
          const valid = Classifier.isManagedPath(actualPath) && JSON.stringify(actualPath) === JSON.stringify(entry.path);
          if (!valid) { registry = registry.filter(item => item.id !== entry.id); continue; }
          if ((await chrome.bookmarks.getChildren(node.id)).length === 0) {
            await chrome.bookmarks.remove(node.id);
            registry = registry.filter(item => item.id !== entry.id);
            removed += 1;
            changed = true;
          }
        } catch { registry = registry.filter(item => item.id !== entry.id); }
      }
    }
    await chrome.storage.local.set({ [this.MANAGED_KEY]: registry });
    return removed;
  },

  async cleanupLegacyHoldingFolders(barId) {
    // A matching name is not proof of ownership, including old catch-all names.
    return this.cleanupManagedEmptyFolders(barId);
  },

  isLegacyHoldingPath(path) {
    const clean = Array.isArray(path) ? path.map(String) : [];
    return (clean.length === 1 && ["Review Queue", "Uncategorized"].includes(clean[0]))
      || (clean.length === 2 && clean[0] === "Utilities & Misc" && clean[1] === "Review Queue");
  },

  async releaseLegacyHoldingBookmarks(items, barId, moves) {
    let released = 0;
    const managedIds = new Set((await this.readManagedRegistry()).map(entry => String(entry.id)));
    for (const item of items) {
      if (!this.isLegacyHoldingPath(item?.bm?.sourcePath) || !managedIds.has(String(item.bm.parentId))) continue;
      if (await this.moveAndRecord(item.bm, barId, [], barId, moves)) released += 1;
      item.bm = { ...item.bm, parentId:String(barId), sourcePath:[] };
    }
    return released;
  },

  async getOrCreateLegacyFolderPath(pathArr, barId) {
    if (!this.isLegacyHoldingPath(pathArr)) throw new Error("Blocked an invalid legacy bookmark destination.");
    let parentId = barId;
    for (const title of pathArr) {
      const children = await chrome.bookmarks.getChildren(parentId);
      const existing = children.find(node => !node.url && node.title === title);
      parentId = existing?.id || (await chrome.bookmarks.create({ parentId, title })).id;
    }
    return parentId;
  },

  async moveAndRecord(bm, targetParentId, targetPath, barId, moves) {
    if (this.journalFailed) throw new Error("Recovery storage failed; further moves are paused.");
    const expected = { id:String(bm.id), url:bm.url, title:bm.title, parentId:String(bm.parentId) };
    // Resolve asynchronous ancestry first. The inverse must come from a fresh
    // read AFTER that traversal, not a snapshot captured before owner edits.
    const fromPath = await this.folderPath(expected.parentId, barId);
    const [current] = await chrome.bookmarks.get(expected.id);
    const matches = node => node?.url && node.url === expected.url && node.title === expected.title && String(node.parentId) === expected.parentId;
    if (!matches(current)) throw new Error("Bookmark changed after preview. Refresh before sorting it.");
    if (String(current.parentId) === String(targetParentId)) return false;
    const inverse = { id: current.id, url: current.url, fromParentId: current.parentId, fromIndex: current.index, fromPath, toParentId: targetParentId, toPath: [...targetPath], phase:"prepared" };
    const transaction = this.pendingTransaction ||= { id: this.operationToken || crypto.randomUUID(), kind: "interrupted-sort", createdAt: Date.now(), moves: [] };
    transaction.moves.push(inverse);
    const discardIntent = () => { const index = transaction.moves.indexOf(inverse); if (index >= 0) transaction.moves.splice(index, 1); };
    // Persist the inverse BEFORE Chrome can change the tree. A tab closed at
    // any subsequent point leaves a recoverable transaction, not an orphan move.
    try { await chrome.storage.local.set({ [this.JOURNAL_KEY]: transaction }); }
    catch (error) { this.journalFailed = true; discardIntent(); throw error; }
    let moved;
    try {
      const [latest] = await chrome.bookmarks.get(expected.id);
      if (!matches(latest) || latest.index !== current.index) throw new Error("Bookmark changed while recording recovery. Refresh before sorting it.");
      // Chrome offers no compare-and-move API: an owner action after this last
      // verification can still race the move. Do not claim atomicity with UI.
      moved = await chrome.bookmarks.move(current.id, { parentId: targetParentId });
    }
    catch (error) {
      discardIntent();
      try { await chrome.storage.local.set({ [this.JOURNAL_KEY]: transaction }); }
      catch { this.journalFailed = true; }
      throw error;
    }
    if (!moved || String(moved.id)!==expected.id || moved.url!==expected.url || moved.title!==expected.title || String(moved.parentId)!==String(targetParentId)) {
      this.journalFailed = true;
      throw new Error("Chrome returned an unverified move acknowledgement. Recovery review is required; further moves are paused.");
    }
    const applied = { ...inverse, phase:"applied" };
    const intentIndex = transaction.moves.indexOf(inverse);
    transaction.moves[intentIndex] = applied;
    try { await chrome.storage.local.set({ [this.JOURNAL_KEY]:transaction }); }
    catch (error) {
      transaction.moves[intentIndex] = inverse;
      this.journalFailed = true;
      throw new Error(`Bookmark moved, but completion could not be recorded. Recovery review is required: ${String(error?.message || error)}`);
    }
    moves.push(applied);
    return true;
  },

  async readUndoStack() {
    const saved = await chrome.storage.local.get([this.UNDO_KEY, this.JOURNAL_KEY, "hq_bookmark_undo"]);
    const stack = Array.isArray(saved[this.UNDO_KEY]) ? saved[this.UNDO_KEY] :
      (Array.isArray(saved.hq_bookmark_undo) && saved.hq_bookmark_undo.length ? [{ id: "legacy-sort", kind: "legacy-sort", createdAt: Date.now(), moves: saved.hq_bookmark_undo }] : []);
    const pending = saved[this.JOURNAL_KEY];
    return pending?.moves?.length ? [...stack.filter(item => item.id !== pending.id), { ...pending, pendingRecovery:true }] : stack;
  },

  async commitTransaction(kind, moves, {mergeWithId=null}={}) {
    if (!moves.length) return null;
    if (this.journalFailed) throw new Error("Recovery storage failed. Review interrupted moves before committing another sort.");
    const stack = await this.readUndoStack();
    if (stack.some(transaction => transaction.pendingRecovery && transaction.moves.some(move => move.phase !== "applied"))) throw new Error("Unverified move intent remains. Review recovery before committing the sort.");
    const mergeTarget=mergeWithId&&stack.find(item=>item.id===mergeWithId&&!item.pendingRecovery);
    const transaction = mergeTarget
      ? { id:mergeTarget.id, kind, createdAt:mergeTarget.createdAt, moves:[...(mergeTarget.moves||[]),...moves] }
      : { id: this.pendingTransaction?.id || crypto.randomUUID(), kind, createdAt: Date.now(), moves };
    await chrome.storage.local.set({ [this.UNDO_KEY]: [...stack.filter(item => item.id !== transaction.id&&item.id !== this.pendingTransaction?.id), transaction].slice(-8), [this.JOURNAL_KEY]: null, hq_bookmark_undo: [] });
    this.pendingTransaction = null;
    return transaction;
  },

  async updateUndoButton() {
    const button = this.el("undo-bookmarks-btn");
    if (!button) return;
    const stack = await this.readUndoStack();
    const pending = stack.find(transaction => transaction.pendingRecovery);
    this.renderRecoveryReview(pending);
    button.dataset.hasUndo = stack.length ? "true" : "false";
    button.disabled = this.busy || !stack.length;
    const uncertain = pending?.moves?.filter(move => move.phase !== "applied").length || 0;
    button.textContent = uncertain ? `Review recovery (${uncertain} unverified)` : stack.length ? `Undo ${stack[stack.length - 1].kind.replace(/-/g, " ")}` : "Nothing to undo";
  },

  renderRecoveryReview(pending) {
    const anchor=this.el("bookmark-log");
    if (!anchor || typeof anchor.before !== "function") return;
    this.el("bookmark-recovery-review")?.remove();
    const uncertain=(pending?.moves || []).filter(move=>move.phase!=="applied");
    if (!uncertain.length) return;
    const section=document.createElement("section");section.id="bookmark-recovery-review";section.className="bookmark-review-row";section.setAttribute("aria-label","Unverified bookmark recovery");
    const copy=document.createElement("p");copy.textContent=`${uncertain.length} interrupted move${uncertain.length===1?"":"s"} cannot be verified as HQ changes. Undo will leave these bookmarks untouched. Review their current locations; keeping them releases only this uncertain recovery record, not any bookmark.`;
    const details=document.createElement("details"),summary=document.createElement("summary"),list=document.createElement("ul");summary.textContent="Review uncertain records";details.append(summary,list);
    for (const move of uncertain.slice(0,20)){const row=document.createElement("li");row.textContent=`${String(move.url || move.id).slice(0,260)} · recorded target ${String(move.toParentId || "unknown")}`;list.append(row);}
    if (uncertain.length>20){const row=document.createElement("li");row.textContent=`${uncertain.length-20} more records; the reviewed archive retains the complete set.`;list.append(row);}
    const button=document.createElement("button");button.type="button";button.dataset.bookmarkOperation="true";button.textContent=`Keep current locations for ${uncertain.length} unverified record${uncertain.length===1?"":"s"}`;button.disabled=this.busy;
    const {pendingRecovery,...expected}=pending;
    button.onclick=()=>{if(typeof window.confirm!=="function"||!window.confirm(`Keep current bookmark locations and archive these ${uncertain.length} unverified recovery records? No bookmarks will move or be deleted. Verified Undo records remain available.`))return;void this.keepCurrentRecovery(expected,true);};
    section.append(copy,details,button);anchor.before(section);
  },

  async keepCurrentRecovery(expected, confirmed=false) {
    if (!confirmed) return {needsConfirmation:true};
    const snapshot=JSON.stringify(expected);
    return this.runExclusive("Keep current recovery",async()=>{
      const archiveKey="hq_bookmark_recovery_reviews_v1";
      const saved=await chrome.storage.local.get([this.JOURNAL_KEY,archiveKey]);
      const pending=saved[this.JOURNAL_KEY];
      if (!pending || JSON.stringify(pending)!==snapshot) throw new Error("Recovery records changed. Review them again before confirming.");
      const uncertain=(pending.moves || []).filter(move=>move.phase!=="applied"),applied=(pending.moves || []).filter(move=>move.phase==="applied");
      if (!uncertain.length) return {kept:0};
      const archive=Array.isArray(saved[archiveKey])?saved[archiveKey]:[];
      await chrome.storage.local.set({[this.JOURNAL_KEY]:applied.length?{...pending,moves:applied}:null,[archiveKey]:[...archive,{id:pending.id,reviewedAt:Date.now(),decision:"keep-current-locations",moves:uncertain}].slice(-8)});
      this.log(`Kept current locations for ${uncertain.length} unverified records. No bookmarks moved or were deleted. The last eight recovery reviews are retained locally.`,true);
      return {kept:uncertain.length,verifiedUndoRemaining:applied.length};
    });
  },

  async migrateEmojiRootNames(barId) {
    const names = { "💻 Coding & Dev": "Coding & Dev", "🎨 Design & Inspiration": "Design & Inspiration", "🎓 School & Academics": "School & Academics", "💼 Business & Ventures": "Business & Ventures", "🎮 Gaming & Roblox Dev": "Gaming & Roblox Dev", "📚 Reading & Articles": "Reading & Articles", "🎵 Entertainment": "Entertainment", "💰 Finance & Shopping": "Finance & Shopping", "🌐 Social & Communication": "Social & Communication", "🧰 Utilities & Misc": "Utilities & Misc" };
    const children = await chrome.bookmarks.getChildren(barId);
    for (const node of children) {
      if (!node.url && names[node.title]) {
        const targetName = names[node.title];
        const target = children.find(candidate => !candidate.url && candidate.title === targetName);
        if (target) for (const child of await chrome.bookmarks.getChildren(node.id)) await chrome.bookmarks.move(child.id, { parentId: target.id });
        else await chrome.bookmarks.update(node.id, { title: targetName });
      }
    }
  },

  async sortAll(scopeParentId, permission) {
    // The click handler starts this promise synchronously while activation is live.
    const access = this.permissionResult(permission);
    return this.runExclusive(scopeParentId ? "Inbox sort" : "Full sort", async()=>{
      const result=await this.applySort(scopeParentId);
      if(result?.uncertain>0&&!result.failed){
        const outcome=await access;if(outcome.granted)return this.runEvidencePass({pendingOnly:true,mergeTransactionId:result.transactionId,transactionKind:scopeParentId?'inbox-sort':'full-sort'});
        if(outcome.error)this.log(`Page-reading permission could not be requested: ${outcome.error}. Retry from the Resolve button.`);
        this.log("Page evidence is unavailable without your permission. Title matches were sorted; the remaining links stay in place. Click Resolve with page evidence to grant access.");
      }
      return result;
    });
  },

  async applySort(scopeParentId) {
    this.clearLog();
    this.setProgress(0, 1);
    this.log("Analysing titles, URLs, known services and learned corrections…");
    const { barId } = await this.getAllBookmarks();
    // Never rename or merge user folders as a side effect of sorting.
    const { plan } = await this.computePlan(scopeParentId);
    const total = plan.length || 1;
    const moves = [];
    const uncertain = [];
    let kept = 0;
    let failed = 0;
    for (let index = 0; index < plan.length; index += 1) {
      const item = plan[index];
      try {
        if (item.keep) {
          await this.moveAndRecord(item.bm, barId, [], barId, moves);
          kept += 1;
        } else if (item.needsDecision) {
          uncertain.push(item);
        } else {
          const targetParent = await this.getOrCreateFolderPath(item.path, barId);
          await this.moveAndRecord(item.bm, targetParent, item.path, barId, moves);
        }
      } catch (error) {
        failed += 1;
        this.log(`Could not move “${item.bm.title || item.bm.url}”: ${String(error?.message || error)}`);
      }
      this.setProgress(index + 1, total);
    }
    const released = await this.releaseLegacyHoldingBookmarks(uncertain, barId, moves);
    const transaction=await this.commitTransaction(scopeParentId ? "inbox-sort" : "full-sort", moves);
    const removed = await this.cleanupManagedEmptyFolders(barId);
    await this.mergeDecisions(uncertain, plan.filter(item => !item.needsDecision).map(item => item.bm.id));
    const retired = await this.cleanupLegacyHoldingFolders(barId);
    await this.recordAudit("sort", { scope: scopeParentId ? "inbox" : "all", reviewed: plan.length, moved: moves.length, released, uncertain: uncertain.length, failed, removed });
    this.clearLog();
    this.log(uncertain.length
      ? `Accuracy gate paused: ${moves.length - released} confidently moved, ${kept} pinned, ${uncertain.length} still need a verified destination${released ? `, ${released} released from an obsolete holding folder` : ""}, ${failed} failed, ${removed + retired} obsolete folder(s) removed.`
      : `Complete: ${moves.length} moved, ${kept} pinned, zero unresolved, ${failed} failed, ${removed + retired} obsolete folder(s) removed.`, uncertain.length === 0 && failed === 0);
    if (uncertain.length) this.log(`No uncertain bookmark was assigned a guessed category${released ? "; legacy-held links now sit neutrally on the Bookmark Bar" : ""}. Confirm the remaining destinations below; each decision teaches only that exact saved page.`);
    this.setProgress(Math.max(0, total - uncertain.length - failed), total, uncertain.length === 0 && failed === 0);
    await this.refreshInboxCount();
    return { reviewed:plan.length, moved:moves.length - released, released, uncertain:uncertain.length, failed, transactionId:transaction?.id||null };
  },

  async sortInboxOnly(permission) {
    if (this.busy) return this.runExclusive("Inbox sort", async () => {});
    const { barId } = await this.getAllBookmarks();
    const inbox = await this.findInboxFolder(barId);
    if (!inbox) { this.log("No Inbox folder exists, so there is nothing to sort."); return; }
    return this.sortAll(inbox.id, permission);
  },

  async applyCorrection(bookmarkId, pathArr, rowDecision) {
    const original = rowDecision || this.decisionItems.find(item=>String(item.bm.id)===String(bookmarkId));
    const reviewed = original && { ...original, bm:{ ...original.bm } };
    const chosenPath = Array.isArray(pathArr) ? [...pathArr] : pathArr;
    return this.runExclusive("Verified destination", async () => {
      const path = Classifier.normalizePath(chosenPath, { allowOperational: false });
      if (!path) throw new Error("That destination is outside the managed taxonomy.");
      const { barId } = await this.getAllBookmarks();
      const [bm] = await chrome.bookmarks.get(bookmarkId);
      if (!bm?.url) throw new Error("That bookmark no longer exists.");
      if (Classifier.shouldNeverSort(bm.title) || !await this.decisionMatches(reviewed, bm)) throw Error("Bookmark changed after review. Refresh Preview before confirming it.");
      const targetParent = await this.getOrCreateFolderPath(path, barId);
      const moves = [];
      await this.moveAndRecord(bm, targetParent, path, barId, moves);
      const learned = await this.getLearnedMap();
      learned[Classifier.fingerprint(bm)] = path;
      await chrome.storage.local.set({ hq_learned_domains: learned });
      await this.commitTransaction("verified-destination", moves);
      await this.persistDecisions([], [bookmarkId], [reviewed]);
      this.renderAccuracyGate();
      const retired = await this.cleanupLegacyHoldingFolders(barId);
      await this.recordAudit("verified-destination", { bookmarkId, path, moved: moves.length, retired });
      this.log(`Verified and learned: ${bm.title || bm.url} → ${path.join(" › ")}`, true);
      if (!this.decisionItems.length) this.log("Saved destination decisions are complete. Preview again to check the current Bookmark Bar.", true);
      await this.refreshInboxCount();
    });
  },

  async applySelectedDecisions() {
    if (typeof document === "undefined") return;
    const choices=new Map(this.decisionSelections);
    document.querySelectorAll("#bookmark-review-list select[data-bookmark-decision-id]").forEach(select=>choices.set(select.dataset.bookmarkDecisionId,select.value));
    const selected=[...choices].map(([id,value])=>{const original=this.decisionItems.find(item=>String(item.bm.id)===id);if(!value||!original)return null;try{return {id,path:JSON.parse(value),reviewed:{...original,bm:{...original.bm}}};}catch{return null;}}).filter(Boolean);

    if (!selected.length) { this.log("Choose at least one verified destination first."); return; }
    return this.runExclusive("Finish selected decisions", async () => {
      const { barId } = await this.getAllBookmarks();
      const learned = await this.getLearnedMap();
      const moves = [];
      const completed = new Set();
      let failed = 0;
      for (const choice of selected) {
        const path = Classifier.normalizePath(choice.path, { allowOperational:false });
        if (!path) { failed += 1; continue; }
        try {
          const [bm] = await chrome.bookmarks.get(choice.id);
          const reviewed=choice.reviewed;
          if (!bm?.url || Classifier.shouldNeverSort(bm.title) || !await this.decisionMatches(reviewed, bm)) { failed += 1; continue; }
          const targetParent = await this.getOrCreateFolderPath(path, barId);
          await this.moveAndRecord(bm, targetParent, path, barId, moves);
          learned[Classifier.fingerprint(bm)] = path;
          completed.add(String(choice.id));
        } catch { failed += 1; }
      }
      await chrome.storage.local.set({ hq_learned_domains:learned });
      await this.commitTransaction("verified-destinations", moves);
      await this.persistDecisions([], [...completed], selected.map(choice=>choice.reviewed));
      this.renderAccuracyGate();
      const retired = await this.cleanupLegacyHoldingFolders(barId);
      await this.recordAudit("verified-destinations", { completed:completed.size, failed, moved:moves.length, retired });
      this.log(`${completed.size} verified destination${completed.size === 1 ? "" : "s"} filed${failed ? `; ${failed} stopped safely` : ""}.`, failed === 0);
      if (!this.decisionItems.length) this.log("Saved destination decisions are complete. Preview again to check the current Bookmark Bar.", true);
      await this.refreshInboxCount();
    });
  },

  async undo() {
    return this.runExclusive("Undo", async () => {
      const stack = await this.readUndoStack();
      const transaction = stack.pop();
      if (!transaction?.moves?.length) { this.log("There is no bookmark operation to undo."); return; }
      const { barId } = await this.getAllBookmarks();
      let restored = 0;
      let skipped = 0;
      const retry = [];
      const uncertain = [];
      for (const move of [...transaction.moves].reverse()) {
        if (transaction.pendingRecovery && move.phase !== "applied") { uncertain.unshift(move); continue; }
        try {
          const [bm] = await chrome.bookmarks.get(move.id);
          if (!bm || (move.url && bm.url !== move.url) || (move.toParentId && bm.parentId !== move.toParentId)) { skipped += 1; continue; }
          let targetId = move.fromParentId;
          try { await chrome.bookmarks.get(targetId); }
          catch {
            if (move.fromPath?.length === 1 && move.fromPath[0] === INBOX_NAME) targetId = await this.getOrCreateInbox(barId);
            else if (Classifier.isManagedPath(move.fromPath)) targetId = await this.getOrCreateFolderPath(move.fromPath, barId);
            else if (this.isLegacyHoldingPath(move.fromPath)) targetId = await this.getOrCreateLegacyFolderPath(move.fromPath, barId);
            else { retry.unshift(move); continue; }
          }
          await chrome.bookmarks.move(move.id, { parentId: targetId, ...(Number.isInteger(move.fromIndex) ? { index: move.fromIndex } : {}) });
          restored += 1;
        } catch { retry.unshift(move); }
      }
      let journal=null;
      if (transaction.pendingRecovery) {
        const {pendingRecovery,...pending}=transaction;
        if (retry.length || uncertain.length) journal={...pending,moves:[...retry,...uncertain]};
      } else if (retry.length) stack.push({ ...transaction, moves: retry });
      await chrome.storage.local.set({ [this.UNDO_KEY]: stack, [this.JOURNAL_KEY]: journal, hq_bookmark_undo: [] });
      const removed = await this.cleanupManagedEmptyFolders(barId);
      await this.recordAudit("undo", { transactionId: transaction.id, restored, skipped, removed });
      this.log(`Undo: ${restored} restored${skipped ? `, ${skipped} left untouched because they changed later` : ""}${retry.length ? `, ${retry.length} could not be restored—retry Undo` : ""}${uncertain.length ? `; ${uncertain.length} unverified move intents remain untouched. Review recovery and explicitly keep their current locations to release them` : ""}.`, !retry.length && !uncertain.length);
      await this.refreshInboxCount();
      return {restored,skipped,retry:retry.length,uncertain:uncertain.length};
    });
  },

  async refreshInboxCount() {
    const { barId } = await this.getAllBookmarks();
    const inbox = await this.findInboxFolder(barId);
    const el = this.el("inbox-count");
    if (!el) return;
    const decisions = this.decisionItems.length;
    if (!inbox) {
      el.textContent = decisions ? `${decisions} bookmark destination${decisions === 1 ? "" : "s"} must be verified to finish sorting` : "No saved decisions to review. Preview checks your current Bookmark Bar.";
      return;
    }
    const { nodes } = await this.getAllBookmarks(inbox.id);
    el.textContent = `${nodes.length} in your Inbox · ${decisions} unresolved destination${decisions === 1 ? "" : "s"}`;
  },

  async peekSummary() {
    const stack = await this.readUndoStack();
    if (this.decisionItems.length) return `${this.decisionItems.length} destination${this.decisionItems.length === 1 ? "" : "s"} need verification`;
    return stack.length ? `Undo available: ${stack[stack.length - 1].kind.replace(/-/g, " ")}` : "Preview to check current destinations";
  },

  async refreshAutomation() {
    const saved=await chrome.storage.local.get(['hq_realtime_sort_enabled','hq_bookmark_automation_status_v1']);
    const enabled=saved.hq_realtime_sort_enabled!==false,status=saved.hq_bookmark_automation_status_v1||{};
    for(const id of ['bookmark-auto-toggle','toggle-realtime-sort']){const toggle=this.el(id);if(toggle)toggle.checked=enabled;}
    const label=this.el('bookmark-auto-status');
    if(label)label.textContent=!enabled?'Automatic sorting is off. New bookmarks are kept where you save them.':status.lastError?`Automatic sorting needs attention: ${status.lastError}`:`Automatic sorting is on. ${status.pending||0} waiting to retry; ${status.needsEvidence||0} awaiting a clearer title or page evidence.${status.lastOutcome?.outcome==='sorted'?' Last sorted: '+status.lastOutcome.title+'.':''}`;
    const retry=this.el('bookmark-auto-retry');if(retry)retry.disabled=!enabled||!(status.pending||status.needsEvidence);
  },
  async init() {
    await this.refreshAutomation();
    const auto=this.el('bookmark-auto-toggle'),retry=this.el('bookmark-auto-retry');
    if(auto)auto.onchange=async()=>{auto.disabled=true;try{await chrome.storage.local.set({hq_realtime_sort_enabled:auto.checked});await this.refreshAutomation();}catch(e){this.log('Automatic sorting preference was not saved: '+e.message);await this.refreshAutomation().catch(()=>{});}finally{auto.disabled=false;}};
    if(retry)retry.onclick=async()=>{retry.disabled=true;try{const reply=await chrome.runtime.sendMessage({type:'hq:bookmarks:auto:retry'});if(!reply?.ok)throw Error(reply?.error||'The worker did not confirm a retry.');}catch(e){this.log('Automatic sorting retry: '+e.message);}finally{await this.refreshAutomation().catch(()=>{});}};
    if(!this._automationListener&&chrome.storage?.onChanged){this._automationListener=true;chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.hq_realtime_sort_enabled||changes.hq_bookmark_automation_status_v1))void this.refreshAutomation().catch(()=>{});});}
    await this.restoreDecisions();
    await this.updateUndoButton();
    await this.refreshInboxCount();
    const complete = this.el("bookmark-complete-decisions");
    if (complete) complete.onclick = () => this.applySelectedDecisions();
    if (!this._decisionListenerBound && chrome.storage?.onChanged) {
      this._decisionListenerBound = true;
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes[this.DECISIONS_KEY]) return;
        const next = Array.isArray(changes[this.DECISIONS_KEY].newValue) ? changes[this.DECISIONS_KEY].newValue : [];
        this.adoptDecisions(next);
        this.renderAccuracyGate();
        this.refreshInboxCount().catch(() => {});
      });
    }
    this.setBusy(false);
  },
};

