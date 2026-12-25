# WP03 — Cross-page consistency and isolated release assembly
Date: 2026-12-25. Pinned baseline c898f0f9a057f492608ad6d2d0b24cb2e8c6497b.
Status: reviewed design, not implemented or accepted. Scope remains isolated WP03 development; no production merge or deployment.

## Source inventory and remaining inconsistencies
The root and unified archive already use the tested public presentation adapter in the intercepted fixture. Three native guides load the same root HTML via their shared bootstrap, but the guide bootstrap currently does not apply the unified adapter. The Talent Calculator is a separate application with two static historical links and its own theme. Preserve all calculator code, data, saved builds and styling.
| Pinned file | Git blob | Guarded source marker |
|---|---|---|
| new-players/index.html | 5652fe0634a6b16b020fa41d1ce7fbe48fe563a9 | shared guide bootstrap script tag |
| rules/index.html | 02428e82fc7b1fbf06ce7fa53b264dc345f9a823 | shared guide bootstrap script tag |
| apply/index.html | 9b298d97624f878d0d96741ca2ef5e25ed8b4400 | shared guide bootstrap script tag |
| assets/naxx-three-page-bootstrap.js | c5f60f7836abe9d3d3f1d885413b14e515ddfc67 | if(editor)await editor.ready(guideMarkup); |
| talents/index.html | 61b8d48680a6c9d183bf9925e24e0da779136eb3 | separate Patch Notes and Change Notes anchors |
Each listed marker, including each of the two Talent Calculator anchors, was confirmed to occur exactly once in the pinned source.

## Proposed implementation
- Share the already tested presentation source on the three public guide routes. Load the adapter before the guide bootstrap, then apply it after editor.ready(guideMarkup), before document.write, only when no validated editing session exists. Leave the guide HTML markup, native render lifecycle, source fingerprint checks, guide pencils, application controls and existing owner-controlled Tally configuration intact.
- Preserve original editor navigation labels and both legacy routes in active editing sessions. The guide adapter must not process or alter private draft source strings; retain existing eight-path source allowlist and original byte checks.
- In the separate Talent Calculator header replace the two historical links with a single canonical Patch Notes link, retaining Home and Talent Calculator entries, styles and application behavior. No calculator script/data modifications.
- Reuse the same guarded transforms for the browser fixture and materialized candidate. Do not maintain competing implementations of route policy.
- Generate static candidate files in a newly created disposable directory from the exact pinned Git tree (not from live production or an arbitrary working tree). Include original tracked website paths, and a narrow explicit overlay: root/legacy route entry loaders, canonical patch-notes/index.html, presentation.js, preview.js and preview.css, three guide entry loaders and their bootstrap, and Talent Calculator index. All raw Easy Save source files must stay byte-identical. No changes to native Easy Save assets.
- Build a manifest of added/changed file paths, source SHA and candidate SHA-256, original pinned commit, tool version and canPublish:false. Reject unknown paths, path traversal, nonempty destination, missing source, extra edits, symlinks/unsafe paths or unexpected transform marker counts. Keep tool sources, workflow files, Git history and private working data out of the distributable website overlay. Do not publish artifacts to the public repository or deploy.
- Canonical loader and legacy redirects must work as actual static files (no simulated HTTP routing required beyond ordinary local file serving), preserve query/hash for supported paths, and remain fail-closed if the presentation cannot mount. Actual candidate tests must exercise the assembled files, not merely the previous response-rewriting fixture.

## Additional acceptance checks
1. Public New Players, Server Rules, Apply to Join: single Patch Notes and independent Optional Patches navigation in desktop/sidebar and mobile drawer; actual navigation into unified archive; global search retains native unrelated results and routes patch results to canonical anchors; original guide content and application state retained. All external requests blocked or stubbed, no form submission.
2. Talent Calculator: one Patch Notes link, correct destination, original calculator data loads, existing controls and a disposable local saved-build round-trip, no unrelated changes.
3. Active editor on all three guides and both legacy owners: original labels, guide markup, raw fingerprints and saved draft/export/recovery remain unchanged. Run unchanged native baseline plus existing expanded candidate editor checks against the assembled files.
4. Browser history: root query links, direct old route/index.html hashes, canonical refresh, back and forward across actual visible navigation; verify target presence and correct route, no duplicate preview mounts. Strengthen global search limit test with an independently counted >50-match native fixture.
5. Compare complete changed path inventory with expected overlay, validate all eight raw source fingerprints, run baseline restore rehearsal and final browser acceptance against the exact candidate.
6. Review paired benchmark results; offline HTTP interception cannot establish warm-cache or production transfer times. Screenshot hashes confirm capture only, not visual quality. Do not declare visual acceptance without viewing actual images via an approved safe review method.

## Current dependency
Run 51779068688 is still in progress. Complete its paired benchmark review before triggering another full workflow. Existing WP03 milestone tracking 9/10 verified; final visual/performance acceptance and materialized package tests remain mandatory. WP01 owner-held backup, publication and Discord safeguards are not waived.
