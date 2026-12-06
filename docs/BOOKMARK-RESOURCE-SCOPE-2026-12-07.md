# Exact video scope and offline correction priority — 7 December 2026

## Source and baseline

Starting PR17 `6350ddaa4fa888b88fe2cdedda3b1207a5b624e9`; main `bf340372e462ce910a1d3eabd203b6c8b0083571`. Current main/open PRs1/2/17/18/19, actual reviews, canonical roadmap version15, confidence acceptance ledger and audit/evolution were inspected. Supported Sites recovery reopened published version13 at `f8f47b6be01b58983401f4b9d6ddc4f7fb2066b7`. This changes the Chrome companion, not dashboard publication or the owner's installation.

Previous-source Extension47654711405/47654706658 and Dashboard47654711377 passed. Checkpoint7458122828 records35/35 browser journeys, nine Notes arms, zero uncaught errors, one resource failure, archive102 files/2,948,598 bytes/SHA256541fc54dcefb0f2c5e38eb0621ac8d986b8269c6cd77b93893aa3f7330695e13. Previous Linux PSS renderer208,272,384/GPU47,746,048/profile515,859,456 bytes is historical, not new-source measurement or Mac300MB/leak acceptance. Audit threshold passed with11 findings(two low/nine moderate), not a clean audit. Latest actual CodeRabbit submission remains6170932045 COMMENTED on71e5496, despite newer bot status messages; no formal current approval assumed.

## Actual reproductions and fixes

**Primary YouTube resource identity.** `watch?v=SameVideo`, the same URL with `t=80`, and the same URL with a playlist qualifier previously had one compact fingerprint. The alias helper rejected segmented/playlist links but the earlier exact lookup still applied the whole-video correction at high confidence. The equivalent youtu.be path had the same leak. Existing tests checked qualified shorts URLs, missing the primary formats.

Whole-video compact keys remain compatible only for unqualified resources plus known tracking. Newly scoped primary watch/youtu.be links use `video-page-v1:` identity retaining meaningful queries/fragments, normalizing query-key order and stripping only known tracking. A separate namespace prevents newly qualified rules colliding with credential-stripped invalid origins. No credentials are persisted. Existing shorts/embed/live identities and ordinary page-anchor/Google document rules remain supported. Foreground and worker correction consumers accept the new opaque keys.

Whole-video corrections no longer authorize timestamp/playlist/clip/fragment resources, and qualified corrections do not authorize whole videos or different qualifiers. No saved rules are migrated/deleted. Historical qualified corrections already collapsed into whole-video keys cannot have their provenance reconstructed; affected qualified links require explicit reconfirmation. Reverting restores the scope leak, so inspect scope-sensitive rules on rollback rather than silently broadening them.

**Missing page metadata suppressed owner authority.** Deep Review skipped Classifier whenever page context was unavailable. With an exact Mathematics correction and a disagreeing model Music suggestion, the owner's destination disappeared from pending suggestions; the UI preselected Music, so routine confirmation could overwrite the old correction. This was not silent automatic movement or deletion, but was a real owner-priority defect.

Deep Review now classifies the original saved title/URL when extra page metadata is missing. Exact/video-alias/scoped legacy corrections and already-strong title evidence resolve before model inference, using existing confidence rules. Tests require zero model calls, resolved IDs and retained transaction records for these known destinations. Weak evidence remains held; self-rated model confidence still cannot authorize an automatic move. No keyword list or confidence threshold was expanded.

## Tests and honest benchmark accounting

Full34-suite native runner, targeted evidence16, video/identity/meaning regressions, syntax/whitespace and unchanged373,831/375,000 core-source budget pass. Independent review ran the full suite and62 targeted checks and found no source/privacy blocker. The new disposable-Chromium journey creates whole/timed native bookmarks, checks both-direction correction isolation through actual sort and exact Undo. It is prepared code, not executed acceptance until current-source CI passes; local native executable remains unavailable.

All32 frozen fixture-row predictions are unchanged:14 correct accepted, zero incorrect accepted,18 held. Unique resource identity changes31→32 because the existing watch URL `#heading` variant is now conservatively distinct. The previous13/31 unique result and current14/32 result are **not semantic improvement**; the denominator changed. No fixture/gold labels changed; all six explicit resource-pair expectations pass. Eight known topics remain unresolved. No real model inference or owner collection was tested.

