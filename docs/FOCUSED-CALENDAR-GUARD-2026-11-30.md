# Focused study calendar guard — 30 November 2026 (Sydney)

## Resumption checkpoint and source

Continue from PR 17 source `afa9de6d7e1ec3a962794a2846cca269826b99dc`, not an old completion percentage. Main remains `bf340372e462ce910a1d3eabd203b6c8b0083571`. Open PRs 17 (companion), 18 (dashboard security), 19 (executive architecture), 2 and 1 were inspected. Prior-source extension CI [46266894145](https://github.com/HoloHack/Operation-HQ/actions/runs/46266894145) and dashboard CI [46266894126](https://github.com/HoloHack/Operation-HQ/actions/runs/46266894126) passed; those are not acceptance for the changes below.

The supported Sites recovery reopened published version 13 at `f8f47b6be01b58983401f4b9d6ddc4f7fb2066b7`. Canonical roadmap remains version 15. Historical audit/evolution documents were consulted. No website source, publication, permission, identity, dependency, model or live personal record changes are included. This stage repairs the **Chrome companion** focused planner, not the separate dashboard planner or the owner's installed copy.

## Priority decisions

Bookmarks remain the highest functional priority. The prior source's video-correction repair has actual synthetic browser/queue/Undo evidence; the development benchmark is still 13 correct accepted / 31 unique resources, 18 holds, eight known topics unresolved. No owner collection or real model inference is available, so no claim of perfect sorting or AI improvement is justified. An opted-in, already-loaded-model evaluation is prepared; no model is downloaded at startup and no private bookmark content is sent to a provider.

The short Notes study is complete only for its measured Linux scenarios: nine counterbalanced disposable profiles, preserved edit/Undo history and no observed browser error. Whole-profile memory was approximately 400–442 MiB. Sustained use and the 300 MB target on the owner's Mac remain unverified. No history was destroyed to manufacture a lower number. With those device/model gates unavailable, this run continued independent safe work on the next concrete Maths/calendar gap rather than repeating the same audit.

## Reproduced and repaired

| Failure | Implemented boundary | Evidence |
|---|---|---|
| Focused preview treated Calendar commitments as free timetable capacity | Subtract structured timed/materialized recurring intervals. All-day or opaque unknown-duration legacy entries conservatively block the date. Only the exact validated historical HQ-plan string supplies a bounded legacy interval. | Timed adjacency, duplicate materialization, recurring dates, all-day/opaque entries, malformed intervals and no-fit tests |
| An event created after preview could be overwritten/double-booked by Apply | Expected revision is compared inside the serialized Calendar authority, before any action; mismatch rejects the complete transaction with zero writes. Persisted timetable identity/content and preview identity are rechecked. | Competing revision, queued mutation, profile/preview replacement, preserved failure preview tests |
| A quota failure after applying events could lose the Undo receipt | A fixed `recordScheduleUndo` marker is accepted only at the end of a guarded add-only batch. Calendar maps, revision and event-level inverse receipt are saved in one storage write. Focused Apply makes no second receipt write. | Failed write preserves prior events and receipt; successful receipt plus exact Undo preserves a later unrelated event |
| Approved backup restoration did not invalidate an older calendar preview | Calendar-containing restore increments the revision in the same write under the existing planning lock; note-only restores do not. Existing pairing restriction is retained. | Actual extracted restore helper plus repository; all three calendar collections, note-only, paired/corrupt revision and stale guard cases |
| Repository normalization could silently overwrite corrupt calendar collections | Repository-fed reads reject malformed present maps, rows, date keys or revisions; legitimate absent legacy ID rows can still upgrade. | Raw-byte/no-write corruption fixtures, valid legacy ID upgrade, exhausted revision test |
| Reliability additions exceeded the existing startup-source budget | Move plan-generation/validation helpers out of unconditional core loading; retain thin Schedule wrappers. Empty boot stays helper-free; restoring a saved focused draft may load the helper. | Startup budget **373,715 / 375,000 bytes**, unchanged ceiling; loader/failure and ordinary-planner compatibility tests |

This is a bounded whole-session greedy preview. It does not move every other task, infer chapter URLs, guarantee chapter completion or globally optimize the schedule. Unknown legacy duration holds are a deliberate visible safety policy, not a claim that every event is parsed.

## Fresh tests and acceptance denominator

- Focused planning: **25/25** passing synthetic tests.
- Calendar revision / atomic Undo: **13/13** passing tests.
- Backup revision: **3/3** passing tests.
- Full native regression runner: **32 suites passed**; syntax, calendar safety, command intelligence and startup-source gate passed.
- Independent source/privacy/failure-path review passed. It specifically caught the post-commit receipt failure and direct-backup revision bypass before this checkpoint.
- Prepared disposable Chromium journey covers four full Maths chapters, preview-only no writes, stale Apply refusal, successful Schedule Apply with durable receipt, Undo preserving a later unrelated event, then zero-fit/disabled Apply at 320 px with reduced motion. Test preparation/syntax is **not browser execution**. Local Chromium cannot launch because its actual executable is missing. Inspect the new commit's CI before counting this gate complete.

For this stage only: **2 of 3 gates complete** (source + independent review; targeted/full native regressions; new-source browser/package CI pending). This is not a percentage of the full roadmap. Current CI outcome and commit/artifact links belong in the accompanying PR checkpoint comment. No fresh target-Mac, installed extension, live Gmail/provider, real model or owner-bookmark verification is claimed.

## Limits, security and rollback

Revision protection covers cooperating Calendar-authority writers and the supported backup path. Profile writers are not globally atomic with Calendar commit. Existing historical schema migrations can normalize corrupt data; do not generalize this repository's fail-closed test to every historical/direct writer. Paired-sync and other direct writer boundaries need a separate audit. Ordinary non-focused task planning retains its older conflict and post-commit Undo behavior; moving its implementation to a lazy helper did not silently change its policy.

Dashboard security PR 18 remains separate. The previously identified network-exposed Vite development-server advisory and denied dependency upgrade remain a stop condition, not permission to retry through a workaround or publish. No vulnerable network server was exposed in this run, and no clean-security claim is made.

Rollback is a reviewed revert of this stage's repository guard/backup caller/focused helper/wrapper/tests as a unit, with prior durable data and Undo records retained. No destructive migration or automatic rollback of user records is authorized. PR 17 remains unmerged; the installed unpacked companion does not update itself.

## Research and decisions — retrieved 30 November 2026

- [RFC 9110, If-Match](https://www.rfc-editor.org/rfc/rfc9110.html#name-if-match): evaluate a strong mutation precondition before changing state. Used as an architectural analogy for the in-authority revision guard, not an HTTP-compliance claim.
- [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545): inclusive starts/exclusive ends and recurrence semantics inform half-open intervals. HQ consumes its existing materialized occurrences; it is not a complete ICS recurrence implementation.
- [ICAL.js](https://github.com/kewisch/ical.js): MPL-2.0, dependency-free parser; repository activity observed 19 November. Deferred: parsing ICS does not solve this stale-write bug, timezone data needs handling and production weight is unmeasured. A local parser could avoid sending events externally; hosted validators must not receive private events.
- [rrule](https://github.com/jkbrzt/rrule): README states maintenance mode. Rejected as a new dependency for this bounded guard fix. [rrule-temporal](https://github.com/ggaabe/rrule-temporal) is a possible separately tested recurrence spike, not an automatic replacement; Temporal compatibility, dependency weight and rollback remain to be evaluated. No code or new library was copied/installed.

No model/dependency update is justified by popularity or a recent push. Research was time-boxed; no exhaustive discovery or fresh all-dependency security assurance is claimed.

## Next three commitments

1. Inspect the new-source browser/package CI and actual CodeRabbit response, fix findings, and record the exact source/artifact. Do not equate a review request or silence with approval.
2. Close remaining normal planner/calendar writer consistency gaps with guarded event-level transactions and exact Undo; preserve owner records and review previews. Add profile-write freshness tests before claiming globally atomic timetable planning.
3. Run the prepared real-model bookmark cohort only with explicit opt-in and an available loaded model; otherwise progress sustained synthetic memory/queue tests while leaving owner collection accuracy and Mac memory as explicit device gates. No repeated audit-only loop or speculative feature expansion.

## Browser-discovered correction — same-day continuation

Source `2678a601d171e0d29fddbbca5c1bc8b49205f4c1` was persisted and actual [extension run 46317324069](https://github.com/HoloHack/Operation-HQ/actions/runs/46317324069) was inspected. Native regressions and preceding bookmark, queue/recovery/Undo, settings, Notes, bridge and narrow-layout journeys passed. The new successful focused Apply failed with **Saved timetable changed**. The gate stayed blocked; later memory traces and packaging were skipped. No release acceptance was inferred from earlier successes. Dashboard run [46317324105](https://github.com/HoloHack/Operation-HQ/actions/runs/46317324105) passed test/type/build/audit/browser jobs; that does not resolve the separately disclosed development-server advisory.

The persisted-profile comparison used raw JSON property order. The VM storage double preserved insertion order, masking a real Chrome round-trip distinction. The repair compares recursively sorted object keys while preserving array order and accepted values. Actual changed content and active-profile mismatches still reject; the persisted-profile check is not removed. Restore uses the same comparison. Unsupported non-JSON values, cycles and non-plain shapes fail closed rather than being silently omitted or coerced. Browser evidence now records whether storage changed raw property order and still exercises actual Apply and Undo.

Permanent regressions cover nested-key reordering across Apply/restore, changed times/array order/extra fields, and unsupported data with no writes. The focused suite now passes **30/30**, including cross-realm/null-prototype profiles and rejected inherited/class/accessor/hidden/sparse-array shapes without invoking getters. A new-source Chromium rerun is required; test-source review and native passes are not that gate. Canonicalization is on-demand helper code, not extra unconditional startup code. The 373,715-byte core gate is unchanged and is not a memory result.

Research retrieved 30 November: [Chrome storage documentation](https://developer.chrome.com/docs/extensions/reference/api/storage) gives no insertion-order contract; [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259) defines objects as unordered and arrays as ordered. [Chromium dictionary source](https://chromium.googlesource.com/chromium/src/+/main/base/values.h) supports the ordering explanation, without turning an implementation detail into an API guarantee. [fast-json-stable-stringify](https://github.com/epoberezkin/fast-json-stable-stringify) was evaluated: MIT, zero runtime dependencies, small entry file, last repository push observed July 2023. Rejected for this repair: generic `toJSON`/undefined/non-finite coercion semantics do not meet HQ's fail-closed comparison contract; no dependency or code copy was added. The browser result, not a generic serialization claim, remains decisive.
