# Ordinary task authority and correction safety — 4 December 2026 (Sydney)

## Source and previous acceptance

Resume PR17 from `45b5f509b4add96ec34eae0ad7c3c3a2a3c91cfd`, main `bf340372e462ce910a1d3eabd203b6c8b0083571`. Main, open PRs1/2/17/18/19, actual CodeRabbit review6150112401, canonical roadmap version15 (unchanged20September), historical audit/evolution and the latest acceptance ledger were inspected. Source was recovered from GitHub after scratch maintenance. Supported Sites recovery reopened published version13 at `f8f47b6be01b58983401f4b9d6ddc4f7fb2066b7`, unchanged. This is **Chrome companion** work; website publication and the owner's installed folder are unchanged.

Previous-source [extension CI46872104121](https://github.com/HoloHack/Operation-HQ/actions/runs/46872104121) and [dashboard CI46872104132](https://github.com/HoloHack/Operation-HQ/actions/runs/46872104132) completed successfully. Independent inspection of actual logs verified `newerPreviewPreserved:true`, ordinary/focused Apply/Undo and no uncaught application errors. Two blocked-network console errors remain recorded; do not claim zero console errors. All nine Notes comparison arms passed. Final all-journey Linux PSS was renderer238,778,368 / GPU49,591,296 / whole profile526,651,392 bytes: **not Mac/per-tab300MB or sustained leak acceptance**.

Prior-source [installer15600320296](https://github.com/HoloHack/Operation-HQ/actions/runs/46872104121/artifacts/15600320296) contains102 files; inner ZIP2,946,182 bytes, SHA256 `b7b3b2353d37a6509b8b4eecbaf9dd155a70ba7ace928c0b01de9399a28843f7`. [Evidence15598647735](https://github.com/HoloHack/Operation-HQ/actions/runs/46872104121/artifacts/15598647735) backs that source only. The previous bounded source/native/browser-package stage is closed; it does not establish full-roadmap completion.

## Highest-priority bookmark reproduction and repair

Actual extracted `moveSelf` plus the actual `onMoved` handler reproduced this failure: a rejected automatic native move left a blanket ID marker for3seconds; an immediate owner re-file to a different destination then produced zero queue cancellations and zero learned corrections. The uncertain prepared move journal remained. This was a genuine correction-handling gap, independent of semantic model availability.

The marker now records expected source/destination and known indices, installed only after the final resource check and immediately before the native call. Only a matching event is suppressed; unrelated manual moves still cancel queued work and learn the owner's correction. Expiry checks marker identity so an old timer cannot delete a later marker. A failed/uncertain move does not erase the durable recovery journal. Tests cover failed move→manual correction, legitimate HQ event before acknowledgement, wrong source/target/index, pre-move read failure and stale timer/new marker.

Chrome supplies no initiating-actor identity. A manual event with exactly the same source/destination/index is indistinguishable; this fix does not promise otherwise. No real bookmarks were mutated in testing, no new permission or remote processing was added, and no uncertainty is silently misfiled.

## Promised roadmap commitment: ordinary task freshness inside authority

Previously, selected tasks could change while Apply waited for Calendar authority, after page-level checks had passed. Ordinary Apply now sends a typed `assertScheduleTasks` precondition. The authority reads the selected task fields inside the same `hq-planning-write` lock used by cooperating task writers and compares canonical identity before changing Calendar or Undo. Missing, duplicate, completed or changed selected tasks reject with zero event/revision/Undo writes. Unrelated tasks and task-map ordering do not invalidate the plan. Calendar revision, timetable guard and atomic event-level Undo are retained.

This stage covers **ordinary selected-task plans**, not every focused plan derived from matching Tasks, all imported writers or arbitrary direct-storage bypasses. Chapter-only focused plans have no selected task to assert. Do not claim global task atomicity or exactly-once distributed scheduling. Typed bounds and failure cases remain mandatory.

New disposable Chromium source reproduces the actual wait: a native planning-lock holder completes a selected task only after Apply is confirmed queued; Apply must reject without Calendar writes and preserve the reviewed preview. Fixtures are restored, then successful ordinary Apply/Undo still runs. This prepared test is not actual browser acceptance until new-source CI executes it.

## Actual CodeRabbit findings6150112401

- **Subject matching:** punctuation/trailing separators no longer create empty regex alternatives that select unrelated tasks. Literal C++/C# tokens and boundaries are preserved; punctuation-only subjects match no tasks. This is bounded subject matching, not semantic understanding.
- **Optional saved-preview failure:** lazy restore rejection now reports a visible error and allows Schedule initialization and highlight registration to finish. Stored bytes survive and subsequent actions can retry.
- **Quick add:** constructed events use the same validator before materialization/storage. Zero-minute,23:59 equal-end and malformed fractional-minute times reject with the input retained; valid45-minute, all-day and half-hour requests remain usable.
- **Imported event rows:** Calendar details must contain plain event records with occurrence arrays. Nonempty timed occurrences additionally require valid HH:mm and end-after-start, matching the planner's known interval requirements. Null/primitive/missing-array/equal-time/malformed-time records reject before any restore write. Valid timed/all-day and empty occurrence series remain supported. This is not complete ICS/recurrence/timezone semantic validation.

Independent review caught the remaining equal-time import gap before persistence; it was fixed and tested. Subject regex suggestions were not copied blindly: converting C++ into a broad single-letter `c` substring would still be misleading.

## Fresh verification and acceptance denominator

Full **33-suite native runner passed independently**. Targeted checks: focused36, ordinary11, Calendar revision/profile/task/Undo23, backup9, actual restore writer7, bookmark worker18 and queue20; actual quick-add success/failure and command intelligence also passed. Syntax and whitespace passed. Startup-source budget is **373,836 /375,000 bytes**, ceiling unchanged; preview rendering moved into the already-demand-loaded helper rather than raising the cap. This is not a RAM metric.

Current stage has three gates: source plus independent review; targeted/full native regressions; **new-source browser/package CI**. The first two pass. Record actual CI/package outcome in the accompanying PR checkpoint; previous-source browser success is not a substitute. No overall historical75% or perfection claim. No deployment, merge, installed update, personal-record test, model/dependency/permissions/OAuth/audience change or schedule change.

Fresh deterministic bookmark benchmark remains13 correct accepted/31 unique resources,18 holds, eight known topics unresolved; no real model inference or owner collection. Live Gmail/provider, target-Mac300MB and sustained memory gates remain unavailable. Existing Study Desk design/account isolation/extension identity remain intact.

## Active research — retrieved4 December

- [Chrome bookmarks onMoved](https://developer.chrome.com/docs/extensions/reference/api/bookmarks#event-onMoved): source/destination/index fields allow event correlation, but not proof of initiating actor. Use the narrow expected move identity, not blanket suppression of an owner's next event.
- [Transformers.js](https://github.com/huggingface/transformers.js), Apache-2.0, not archived, repository push observed3December2026: candidate for a **separate opt-in benchmark**, not an immediate dependency. Browser WASM/WebGPU and local asset/CSP configuration need review.
- [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2) and [ONNX assets](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/main/onnx), Apache-2.0, quantized weights listed23MB and384-dimensional embeddings: download size is not RAM, cosine similarity is not calibrated confidence, and embeddings cannot recover absent page meaning. Local inference can avoid per-request provider charges and private-input transfer, but startup downloads are prohibited. Require labeled coverage/abstention, accuracy, latency, memory/unload and CSP checks before adoption. No model downloaded or inference claimed.
- [Vite GHSA-p4f5-76q4-ffq7](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7) still covers pinned8.0.16 under explicitly network-exposed development-server conditions. Prior denied upgrade remains a stop; no workaround install or network-exposed vulnerable server was attempted. Production-audit success does not clear this development-server issue.

## Next three commitments and rollback

1. Inspect new-source browser/package CI, native queued-task rejection and actual CodeRabbit findings; fix any failures before promotion.
2. Extend evaluated task-derived focused-plan freshness and audit cooperating writer coverage/interruption recovery without claiming universal CAS or altering personal data.
3. Obtain explicitly opted-in loaded-model/authorized bookmark cohort evidence, or continue independent sustained memory/lifecycle tests. Owner semantic accuracy/live-provider/Mac gates remain open; do not repeat an audit-only loop or add speculative feature bloat.

Rollback is a reviewed source revert with personal records and durable Undo/recovery retained. Never delete owner corrections, queued work or journals to manufacture a clean result.