Bounded evidence gates: source plus independent review; targeted/full native regressions; current-source browser/package CI. Final CI/artifact hashes belong in the PR checkpoint. No full-roadmap percentage, perfection or installed-update claim.

## Active research / decisions — retrieved7 December

Read-only environment checks found no installed Transformers/ONNX Python/Node runtime, Model2Vec/tokenizer/safetensors libraries or local weights. NumPy alone is not the supported tokenizer/pooling pipeline. Vendored WebLLM has no bundled weights/model-specific WASM; Node has no WebGPU. Therefore a genuine embedding run was not performed. Network model-download access was not tested; do not misreport a permission/network denial. Missing supported runtime plus a fully pinned model bundle is the exact experiment prerequisite.

- [Potion2M files](https://huggingface.co/minishlab/potion-base-2M/tree/main), MIT: learned static embeddings, not a contextual transformer. Textual LFS metadata gives7,559,256 weight bytes/SHA256f95ffde02ad06f63ae38eb9d400038cd5ccaf8411ec3cb650c6025113f96cbb8; tokenizer/config add roughly0.9MB. Repository revision observed389b9f64be5aa4ae7a6bc6fe95ef20ce485ae5da; complete revision-specific bundle retrieval was not independently established. [Model2Vec releases](https://github.com/MinishLab/model2vec/releases) show0.12.1 on5 December. Shortlist a separately reviewed isolated experiment; no install/download/adoption. Small weights are not RAM or accuracy evidence.
- [BGE micro](https://huggingface.co/SmartComponents/bge-micro-v2), MIT, contextual384-dimensional encoder: textual pointer for quantized ONNX reports17,409,774 bytes/SHA256ed65e36025aa94cb74207dab863c85452919ec0ab7df3512092932aa22c9a33a, revision89e8d155932e706d6b987a5b01afcb685be43b51. Requires runtime/tokenizer too; no weights downloaded. Browser packaging, lifecycle/unload and privacy tests remain prerequisites. Neither candidate has a hosted inference quota when run locally, but device/download resources still cost; no billable service needed.
- A supplied-vector cosine scorer was considered but not shipped as unused production scaffolding. Future contract: same-space bounded finite/nonzero vectors, canonical taxonomy snapshot, explicit score/margin thresholds, protected titles/exact owner corrections before scoring, abstention and suggestion-only output until calibrated on genuine development/held-out embeddings. Hand-made vectors must never be called model accuracy. No vector database is needed for a small taxonomy.
- [WebLLM releases](https://github.com/mlc-ai/web-llm/releases) currently show0.2.89(17 November), including long-prompt and extension-example page-context fixes. Local `v0_2_84/base` is model-library compatibility, not exact npm provenance. No automatic upgrade; compatibility, actual accuracy/latency/memory and rollback checks are required before adoption. [Chrome model management](https://developer.chrome.com/docs/ai/understand-built-in-model-management) still rules out claiming an availability probe is download-free.
- Rechecked actual-used Vite8.0.16 against [GHSA-p4f5-76q4-ffq7](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7). Its dev-server network-exposure condition and prior denied upgrade remain stop conditions. No workaround install or exposed vulnerable server; production audit threshold success does not clear it.

Research was time-boxed. No repository setup scripts, model downloads, provider calls, private-content processing, new dependency or permission expansion occurred.

## Next three commitments

1. Verify this source's native sort/Undo, CI and installable artifacts, plus actual CodeRabbit findings and required release approvals before promotion.
2. Review complete pinned assets and supported isolated runtime for one genuine compact-embedding benchmark; preserve frozen gold labels, report wrong accepts/coverage/abstention and measured costs. Do not add another mock-only harness or promote automatic filing without calibration.
3. Continue exact installed-device/provider and sustained-memory acceptance, then accepted Calendar/Maths work. Owner Gmail authorization, installed Mac measurements and real bookmark collection remain unavailable here; no credentials are requested or extracted.

No production bookmarks/tasks/notes/calendar/mail mutated, no paid service connected, no model/dependency upgrade, audience/permission change, merge, deployment, installed update or schedule change. Rollback preserves owner records, recovery journals and Undo; never delete them to disguise failure.
