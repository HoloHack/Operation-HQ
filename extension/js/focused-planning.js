// Loaded only for an explicit focused-plan request, never during new-tab boot.
const HQFocusedPlanning = {
  slots(date, isToday, nowMinutes) {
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
    for(const busy of intervals.filter(block=>!this.isFlexibleBlock(block))){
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
    const chapterUnits = chapterValues.map(chapter => `${subject || "Study"} · Chapter ${chapter}`);
    const matchingTasks = (typeof Tasks !== "undefined" ? Tasks.data : [])
      .filter(task => !task.done && new RegExp(String(subject || "study").replace(/[^a-z0-9]+/gi, "|"), "i").test(`${task.text || ""} ${task.venture || ""}`))
      .slice(0, 8)
      .map(task => ({ label:task.text, taskId:task.id, priority:task.priority || "normal" }));
    const units = chapterUnits.length
      ? chapterUnits.map(label => ({ label, taskId:null, priority:"high" }))
      : matchingTasks.length
        ? matchingTasks
        : Array.from({ length:6 }, (_, index) => ({ label:`${cleanTitle} · session ${index + 1}`, taskId:null, priority:"high" }));
    const draft = [];
    let unitIndex = 0;
    for (let date = new Date(start); date <= last && draft.length < 10 && unitIndex < units.length; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12)) {
      const dayKey = SCHEDULE_DAY_KEYS[date.getDay()];
      const isToday = hqLocalDateKey(date) === hqLocalDateKey();
      const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
      const phase = this.activePhase(this.active, date);
      const slots = HQFocusedPlanning.slots.call(this,date,isToday,nowMinutes);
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
    const summary={version:1,kind:'focused',profileId:this.activeId,requested:units.length,scheduled:draft.length,sessionMinutes:safeMinutes,deadline,through:hqLocalDateKey(last),horizonLimited:finalDate>horizon,unscheduled:units.slice(unitIndex).map(unit=>({label:unit.label,minutes:safeMinutes}))};
    await chrome.storage.local.set({ hq_schedule_plan_draft_v1:draft, hq_schedule_plan_summary_v1:summary });
    this._planDraft = draft;
    this._planDraftSummary=summary;
    this.renderTaskPlan(start);
    Wallpaper?.toast?.(this.focusedPlanSummaryText());
    return draft;
  },

};
