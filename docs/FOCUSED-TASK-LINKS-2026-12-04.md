# Focused task links and recovery-aware learning — 4 December 2026 (Sydney)

## Source and previous acceptance

Starting PR17 source `71e549605c47135e3abe70be5fb34408334b6ea1`; main `bf340372e462ce910a1d3eabd203b6c8b0083571`. Current main, open PRs1/2/17/18/19, actual CodeRabbit6170932045, current acceptance ledger, historical audit/evolution and unchanged canonical roadmap version15 were inspected. Supported Sites recovery reopened published version13 at `f8f47b6be01b58983401f4b9d6ddc4f7fb2066b7`. This changes the **Chrome companion**, not dashboard publication or the owner's installed copy.

Previous-source [extension CI47116545459](https://github.com/HoloHack/Operation-HQ/actions/runs/47116545459) and [dashboard CI47116545616](https://github.com/HoloHack/Operation-HQ/actions/runs/47116545616) passed. Independent inspection of actual logs verified ordinary `taskWriteQueued:true`, `Tasks changed after preview`, zero Calendar writes, preserved preview, successful Apply/Undo, and `newerPreviewPreserved:true`. No uncaught errors; one blocked-network console entry is recorded. All nine Notes arms passed. Final Linux PSS was renderer207,358,976 / GPU49,652,736 / profile495,730,688 bytes—**not Mac/per-tab300MB or sustained-leak acceptance**.

[Prior-source installer15727465507](https://github.com/HoloHack/Operation-HQ/actions/runs/47116545459/artifacts/15727465507) and [evidence15726133499](https://github.com/HoloHack/Operation-HQ/actions/runs/47116545459/artifacts/15726133499) are available. Successful packaging logs report102 files,2,947,059 bytes, SHA256 `8d7d79ade8de27a351ec029b33aa4b4b9618b0e14eb87928819c85d85f4288cb`; packaging integrity assertions passed. This is not a separate binary-forensics inspection or new-source acceptance.

## Actual CodeRabbit6170932045 findings

### Task-derived focused previews

The previous ordinary-plan guard did not cover a focused preview built from matching tasks. Completing/editing a selected task could leave its stale text applicable. Task-derived focused summaries now retain selected IDs and the canonical basis, including requested tasks that do not fit. Restore and Apply bind the task IDs, labels, draft and remaining-work explanation; missing old provenance requires rebuilding rather than guessing. The same selected-task assertion runs inside the cooperating Calendar authority lock. Up to eight matching tasks are bounded, and oversized metadata rejects before publishing an unapplyable preview.

Chapter-only and generated-label previews remain independent of unrelated task changes. Guarded Apply retains Calendar revision/timetable checks and atomic event-level Undo. This is not a transaction against arbitrary bypass writers or a guarantee every external task/provider update participates in the lock.

### Restored task identifier compatibility

Backup restore and planning accepted identifiers such as `constructor`, but the authority incorrectly reused Calendar **object-key** validation for task **array comparisons**, rejecting Apply later. Task IDs now follow the existing nonempty-string comparison contract, including reserved-looking values; Calendar object-key protection is unchanged. Tests run restore→planner basis→guarded Apply→later unrelated event→Undo. No user ID is silently rewritten or deleted.

## Highest-priority bookmark follow-up and corrected evidence

The previous marker fix cancelled queued work after a failed automatic move, but the worker test used a permissive stub for `withBookmarkLock`. Reproduction with the **actual** lock and handler showed that the prepared recovery journal still prevented the manual correction from being learned. Thus the earlier broad claim that this entire learning path worked was not supported; this checkpoint records the narrower evidence and repairs the remaining lock boundary.

Metadata learning now waits on the same mutation lock through a separate metadata-only path. The original mutation helper and its recovery blocker are unchanged: an interrupted move still prevents further automatic mutation. Learning snapshots bulk/recovery state before waiting and rechecks it under the lock, validates the current URL/title/parent and proven Bookmark Bar ancestry, and checks the resource again before recording the exact correction. Pending journals are neither cleared nor replaced. Delayed events matching pending HQ intent are suppressed even after the volatile marker is lost; exactly identical event paths still cannot prove actor identity. Missing access can report an error rather than claim successful learning. This is not permission to bypass recovery for bookmark moves.

Tests now load the actual learning and mutation lock implementations with native Web Locks rather than stubbing the gate open. Worker21/queue20 checks cover failed move→manual correction with unchanged prepared journal, still-blocked automatic mutation, contention without silent loss, resource changes while waiting, bulk-origin events, outside-bar paths and delayed journal-matching events. The new native-browser fixture intentionally uses a pending Science destination and an owner's different Mathematics destination, avoiding the indistinguishable same-path case.

New disposable Chromium source explicitly persists a prepared journal, performs a native manual move into a curated topic, waits for the exact learned fingerprint destination, and asserts the journal is unchanged. No learning helper is stubbed. A second new browser case completes a focused selected task while Apply waits for the native planning lock and requires rejection with event/details/IDs/revision/Undo byte identity plus preserved preview. Chapter previews then run with that unrelated completed task, checking independence. Prepared source is not executed acceptance until new CI passes.

## Fresh checks and release boundaries

Focused42, ordinary/integration14, Calendar guards25, backup10, worker21, queue20, syntax and whitespace pass. The full33-suite native runner passes independently after all changes; source/failure-path review found no blocker to checkpointing. Core-source budget373,831/375,000 bytes passes with the ceiling unchanged; source bytes are not RAM. New-source browser/package status and installer hash belong in the accompanying PR checkpoint, not inferred from prepared test code.

Acceptance denominator: source plus independent review; targeted/full native tests; new-source browser/package CI. The last gate must come from the current source, not the prior artifact. No full-roadmap percentage/perfection claim. No model/dependency/permission/OAuth/audience/account change, paid service, production personal-record test, merge, deployment, installed update or schedule change.

Semantic bookmark results remain13 correct accepted/31 unique resources,18 holds, eight known topics unresolved; no real-model inference or owner collection. Recovery/learning fixes do not increase semantic accuracy by themselves. Live Gmail/provider, installed-Mac300MB and sustained-memory gates remain unavailable.

## Active research — retrieved4 December

The current inspected LocalAI/evaluation path uses **WebLLM's already-loaded MLC engine**. A Chrome Prompt API adapter is not implemented in this source; older built-in-AI claims are historical, not evidence.

- [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api) and [structured output](https://developer.chrome.com/docs/ai/structured-output-for-prompt-api): candidate constrained JSON evaluation in a document, not a background worker. Session creation may trigger download. A future no-download synthetic evaluator must require explicit invocation and `availability === available`, stop otherwise, bound input/output, validate taxonomy/IDs after parsing and destroy/cancel resources reliably. Valid JSON is not accurate classification or calibrated confidence.
- [Official extension sample](https://github.com/GoogleChrome/chrome-extensions-samples/tree/main/functional-samples/ai.gemini-on-device), Apache-2.0; not archived, repository push observed1December2026. Reference only, no copied code/dependency. Its feature-check ordering and full-prompt error logging are unsuitable for HQ; do not copy blindly. No side-panel permission or SDK is needed merely for an existing-document JSON adapter. Actual browser/model-process memory and hardware compatibility remain unmeasured; zero provider charge does not imply zero resource cost.
- [Chrome bookmark event schema](https://developer.chrome.com/docs/extensions/reference/api/bookmarks#event-onMoved) supplies movement details, not an actor identity. Correlation cannot prove who caused an exactly identical move. Native locking/recovery behavior must be tested, not replaced by permissive test stubs.
- The known [Vite GHSA-p4f5-76q4-ffq7](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7) exposure condition and prior denied upgrade remain stop conditions. No workaround installation or network-exposed vulnerable development server was attempted. Production audit success is not clearance for that development-server advisory.

No model was loaded/downloaded or private bookmark content sent externally. Research was time-boxed; no exhaustive GitHub search/security audit is claimed.

## Next three commitments and rollback

1. Inspect new-source CI, the actual native recovery-learning and focused-task race assertions, installer and CodeRabbit findings; repair failures before promotion.
2. Evaluate the proposed no-download Prompt API adapter against actual availability and the existing frozen cohort before adding a second inference backend. Keep opt-in, closed taxonomy, runtime validation, abstention and unload controls; no fabricated model result.
3. Continue independent sustained memory/lifecycle acceptance and exact installation/provider checks when available. Do not repeat source-only audits as if they close owner accuracy or Mac gates.

Rollback is a reviewed source revert preserving owner corrections, personal records and durable recovery/Undo journals. Never erase the pending journal to make learning or automation appear healthy.
