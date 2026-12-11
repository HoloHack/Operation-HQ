# Recovery and preview continuity — 2 December 2026 (Sydney)

## Source and previous acceptance

Start from PR17 source `3504cef74b52676fb39dfa0b3ffaf3c38d36303b`, main `bf340372e462ce910a1d3eabd203b6c8b0083571`. Current main/open PRs1/2/17/18/19, actual CodeRabbit review6141274906, canonical roadmap version15 (unchanged20September), historical audit/evolution and the previous reliability ledger were inspected. Scratch maintenance removed the old checkout; current source was recovered from GitHub rather than recreated from old claims. Supported Sites recovery succeeded at `f8f47b6be01b58983401f4b9d6ddc4f7fb2066b7`, published version13 unchanged. This stage changes the **Chrome companion**, not website publication or the owner's installed folder.

Previous-source [extension CI46757615808](https://github.com/HoloHack/Operation-HQ/actions/runs/46757615808) and [dashboard CI46757614974](https://github.com/HoloHack/Operation-HQ/actions/runs/46757614974) passed. Independent inspection of actual browser artifacts verified31 journeys, no uncaught application errors, four exact25-minute Maths chapters, stale Apply rejection, ordinary15/25-minute blocks with explicit10-minute remaining work, two durable Undo actions and preservation of both a prior commitment and a later unrelated event. Three expected blocked-network console errors are not described as zero console errors.

The prior-source [installer artifact15546382231](https://github.com/HoloHack/Operation-HQ/actions/runs/46757615808/artifacts/15546382231) and [browser evidence15546307544](https://github.com/HoloHack/Operation-HQ/actions/runs/46757615808/artifacts/15546307544) are available. Prior-source core/native/browser-package gates are closed for that bounded stage, not for the entire roadmap. Actual evidence is not transferred automatically to the new source.

## Verified defects and bounded repairs

### 1. Automatic bookmark deletion cleanup

Chrome recursively deleting a folder emits one removal notification for the folder, not a separate notification for each descendant. HQ cancelled only the root ID. An actual extracted listener/queue reproduction left deleted descendants queued as needing evidence, consuming queue capacity and producing ghost work.

Use the verified parent-linked removal subtree to cancel matching queued IDs together in one edit under the existing queue lock. Missing or mismatched root metadata falls back to the explicit root; never guess unrelated IDs. Iterative traversal handles deep trees without recursive stack growth; malformed/cyclic or over20,000-node input fails closed with queued bytes retained. Preserve unrelated concurrently updated work, normal deletion cancellation and worker restart behavior. Queue20 and worker14 tests pass, including a3000-deep tree. This does not change classification or silently move any bookmark.

### 2. Actual CodeRabbit backup finding

Review6141274906 correctly identified that a details-only `hq_calendar_details_v2:null` backup passed BackupPolicy.restore and could block future Calendar repository writes. Raw Calendar map shapes now validate **before cleaning**, so unsupported values cannot masquerade as empty objects. The approved restore writer validates the effective saved-plus-approved Calendar under the existing planning lock before its one write and revision increment. Notes-only restoration stays unchanged; a valid replacement map can repair a corrupt retained map. Corrupt input makes zero writes and preserves existing bytes. This is bounded repository-shape validation, not certification of every Calendar semantic relationship.

### 3. Actual CodeRabbit preview-loss finding

An older Apply could pass its local-reference check while a newer preview save was pending, then remove the new preview after its storage write/publish completed. Both focused and ordinary preview publication now share a named Web Lock with dismissal. The lock covers storage **and** matching in-memory publication/clearing. Conditional dismissal compares both local references and the durable saved pair inside the lock; another page's newer pair survives. Explicit user dismissal keeps its previous meaning. Failed writes/removals retain the last reviewed preview; locks release on failure. No Calendar lock is held while acquiring the preview lock, avoiding lock-order cycles.

Tests reproduce pending-save/old-Apply dismissal, the opposite order, failed removal/retry and cross-context stored-pair replacement. New disposable Chromium source additionally opens a second page: page A retains chapter11, page B publishes chapter12, and A's conditional dismissal must preserve stored B. Source review or prepared browser code is not actual browser execution.

## Verification, limitations and release gates

Fresh focused34, ordinary10, backup7 and actual backup-writer5 tests passed; native Web Locks are used in race fixtures. The full runner remains33 suites. Startup-source budget passes374,490/375,000 bytes with the ceiling unchanged; it is not renderer/GPU/RAM measurement. Final complete-suite outcome, independent review, new-source browser/package status and archive hash belong in the associated PR checkpoint.

Fresh deterministic bookmark benchmark is unchanged:13 correct accepted/31 unique resources,18 holds, eight known topics unresolved; no real model inference. The previous automation failure repair and this ghost cleanup improve queue reliability, not owner semantic accuracy. No real owner collection or explicitly opted-in loaded model is available. Ambiguity remains safely in place rather than misfiled.

Mac300MB, live Gmail/provider, installed companion, sustained memory/leak and real model gates remain unverified. Selected tasks can still change while waiting for Calendar authority: the existing task checks are not an authority-side task CAS. Profile identity is guarded inside authority; do not conflate the two. The prior Vite dependency-upgrade denial remains a stop, and production audit success does not clear the known network-exposed development-server advisory. No permission/model/dependency/account/OAuth/audience change, paid service, personal-record test, merge, deployment, installation or automation change occurred.

Current-stage acceptance denominator is three gates: source plus independent review; targeted/full native regressions; new-source browser/package CI. Count the last gate only from actual new-source results, not the previous passing artifact. No overall historical75% claim.

## Active research — retrieved2 December

- [Chrome bookmarks onRemoved](https://developer.chrome.com/docs/extensions/reference/api/bookmarks#event-onRemoved): recursive folder deletion does not notify separately for descendants. This is the primary evidence for the queue-cleanup repair, not a reason to scrape or expand permissions.
- [Chrome storage](https://developer.chrome.com/docs/extensions/reference/api/storage) documents asynchronous operations. [Web Locks](https://www.w3.org/TR/web-locks/) keeps a lock until the callback Promise settles. Await writes and remove/publish within one critical section; check identity there. Neither supplies automatic durable journaling or coordination with bypass writers.
- [async-mutex](https://github.com/DirtyHairy/async-mutex), MIT, version0.5.0, runtime `tslib`, repository last push observed19July2025, not archived: deferred. An in-memory mutex does not coordinate extension contexts or survive worker restart. Existing native locks solve the bounded need without another dependency. Bundle/RAM and security status unmeasured; no code copied or install performed.
- [Vite GHSA-p4f5-76q4-ffq7](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7): pinned8.0.16 remains affected under the stated explicitly network-exposed development-server condition. Do not retry a denied upgrade through a workaround or expose the vulnerable dev server.

## Next three commitments and rollback

1. Inspect current-source CI, actual CodeRabbit findings, cross-page preview/browser result and package artifact; repair failures before promotion.
2. Add an authority-side selected-task precondition with queued-change/interruption/zero-write tests, staying inside the existing resource budget and confirmation/Undo contract.
3. Obtain actual opted-in model/authorized bookmark cohort evidence, or continue independent sustained memory and lifecycle tests while clearly leaving owner/Mac acceptance open.

Rollback is a reviewed source revert preserving durable journals and personal records. Do not erase retries or user data to make status appear healthy. Continue from this checkpoint rather than redoing the audit or adding unrelated features.
