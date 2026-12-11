# Faithful focused-study previews — 30 November 2026 (Sydney)

## Current source and priority checkpoint

Starting companion PR 17 source `105bfee6d7217a13d812303d6036538e294f26ce`; main remains `bf340372`. Actual extension CI 45992535686/job 140483718073 passed. Independent review of native browser logs confirmed the new video-correction assertions, ambiguity/automatic queue/move/Undo journeys. This closes the alias repair's scoped source/regression/browser gates, not owner collection accuracy or release approval. The development benchmark remains 13 correct accepted / 31 unique resources, 18 holds and eight known topics unresolved; no real model inference was available. Provider/account/owner-device checks remain unavailable, so proceed with independent safe work instead of inventing acceptance or endlessly rerunning synthetic classification.

Sites still reports published version 13; supported source recovery succeeded at `f8f47b6be01b58983401f4b9d6ddc4f7fb2066b7`. Canonical roadmap remains version 15. Historical audit/evolution and current acceptance documents were consulted; no website publication, identity/permission change or production record mutation. This stage changes the **Chrome companion**, not the dashboard's separate capacity planner.

## Reproduced failures

1. Request Maths chapters 5, 7, 8, 10, 25 minutes each, with one 16:00–18:00 flexible block: only chapter 5 was proposed despite sufficient capacity.
2. Request 60 minutes with only a 10-minute block: the chapter was silently treated as allocated for 10 minutes.
3. Nonexistent deadline `2026-11-31` rolled into December instead of rejecting.
4. Overlapping/unsorted timetable blocks could double-book draft capacity. A separate existing Calendar event was not consulted; that remains a disclosed next-stage conflict gap.

## Implemented bounded stage

The focused preview packs multiple **whole requested-duration** sessions into genuine flexible timetable intervals. It merges/sorts overlapping flexible intervals and subtracts fixed commitments in the same timetable. Fragmented short slots do not turn a partial chapter into a completed allocation. Chapters that do not fit remain explicitly listed with required minutes, including a zero-fit preview. Session duration is an estimate of planned effort, not a claim a chapter will be completed in that time.

Deadline keys must round-trip to the exact real local date. Positive integer chapters and bounded input are validated rather than silently clipped. The 21-calendar-day horizon and ten-block cap are explicit; this is a bounded greedy preview, not optimal global planning or automatic displacement of other work.

Draft and summary save together before publishing the new in-memory/UI preview. Quota failures preserve the previous draft, stored bytes and visible preview. Dismiss removes storage before clearing memory. A valid same-profile summary/draft can be restored; corrupt/unmatched records stay untouched and are not offered for Apply. Preview text is escaped. Nexus uses the same summary rather than claiming all chapters were scheduled.

Independent review reproduced two additional failures before persistence: failed save exposing an unreviewed memory draft, and `24:00` formatting shortening a requested session by one minute. Both were fixed with failure-path/boundary tests. All source timetable times now require strict HH:mm/end-after-start for focused allocation; malformed fixed blocks fail closed rather than being ignored as free time.

The first implementation exceeded the unchanged 375,000-byte core-source startup budget. Focused allocation was therefore moved to `js/focused-planning.js`, loaded only on explicit focused-plan generation. No budget increase or hidden eager model/vendor load is permitted. Loader failures must preserve the existing draft/summary.

## Tests and acceptance gates

Targeted synthetic tests cover exact four-chapter allocation, requested duration, fragments/zero fit, unsorted overlapping/fixed timetable blocks, invalid/past/leap deadlines, chapter validation, horizon/cap remainder, matching-profile restore, corrupt records, escaped text, save/dismiss quota failures, strict time boundaries and lazy-load failure. The existing full runner includes the new focused-planning suite.

A new disposable-profile Chromium journey generates tomorrow's four-chapter preview, then a no-fit request at 320px/reduced motion. It checks visible remainder/unchecked-conflict warning, disabled Apply for zero fit and byte-identical Calendar storage. It never clicks Apply or alters owner records. Syntax/prepared tests are not actual browser acceptance; inspect current CI evidence before marking that gate complete.

Bounded stage denominator: source + independent review; native focused/full regressions; current browser/package CI. The first two gates pass: independent review, 13 focused tests, all 30 native suites and unchanged startup budget (28 core scripts / 374,909 source bytes; this is not a RAM measurement). The new browser journey awaits actual CI. Local native Chrome remains unavailable because its executable is missing; no local browser result is invented. Actual Mac/device/model acceptance, full timetable/calendar conflict planning and total roadmap completion remain open. No percentage estimate is asserted.

## Research decisions — retrieved 30 November

- https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-makeday — Date construction balances values; it is not civil-date validation. Exact component/key round-trip is required before persistence.
- https://developers.google.com/optimization/scheduling/job_shop — explicit durations, precedence and no-overlap constraints are fundamental. A greedy whole-session preview is useful but not a global optimization guarantee.
- https://github.com/google/or-tools — Apache-2.0, not archived, pushed 27 November 2026 according to fresh metadata. Reference only: native C++/binding/build or server/WASM weight is not justified for this repair; exact footprint unmeasured. A hosted solver would introduce a new calendar-data boundary. No dependency, service or code copy was added.
- https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7 — relevant explicit network-exposed development-server advisory remains. Prior denied upgrade is still a stop; no workaround install or exposed vulnerable server was attempted. No clean-security/publication claim.

## Remaining commitments and rollback

1. Inspect new CI/browser and resolve findings. This stage is a timetable-only preview; **structured Calendar event conflicts and Apply-time freshness are not yet checked**, and the UI says so.
2. Next implement conflict subtraction plus stale-preview rejection in the single Calendar mutation authority, with exact inverse Undo and failed-write/concurrent-event tests. Do not claim a UI read followed by a write is atomic.
3. Obtain real opted-in bookmark model/owner sample evidence; continue sustained memory/Mac acceptance without destroying edit history. Respect security approval gates before any dashboard promotion.

Rollback focused helper/wrapper/summary UI as one reviewed code change; keep prior storage bytes rather than destructively migrating drafts. No dependency/model/permission change, production data migration, merge, publication, installation or automation change is included.
