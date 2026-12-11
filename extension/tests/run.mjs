import {spawnSync} from 'node:child_process';
for(const name of ['verify','integrity','bookmarks','intelligence','focused-planning','ordinary-planning','browser-runtime','startup-budget','bookmark-safety','bookmark-move-races','bookmark-recovery-phases','bookmark-worker-recovery','bookmark-automation','bookmark-click-permission','bookmark-sensitive-metadata','bookmark-meaning','bookmark-video-corrections','bookmark-control-evidence','bookmark-evidence','bookmark-evidence-provenance','bookmark-ai','bookmark-model-evaluation','bookmark-identity','bookmark-decision-races','model-lifecycle','model-settings','bridge','calendar-safety','calendar-revision-guard','calendar-backup-revision','workspace-safety','planning-sync','backup-policy','smoke-regressions','timetable-source','resource-lifecycle']) {
 const result=spawnSync(process.execPath,[`tests/${name}.mjs`],{stdio:'inherit'});if(result.status!==0)process.exit(result.status||1);
}


