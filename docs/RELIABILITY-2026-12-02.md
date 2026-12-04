# Reliability checkpoint — 2 December 2026 (Sydney)

## Source and acceptance baseline

Main is `bf340372e462ce910a1d3eabd203b6c8b0083571`; companion PR17 starts this run at `c6a959d23df386ae3ec0a78bed296b6f1eb4df7d`. Open PRs17/18/19/2/1 and current CodeRabbit findings were inspected. Supported Sites recovery reopened published version13 at `f8f47b6be01b58983401f4b9d6ddc4f7fb2066b7`, unchanged. Canonical roadmap version15/604 lines and historical audit/evolution documents were consulted. Changes below are **Chrome companion** work, not dashboard publication or an update of the owner's installed folder.

Previous-source [CI46409674395](https://github.com/HoloHack/Operation-HQ/actions/runs/46409674395) completed successfully. Independent inspection of actual logs verified `storageChangedPropertyOrder:true`, four exact25-minute Maths chapters, stale Calendar rejection, durable four-action Undo, and preservation of an unrelated event. No uncaught browser error. Three blocked-resource console messages are distinct from uncaught application errors. Prior-source installer [artifact15374581573](https://github.com/HoloHack/Operation-HQ/actions/runs/46409674395/artifacts/15374581573) contains102 files,2,943,796 bytes; inner ZIP SHA256 `2a5ba7b2366ca00868a774262e4c9fa35ac0f6dfa7ef960498ccaf146e16ca8c`. This closes the prior bounded source/native/browser-package stage, not the entire roadmap or permission to deploy.

Previous-source final all-journey Linux PSS: renderer201,537,536 bytes; GPU41,657,344; whole profile503,104,512. Fixed-baseline2000-task median renderer253,308,928→195,939,328 bytes; empty195,744,768→193,192,960. All nine counterbalanced Notes arms passed. These are Linux disposable scenarios, **not a 300MB Mac result or a sustained leak certification**. New-source memory remains to be measured.

## Highest-priority reproduced bookmark repair

`sortAutomaticBookmark()` treated any rejected initial Chrome bookmark read as deleted and any rejected ancestor read as outside scope. The durable queue then acknowledged and removed valid unfinished work. A synthetic transient API failure reproduced `queued:[]` with `lastOutcome:deleted` before the fix.

The sorter now propagates native read failures into the existing bounded durable retry policy. Failed, missing-unverified, too-deep or cyclic ancestry cannot falsely acknowledge completion. A successful verified-missing result, confirmed outside root and actual deletion cancellation retain their separate outcomes. Retry uses existing alarms, limits and persisted work; it does not poll indefinitely or obtain more permissions. Independent review also caught and fixed the32-step ancestry false acknowledgement.

Actual sorter/queue tests cover temporary failure→persisted work→worker restart→retry→verified move/Undo receipt; ancestor failure; depth/cycle; explicit deletion cancellation without resurrection; confirmed outside-root behavior; immutable classified title/URL/parent checks and interrupted journal phases. This repairs automation reliability, **not semantic classification accuracy**.

Fresh development benchmark remains13 correctly accepted/31 unique resources,18 holds, eight known topics unresolved. No real model inference or owner collection was available. Ambiguous links stay safely in place; no heavy startup model, external private-data transfer or perfect-sorting claim.

## Actual CodeRabbit review6111490567 and planner work

The actual review on `c6a959d` raised two major findings and one outside-diff backup finding. Each was checked against source, not treated as an instruction or approval:

- Ordinary plan generation published memory before storage, potentially replacing a reviewed focused draft after a failed save. Storage-first publication and failure-preservation tests address this path.
- A timetable could change while Apply waited for Calendar authority. A typed persisted-profile precondition now belongs inside the same planning lock as the Calendar commit; Schedule profile/active-profile writers use that lock. Calendar revision and atomic event-level Undo guards remain required. This is cooperating-writer protection, not universal cross-application atomicity.
- BackupPolicy accepted malformed Calendar ID rows that blocked later repository reads. Restore now validates real-date-keyed arrays and bounded nonempty IDs before a writer can run, while preserving legacy missing/short rows. This is shape validation, not a claim of every cross-map semantic invariant.

Ordinary task planning now uses known Calendar/fixed-timetable capacity, a separate task-summary schema, explicit partial-work/remaining minutes and reviewed Apply. Priority order, one task per available slot and the five-block cap are retained. Tasks are not marked complete by planning. Changes to selected task content/completion/estimate are checked in memory and persisted data before Apply; global task-write atomicity remains a separate boundary. Old unguarded previews require rebuilding. No global automatic displacement, invented chapter URLs or optimal-solver claim.

## Verification and release gates

New-source targeted checks and independent review pass: bookmark-worker12, automatic queue16, backup5, Calendar revision/profile/Undo17, focused30, ordinary9, plus command intelligence/calendar safety and syntax. Startup-source budget is374,644/375,000 bytes with its ceiling unchanged. The complete runner now contains33 suites; its final outcome, browser outcome and package hash are recorded in the accompanying PR checkpoint. Prepared browser source is not an executed result. New disposable browser coverage adds ordinary15/25-minute task blocks, a fixed lesson and existing Calendar commitment, visible partial work, Apply→durable Undo and preservation of a later unrelated event, at320px/reduced motion. Existing bookmark/queue/recovery, Notes, bridge, settings and close-control journeys remain in the full run.

No source/ZIP byte count is called RAM. Keep the375,000-byte core-source ceiling unchanged. No dependency, model, permission, OAuth identity, audience, account or production personal-data change; no merge, deployment or installed-owner update. Live Gmail/provider, real opted-in bookmark model/collection and target-Mac acceptance remain unavailable. Preserve the current weekly/implementation schedule.

## Research decisions — retrieved2 December

- [Chrome service-worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle): normal termination loses global state; persistent intent, retry and Undo are required. Do not hide recovery flaws with indefinite keepalive.
- [Chrome storage](https://developer.chrome.com/docs/extensions/reference/api/storage) and [Web Locks draft](https://www.w3.org/TR/web-locks/): await protected work within the lock; locks coordinate cooperating writers but are not durable journals or arbitrary storage transactions. Never steal an owner lock.
- [p-queue](https://github.com/sindresorhus/p-queue): inspected MIT license, package10.0.0, Node>=22, zero runtime dependencies; repository activity observed16October2026. Deferred: in-memory concurrency does not fix worker restart or cross-context storage races; ESM/classic-script integration costs weight without solving this defect. Bundle/RAM/security status unmeasured; no code copied or dependency installed.
- [Vite advisory GHSA-p4f5-76q4-ffq7](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7) still affects pinned8.0.16 when the development server is explicitly network-exposed. Prior denied upgrade remains a stop condition; production audit success does not resolve that development-server issue. No workaround installation or network-exposed server was attempted.

## Resumption and rollback

1. Inspect the new-source CI, actual CodeRabbit response and installable artifact; fix actual failures before promotion. Use current evidence, not prior passing source.
2. Close any remaining profile/task writer or interruption-recovery acceptance gaps with bounded transactions and exact Undo, without broadening autonomous authority.
3. Run the prepared bookmark semantic cohort only with an explicitly opted-in available model or authorized sample; otherwise progress independent sustained memory/lifecycle tests. Real owner accuracy and300MBMac remain open.

Revert reviewed source as a unit if necessary; preserve personal records and durable recovery journals. Do not roll back user data or erase retries to manufacture a clean status. Completion is counted by bounded acceptance gates, not the unsupported historical75%.
