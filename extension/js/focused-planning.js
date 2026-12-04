// Loaded for plan generation or a saved focused preview; not empty boot.
const HQFocusedPlanning = {
  render(date = this._planDraft[0]?.dateKey ? new Date(`${this._planDraft[0].dateKey}T12:00:00`) : new Date()) {
    const panel = document.getElementById("schedule-smart-plan");
    const list = document.getElementById("schedule-smart-plan-preview");
    const summaryText=this.focusedPlanSummaryText();
    const remaining=this._planDraftSummary?.unscheduled||[];
    const warning=summaryText?`<li class="empty-state">${escapeHtml(summaryText)}</li>`:'';
    const unscheduled=remaining.map(item=>`<li><div><strong>Unscheduled: ${escapeHtml(item.label)}</strong><small>${escapeHtml(String(item.minutes))} minutes still required${this._planDraftSummary?.kind==='tasks'?'; partial work is not completion.':'; no complete session fits this preview.'}</small></div></li>`).join('');
    panel.classList.remove("hidden");
    if (!this._planDraft.length) {
      list.innerHTML = warning+unscheduled+`<li class="empty-state">${this._planDraftSummary?.kind==='tasks'?'No usable task block fits.':'No whole session fits.'} Free a timetable block or review your requested duration.</li>`;
      document.getElementById("schedule-apply-plan-btn").disabled = true;
      document.getElementById("schedule-plan-capacity").textContent = summaryText||"0 blocks proposed";
      return;
    }
    document.getElementById("schedule-apply-plan-btn").disabled = false;
    const total = this._planDraft.reduce((sum, item) => sum + this.toMinutes(item.e) - this.toMinutes(item.s), 0);
    const dates = [...new Set(this._planDraft.map(item => item.dateKey))];
    const span = dates.length === 1
      ? this.fromPlanDate(dates[0])
      : `${this.fromPlanDate(dates[0])} → ${this.fromPlanDate(dates.at(-1))}`;
    document.getElementById("schedule-plan-capacity").textContent = `${span} · ${total} min · ${this._planDraft.length} blocks${summaryText?' · '+summaryText:''}`;
    list.innerHTML = warning+this._planDraft.map(item => `<li><span><b>${escapeHtml(this.fromPlanDate(item.dateKey))}</b>${escapeHtml(item.s)}–${escapeHtml(item.e)}</span><div><strong>${escapeHtml(item.text)}</strong><small>${escapeHtml(item.slot)} · ${escapeHtml(item.reason)}</small></div></li>`).join("")+unscheduled;
  },
  previewWrite(run) { return navigator.locks.request('hq-schedule-preview',run); },
  async publish(draft,summary,date) {
    return HQFocusedPlanning.previewWrite(async()=>{
      await chrome.storage.local.set({hq_schedule_plan_draft_v1:draft,hq_schedule_plan_summary_v1:summary});
      this._planDraft=draft;this._planDraftSummary=summary;
      this.renderTaskPlan(date);
    });
  },
  async dismiss(draft,summary) {
    return HQFocusedPlanning.previewWrite(async()=>{
      if(draft){
        if(this._planDraft!==draft||this._planDraftSummary!==summary)return false;
        const saved=await chrome.storage.local.get(['hq_schedule_plan_draft_v1','hq_schedule_plan_summary_v1']);
        try{
          if(HQFocusedPlanning.profileBasis({draft:saved.hq_schedule_plan_draft_v1,summary:saved.hq_schedule_plan_summary_v1})!==HQFocusedPlanning.profileBasis({draft,summary}))return false;
        }catch{return false;}
      }
      await chrome.storage.local.remove(['hq_schedule_plan_draft_v1','hq_schedule_plan_summary_v1']);
      this._planDraft=[];this._planDraftSummary=null;
      document.getElementById('schedule-smart-plan').classList.add('hidden');
      return true;
    });
  },
  taskBasis(tasks,ids) {
    if(!Array.isArray(tasks)||!Array.isArray(ids)||new Set(ids).size!==ids.length)throw new Error('Tasks changed. Rebuild preview.');
    const basis=HQFocusedPlanning.profileBasis({tasks:ids.map(id=>{
      const matches=tasks.filter(task=>task?.id===id),task=matches[0];
      if(matches.length!==1||typeof id!=='string'||!id||typeof task.text!=='string'||!task.text.trim()||task.text.length>450||task.done)throw new Error('Tasks changed. Rebuild preview.');
      return {id,text:task.text,done:!!task.done,priority:task.priority??null,estMinutes:task.estMinutes??null,venture:task.venture??null,dueAt:task.dueAt??null,created:task.created??null};
    })});
    if(basis.length>10000)throw new Error('Selected task details exceed the planning limit. Nothing was changed.');
    return basis;
  },
  taskEstimate(task) {
    const value=Number(task.estMinutes)||25;
    if(!Number.isSafeInteger(value))throw new Error('Task estimate must use whole minutes. Rebuild preview.');
    return Math.max(10,value);
  },
  async buildLegacy() {
    if (!this.active) return;
    const profileId=this.activeId,profileBasis=HQFocusedPlanning.profileBasis(this.active);
    const calendar=await CalendarRepository.readState(),busy=HQFocusedPlanning.calendarBusy(calendar);
    if(this.activeId!==profileId||HQFocusedPlanning.profileBasis(this.active)!==profileBasis)throw new Error('Timetable changed. Rebuild preview.');
    const date = this.planningDate();
    const today = hqLocalDateKey(date) === hqLocalDateKey();
    const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
    const phase = this.activePhase(this.active, date);
    const slots = HQFocusedPlanning.slots.call(this,date,today,nowMinutes,busy[hqLocalDateKey(date)]||[]);
    const tasks = structuredClone(Tasks.data).filter(task => !task.done).sort((a, b) => this.priorityScore(b, phase) - this.priorityScore(a, phase));
    const estimate=HQFocusedPlanning.taskEstimate;
    const draft = [];
    for (const slot of slots) {
      const task = tasks.find(candidate => !draft.some(entry => entry.taskId === candidate.id));
      if (!task) break;
      const requestedMinutes=estimate(task),duration=Math.min(requestedMinutes,slot.end-slot.availableStart);
      draft.push({
        id: crypto.randomUUID(), taskId: task.id, text: task.text,
        venture: task.venture || "Task", priority: task.priority || "normal",
        dateKey: hqLocalDateKey(date), s: this.fromMinutes(slot.availableStart), e: this.fromMinutes(slot.availableStart + duration),
        slot: slot.t, requestedMinutes,partial:duration<requestedMinutes,reason: `${duration<requestedMinutes?`Partial work: ${duration}/${requestedMinutes} min · `:''}${task.priority ? `${task.priority} priority · ` : ""}${phase ? phase.label : "active timetable"}`,
      });
      if (draft.length >= 5) break;
    }
    const ids=draft.map(item=>item.taskId),taskBasis=HQFocusedPlanning.taskBasis(tasks,ids);
    const remaining=tasks.map(task=>{const item=draft.find(item=>item.taskId===task.id);return {label:String(task.text||''),minutes:estimate(task)-(item?this.toMinutes(item.e)-this.toMinutes(item.s):0)};}).filter(item=>item.minutes>0);
    const summary={version:2,kind:'tasks',profileId,profileBasis,calendarRevision:calendar.revision,taskIds:ids,taskBasis,draftBasis:HQFocusedPlanning.profileBasis({draft}),requested:tasks.length,scheduled:draft.length,partial:draft.filter(item=>item.partial).length,remainingCount:remaining.length,remainingMinutes:remaining.reduce((sum,item)=>sum+item.minutes,0),unscheduled:remaining.slice(0,50),dateKey:hqLocalDateKey(date)};
    if(this.activeId!==profileId||HQFocusedPlanning.profileBasis(this.active)!==profileBasis||HQFocusedPlanning.taskBasis(Tasks.data,ids)!==taskBasis)throw new Error('Timetable or tasks changed. Rebuild preview.');
    await HQFocusedPlanning.publish.call(this,draft,summary,date);
    return draft;
  },

  chapters(chapters) {
    if(chapters==null)return [];
    if(Array.isArray(chapters.values)){
      const values=[...new Set(chapters.values.map(Number))];
      if(!values.length||values.length>31||values.some(value=>!Number.isInteger(value)||value<1))throw new Error('Choose up to 31 positive whole chapter numbers.');
      return values;
    }
    const start=Number(chapters.start),end=Number(chapters.end);
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end-start+1>31)throw new Error('Choose up to 31 positive whole chapter numbers.');
    return Array.from({length:end-start+1},(_,index)=>start+index);
  },
  summary() {
    const summary=this._planDraftSummary;
    if(!summary)return '';
    if(summary.kind==='tasks')return `${summary.scheduled}/${summary.requested} tasks drafted; ${summary.partial} partial work blocks. ${summary.remainingCount} tasks still need ${summary.remainingMinutes} minutes (first 50 shown). Calendar commitments checked; changes require a new preview. Unknown legacy durations block their day. At most 5 blocks; tasks are not marked complete.`;
    return `${summary.scheduled}/${summary.requested} requested sessions drafted at ${summary.sessionMinutes} minutes each; ${summary.unscheduled.length} unscheduled (${summary.unscheduled.reduce((sum,item)=>sum+item.minutes,0)} minutes). Calendar commitments checked at preview; Apply rejects a changed calendar. Unknown legacy durations block their entire day. ${summary.horizonLimited?'Preview limited to 21 days ahead. ':''}At most 10 blocks per preview.`;
  },
  dateValid(value) { return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(new Date(`${value}T12:00:00`).getTime())&&hqLocalDateKey(new Date(`${value}T12:00:00`))===value; },
  timeValid(value) { return typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value); },
  profileBasis(profile) {
    const seen=new Set(),invalid=()=>{throw new Error('Timetable profile changed or contains unsupported data. Generate another preview.');};
    const canonical=value=>{
      if(value===null||typeof value==='string'||typeof value==='boolean')return value;
      if(typeof value==='number'&&Number.isFinite(value))return value;
      if(typeof value!=='object'||seen.has(value))return invalid();
      seen.add(value);
      const descriptors=Object.getOwnPropertyDescriptors(value),keys=Reflect.ownKeys(descriptors);
      const data=key=>{const descriptor=descriptors[key];if(!descriptor||!descriptor.enumerable||!Object.hasOwn(descriptor,'value'))return invalid();return canonical(descriptor.value);};
      let result;
      if(Array.isArray(value)){
        if(keys.length!==value.length+1||keys.some(key=>typeof key!=='string'))return invalid();
        result=Array.from({length:value.length},(_,index)=>data(String(index)));
      }
      else{
        const prototype=Object.getPrototypeOf(value),constructor=prototype&&Object.getOwnPropertyDescriptor(prototype,'constructor')?.value;
        if(prototype!==null&&(Object.getPrototypeOf(prototype)!==null||typeof constructor!=='function'||constructor.prototype!==prototype||Function.prototype.toString.call(constructor)!==Function.prototype.toString.call(Object)))return invalid();
        if(keys.some(key=>typeof key!=='string'))return invalid();
        result=Object.create(null);
        for(const key of keys.sort())result[key]=data(key);
      }
      seen.delete(value);return result;
    };
    if(!profile||Array.isArray(profile)||typeof profile!=='object')return invalid();
    return JSON.stringify(canonical(profile));
  },
  restore(saved) {
    const draft=saved.hq_schedule_plan_draft_v1,summary=saved.hq_schedule_plan_summary_v1;
    let profileBasis;try{profileBasis=HQFocusedPlanning.profileBasis(this.active);}catch{this._planDraft=[];this._planDraftSummary=null;return;}
    const valid=Array.isArray(draft)&&draft.length<=10&&draft.every(item=>item&&typeof item.text==='string'&&item.text.length<=450&&HQFocusedPlanning.dateValid(item.dateKey)&&HQFocusedPlanning.timeValid(item.s)&&HQFocusedPlanning.timeValid(item.e)&&this.toMinutes(item.s)<this.toMinutes(item.e));
    const base=valid&&summary?.version===2&&summary.profileId===this.activeId&&summary.profileBasis===profileBasis&&Number.isSafeInteger(summary.calendarRevision)&&summary.calendarRevision>=0&&summary.scheduled===draft.length;
    let matching=base&&summary.kind==='focused'&&HQFocusedPlanning.dateValid(summary.deadline)&&HQFocusedPlanning.dateValid(summary.through)&&Number.isInteger(summary.sessionMinutes)&&summary.sessionMinutes>=10&&summary.sessionMinutes<=180&&Number.isInteger(summary.requested)&&summary.requested>=0&&summary.requested<=31&&draft.every(item=>item.dateKey<=summary.deadline&&this.toMinutes(item.e)-this.toMinutes(item.s)===summary.sessionMinutes)&&Array.isArray(summary.unscheduled)&&summary.unscheduled.length===summary.requested-summary.scheduled&&summary.unscheduled.every(item=>item&&typeof item.label==='string'&&item.label.length<=450&&item.minutes===summary.sessionMinutes);
    if(matching)try{matching=HQFocusedPlanning.validFocusedTasks(summary,draft)&&(!summary.taskDerived||HQFocusedPlanning.taskBasis(Tasks.data,summary.taskIds)===summary.taskBasis);}catch{matching=false;}
    if(base&&summary.kind==='tasks')try{matching=HQFocusedPlanning.validTasks.call(this,summary,draft)&&HQFocusedPlanning.taskBasis(Tasks.data,summary.taskIds)===summary.taskBasis;}catch{matching=false;}
    this._planDraft=matching?draft:[];this._planDraftSummary=matching?summary:null;
  },
  calendarBusy(state) {
    if(!state||!Number.isInteger(state.revision)||state.revision<0||!state.events||!state.details)throw new Error('Calendar snapshot is unavailable. Nothing was planned.');
    const busy={},known=new Map(),add=(date,start,end)=>{(busy[date]||=[]).push({start,end});};
    for(const event of Object.values(state.details)){
      if(!event||!Array.isArray(event.occurrences))throw new Error('Calendar event details need review before planning.');
      for(const occurrence of event.occurrences){
        if(!HQFocusedPlanning.dateValid(occurrence?.dateKey)||typeof occurrence.text!=='string')throw new Error('Calendar occurrence needs review before planning.');
        const key=JSON.stringify([occurrence.dateKey,occurrence.text]);known.set(key,(known.get(key)||0)+1);
        if(event.allDay)add(occurrence.dateKey,0,1440);
        else if(HQFocusedPlanning.timeValid(event.start)&&HQFocusedPlanning.timeValid(event.end)&&event.end>event.start)add(occurrence.dateKey,Number(event.start.slice(0,2))*60+Number(event.start.slice(3)),Number(event.end.slice(0,2))*60+Number(event.end.slice(3)));
        else throw new Error('Calendar event time is invalid. Review it before planning.');
      }
    }
    for(const [date,values]of Object.entries(state.events)){
      if(!HQFocusedPlanning.dateValid(date)||!Array.isArray(values))throw new Error('Calendar entries need review before planning.');
      for(const text of values){
        const key=JSON.stringify([date,text]);if(known.get(key)>0){known.set(key,known.get(key)-1);continue;}
        const match=typeof text==='string'&&/^HQ plan (\d{2}:\d{2})–(\d{2}:\d{2}): .+$/.exec(text);
        if(match&&HQFocusedPlanning.timeValid(match[1])&&HQFocusedPlanning.timeValid(match[2])&&match[2]>match[1])add(date,Number(match[1].slice(0,2))*60+Number(match[1].slice(3)),Number(match[2].slice(0,2))*60+Number(match[2].slice(3)));
        else add(date,0,1440); // Legacy text cannot safely reveal its duration.
      }
    }
    return busy;
  },
  slots(date, isToday, nowMinutes, calendarBusy=[]) {
    const blocks=this.blocksFor(this.active,SCHEDULE_DAY_KEYS[date.getDay()],date);
    const timeValid=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if(!Array.isArray(blocks)||blocks.some(block=>!block||!timeValid(block.s)||!timeValid(block.e)||this.toMinutes(block.e)<=this.toMinutes(block.s)))throw new Error("The timetable has an invalid time block. Use HH:mm from 00:00 to 23:59 with an end after its start.");
    const intervals=blocks.map(block=>({...block,start:this.toMinutes(block.s),end:this.toMinutes(block.e)}));
    const merged=[];
    for(const block of intervals.filter(block=>this.isFlexibleBlock(block)).sort((a,b)=>a.start-b.start)){
      const previous=merged.at(-1);
      if(previous&&block.start<=previous.end)previous.end=Math.max(previous.end,block.end);
      else merged.push({...block});
    }
    let free=merged;
    for(const busy of [...intervals.filter(block=>!this.isFlexibleBlock(block)),...calendarBusy]){
      free=free.flatMap(slot=>busy.end<=slot.start||busy.start>=slot.end?[slot]:[
        ...(slot.start<busy.start?[{...slot,end:busy.start}]:[]),
        ...(busy.end<slot.end?[{...slot,start:busy.end}]:[]),
      ]);
    }
    return free.map(slot=>({...slot,availableStart:isToday?Math.max(slot.start,nowMinutes+5):slot.start})).filter(slot=>slot.end-slot.availableStart>=10);
  },

  async build({ title, subject, chapters, deadline, minutes = 25 } = {}) {
    if (!this.active) throw new Error("Choose a timetable profile before building a focus plan.");
    const cleanTitle = String(title || subject || "Focused study").replace(/\s+/g, " ").trim().slice(0, 160);
    const safeMinutes = Math.max(10, Math.min(180, Math.round(Number(minutes) || 25)));
    const start = new Date();
    start.setHours(12, 0, 0, 0);
    if(typeof deadline!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(deadline))throw new Error("Choose a real deadline from today onward using YYYY-MM-DD.");
    const finalDate = new Date(`${deadline}T12:00:00`);
    if (Number.isNaN(finalDate.getTime()) || hqLocalDateKey(finalDate)!==deadline || finalDate < start) throw new Error("Choose a real deadline from today onward using YYYY-MM-DD.");
    const horizon=new Date(start.getFullYear(),start.getMonth(),start.getDate()+21,12);
    const last = new Date(Math.min(finalDate.getTime(), horizon.getTime()));
    const chapterValues = this.chapterValues(chapters);
    const profileId=this.activeId,profileBasis=HQFocusedPlanning.profileBasis(this.active);
    const calendar=await CalendarRepository.readState(),busy=HQFocusedPlanning.calendarBusy(calendar);
    if(this.activeId!==profileId||HQFocusedPlanning.profileBasis(this.active)!==profileBasis)throw new Error('Timetable changed. Generate another preview.');
    const chapterUnits = chapterValues.map(chapter => `${subject || "Study"} · Chapter ${chapter}`);
    const terms=String(subject||'study').match(/[a-z0-9]+(?:[+#]+)?/gi)||[];
    const matches=terms.map(term=>new RegExp(`(^|[^a-z0-9+#])${term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?=$|[^a-z0-9+#])`,'i'));
    const taskSnapshot=structuredClone(typeof Tasks !== "undefined" ? Tasks.data : []);
    const matchingTasks = taskSnapshot
      .filter(task => !task.done && matches.some(pattern=>pattern.test(`${task.text || ""} ${task.venture || ""}`)))
      .slice(0, 8)
      .map(task => ({ label:task.text, taskId:task.id, priority:task.priority || "normal" }));
    const units = chapterUnits.length
      ? chapterUnits.map(label => ({ label, taskId:null, priority:"high" }))
      : matchingTasks.length
        ? matchingTasks
        : Array.from({ length:6 }, (_, index) => ({ label:`${cleanTitle} · session ${index + 1}`, taskId:null, priority:"high" }));
    const taskDerived=!chapterUnits.length&&matchingTasks.length>0;
    const taskIds=taskDerived?units.map(unit=>unit.taskId):null;
    const taskBasis=taskDerived?HQFocusedPlanning.taskBasis(taskSnapshot,taskIds):null;
    if(units.some(unit=>typeof unit.label!=='string'||unit.label.length>450))throw new Error('Study labels must be at most 450 characters; nothing was truncated.');
    const draft = [];
    let unitIndex = 0;
    for (let date = new Date(start); date <= last && draft.length < 10 && unitIndex < units.length; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12)) {
      const dayKey = SCHEDULE_DAY_KEYS[date.getDay()];
      const isToday = hqLocalDateKey(date) === hqLocalDateKey();
      const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
      const phase = this.activePhase(this.active, date);
      const slots = HQFocusedPlanning.slots.call(this,date,isToday,nowMinutes,busy[hqLocalDateKey(date)]||[]);
      for (const slot of slots) {
        let cursor=slot.availableStart;
        while(unitIndex<units.length && draft.length<10 && cursor+safeMinutes<=slot.end){
        const unit = units[unitIndex++];
        draft.push({
          id:crypto.randomUUID(), taskId:unit.taskId, text:unit.label, venture:subject || "Study", priority:unit.priority,
          dateKey:hqLocalDateKey(date), s:this.fromMinutes(cursor), e:this.fromMinutes(cursor + safeMinutes),
          slot:slot.t,
          reason:[`Nexus focus: ${cleanTitle}`, phase?.label, `deadline ${deadline}`].filter(Boolean).join(" · "),
        });
        cursor+=safeMinutes;
        }
      }
    }
    const summary={version:2,kind:'focused',profileId,profileBasis,calendarRevision:calendar.revision,requested:units.length,scheduled:draft.length,sessionMinutes:safeMinutes,deadline,through:hqLocalDateKey(last),horizonLimited:finalDate>horizon,unscheduled:units.slice(unitIndex).map(unit=>({label:unit.label,minutes:safeMinutes}))};
    if(taskDerived)Object.assign(summary,{taskDerived:true,taskIds,taskBasis,draftBasis:HQFocusedPlanning.profileBasis({draft})});
    if(this.activeId!==profileId||HQFocusedPlanning.profileBasis(this.active)!==profileBasis)throw new Error('Timetable changed. Generate another preview.');
    if(taskDerived&&HQFocusedPlanning.taskBasis(Tasks.data,taskIds)!==taskBasis)throw new Error('Tasks changed. Rebuild preview.');
    await HQFocusedPlanning.publish.call(this,draft,summary,start);
    Wallpaper?.toast?.(this.focusedPlanSummaryText());
    return draft;
  },

  async apply() {
    const summary=this._planDraftSummary,draft=this._planDraft;
    if(summary?.version!==2||!Number.isInteger(summary.calendarRevision)||summary.calendarRevision<0)throw new Error('Rebuild this older preview before applying.');
    if(!['focused','tasks'].includes(summary.kind))throw new Error('Rebuild this older preview before applying.');
    if(summary.kind==='tasks'&&!HQFocusedPlanning.validTasks.call(this,summary,draft))throw new Error('Task preview is invalid. Rebuild preview.');
    if(summary.kind==='focused'&&!HQFocusedPlanning.validFocusedTasks(summary,draft))throw new Error('Focused task preview needs rebuilding before applying.');
    const taskBound=summary.kind==='tasks'||summary.taskDerived===true;
    if(summary.profileId!==this.activeId||summary.profileBasis!==HQFocusedPlanning.profileBasis(this.active))throw new Error('Timetable changed. Generate another preview.');
    const stored=await chrome.storage.local.get(['hq_schedule_profiles','hq_active_schedule_profile','hq_tasks']);
    if(stored.hq_active_schedule_profile!==summary.profileId||HQFocusedPlanning.profileBasis(stored.hq_schedule_profiles?.[summary.profileId])!==summary.profileBasis)throw new Error('Saved timetable changed. Generate another preview.');
    if(taskBound&&(HQFocusedPlanning.taskBasis(Tasks.data,summary.taskIds)!==summary.taskBasis||HQFocusedPlanning.taskBasis(stored.hq_tasks,summary.taskIds)!==summary.taskBasis))throw new Error('Tasks changed. Rebuild preview.');
    const now=new Date(),today=hqLocalDateKey(now),minute=now.getHours()*60+now.getMinutes();
    if(draft.some(item=>!HQFocusedPlanning.dateValid(item.dateKey)||item.dateKey<today||(item.dateKey===today&&this.toMinutes(item.s)<=minute)))throw new Error('A proposed session has already started. Generate another preview.');
    const calendar=await CalendarRepository.readState();
    if(calendar.revision!==summary.calendarRevision)throw new Error('Calendar changed. Generate another preview.');
    if(summary.profileId!==this.activeId||summary.profileBasis!==HQFocusedPlanning.profileBasis(this.active))throw new Error('Timetable changed. Generate another preview.');
    if(this._planDraft!==draft||this._planDraftSummary!==summary)throw new Error('Preview changed. Review it again before applying.');
    if(taskBound&&HQFocusedPlanning.taskBasis(Tasks.data,summary.taskIds)!==summary.taskBasis)throw new Error('Tasks changed. Rebuild preview.');
    if(summary.kind==='tasks'&&!HQFocusedPlanning.validTasks.call(this,summary,draft))throw new Error('Task preview changed. Rebuild preview.');
    if(summary.kind==='focused'&&!HQFocusedPlanning.validFocusedTasks(summary,draft))throw new Error('Focused task preview changed. Rebuild preview.');
    const entries=draft.map(item=>({type:'addLegacy',dateKey:item.dateKey,text:`HQ plan ${item.s}–${item.e}: ${item.text}`,dedupe:true}));
    return CalendarRepository.transaction([{type:'assertRevision',revision:summary.calendarRevision},{type:'assertScheduleProfile',profileId:summary.profileId,basis:summary.profileBasis},...(taskBound?[{type:'assertScheduleTasks',ids:summary.taskIds,basis:summary.taskBasis}]:[]),...entries,{type:'recordScheduleUndo'}]);
  },

  validFocusedTasks(summary,draft) {
    try{
      const linked=draft.some(item=>item.taskId!==null&&item.taskId!==undefined);
      if(!summary.taskDerived)return !linked&&!Object.hasOwn(summary,'taskIds')&&!Object.hasOwn(summary,'taskBasis')&&(summary.taskDerived===undefined||summary.taskDerived===false);
      if(summary.taskDerived!==true||!Array.isArray(summary.taskIds)||!summary.taskIds.length||summary.taskIds.length>8||typeof summary.taskBasis!=='string'||summary.taskBasis.length>10000||summary.draftBasis!==HQFocusedPlanning.profileBasis({draft}))return false;
      const tasks=JSON.parse(summary.taskBasis).tasks;
      if(!Array.isArray(tasks)||tasks.length!==summary.requested||tasks.length!==summary.taskIds.length||HQFocusedPlanning.taskBasis(tasks,summary.taskIds)!==summary.taskBasis||draft.length>tasks.length)return false;
      return draft.every((item,index)=>item.taskId===tasks[index].id&&item.text===tasks[index].text)&&Array.isArray(summary.unscheduled)&&summary.unscheduled.length===tasks.length-draft.length&&summary.unscheduled.every((item,index)=>item.label===tasks[draft.length+index].text&&item.minutes===summary.sessionMinutes);
    }catch{return false;}
  },

  validTasks(summary,draft) {
    let tasks;try{tasks=JSON.parse(summary.taskBasis).tasks;}catch{return false;}
    if(!Array.isArray(tasks)||!Array.isArray(draft)||tasks.length!==draft.length||draft.some((item,index)=>!item||item.taskId!==tasks[index]?.id||item.text!==tasks[index].text||item.requestedMinutes!==HQFocusedPlanning.taskEstimate(tasks[index])))return false;
    return Array.isArray(draft)&&draft.length<=5&&summary.draftBasis===HQFocusedPlanning.profileBasis({draft})&&HQFocusedPlanning.dateValid(summary.dateKey)&&Array.isArray(summary.taskIds)&&summary.taskIds.length===draft.length&&draft.every((item,index)=>item&&item.taskId===summary.taskIds[index]&&typeof item.text==='string'&&item.text.length<=450&&item.dateKey===summary.dateKey&&HQFocusedPlanning.timeValid(item.s)&&HQFocusedPlanning.timeValid(item.e)&&this.toMinutes(item.e)>this.toMinutes(item.s)&&Number.isFinite(item.requestedMinutes)&&item.requestedMinutes>=10&&this.toMinutes(item.e)-this.toMinutes(item.s)<=item.requestedMinutes&&item.partial===(this.toMinutes(item.e)-this.toMinutes(item.s)<item.requestedMinutes))&&Number.isSafeInteger(summary.requested)&&summary.requested>=draft.length&&summary.scheduled===draft.length&&Number.isSafeInteger(summary.partial)&&summary.partial===draft.filter(item=>item.partial).length&&Number.isSafeInteger(summary.remainingCount)&&summary.remainingCount>=0&&Number.isFinite(summary.remainingMinutes)&&summary.remainingMinutes>=0&&Array.isArray(summary.unscheduled)&&summary.unscheduled.length<=50&&summary.unscheduled.every(item=>item&&typeof item.label==='string'&&Number.isFinite(item.minutes)&&item.minutes>0);
  },

};
