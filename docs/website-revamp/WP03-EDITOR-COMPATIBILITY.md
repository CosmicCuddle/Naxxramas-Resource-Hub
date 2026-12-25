# WP03 — Easy Save compatibility boundary (review proposal)
Date: 2026-12-25. Baseline: c898f0f9a057f492608ad6d2d0b24cb2e8c6497b.
Scope: isolated development only. This document proposes a testable boundary, not a change to production authentication, editor permissions or publication.

## Verified source contracts
- assets/naxx-easy-save-public-mode.js accepts a supported origin/path, verifies main and its complete tree, pins eight exact source paths with sizes and Git blob fingerprints, and uses a 30-minute editor session. It is not an authenticated publication authority.
- assets/naxx-easy-save-session.js validates original byte lengths and fingerprints, rejects unknown paths, uses a source-pin-specific IndexedDB draft with optimistic revision checks, and preserves saved drafts across navigation. Do not change these safeguards merely to fit a preview.
- assets/naxx-easy-save-public-bootstrap.js reads ordinary public files when no editor is active; an editing session uses session.read on original allowlisted paths, and recovers on error by clearing editor activation while retaining the saved draft.
- assets/naxx-easy-save-public-entry.js wraps native login/exit and reloads on session activation; the bridge blocks dirty/busy exits and checks main before export.
- assets/naxx-easy-save-routes.js recognizes main, patches and change-notes as distinct source owners. New canonical path is not an existing editing route.

## Compatibility risks
The offline preview fixture transforms site-content.html responses and substitutes patch-notes/content.html for a native loader source read. This works for public-only offline presentation, but must not be used as an editor source: the substituted path is not allowlisted, and transformed bytes cannot satisfy original fingerprints. Directly calling enterVisualAdminMode in the offline browser proves only UI lifecycle, not native authentication or Easy Save compatibility. Redirecting legacy editing routes during an active editor session could also lose access to the original source owner or disrupt draft recovery.

## Proposed boundary for isolated implementation
1. Retain original route ownership, original resource IDs, raw source responses and current eight-path allowlist. No hash exceptions, editor identity substitutions or competing write system.
2. Separate public presentation from raw editor source reads. Apply public-only adaptation after a public loader has read its source, not to the bytes used for source verification. Preserve current source checks in every editing path.
3. Make public canonical Patch Notes a presentation route only. Native editing must continue through existing supported routes, with active editing sessions taking precedence over public legacy redirects. Any canonical Admin entry/return design must preserve the original native activation, dirty/busy prompts, pinned revision and recoverable drafts. Do not implement a new password or authentication mechanism.
4. Use the new preview lifecycle only while public viewing is eligible; native editor rendering owns the grid during editing. Public preview must never be exported as edited source.
5. Keep structured patch authoring in WP04; any migration of native patch editing into the new manager requires separate compatibility acceptance and owner review.

## Acceptance tests
Use disposable browser contexts; intercept every request; reject all non-GET/HEAD requests except explicitly mocked local fixture interactions, never contact real GitHub or other services, never print or transmit native passwords.
- Existing pinned assets/tests/easy-save-public-browser.test.cjs provides a baseline: wrong login rejected without API reads, isolated native activation with mocked metadata, guide edit saved to draft, six existing routes, ZIP contains only intended changed file, clean visitor, stale main refusal, exit restores public state.
- Run existing baseline regression without modification; record exact commit and environment.
- Candidate integration: public navigation and global search across root/canonical route, public legacy path/hash redirects, normal unrelated pages. Raw allowlisted byte fingerprints still match; verify no unexpected path, transformed preview bytes, source-owner change, or draft revision change.
- Active editor: all legacy source routes remain reachable; original edit controls, save and exit guards; a disposable edit to each representative legacy owner routes correctly; unchanged files remain byte-identical; reload and navigation recover saved draft; isolated clean visitor sees no draft.
- Reject stale main, wrong source fingerprint, unknown source path, concurrent draft revision, malformed source, and attempt to export a public projection. Verify previous saved draft survives failed activation and retry.
- Canonical preview: native rerender, enter/exit visual Admin, same-page navigation and back/forward; no duplicate mounts, stale restoration, data mutation or cross-page write. Separate actual native activation/session testing from direct visual-state simulation.
- Capture results and unresolved items before WP03 acceptance. No publication, production changes, live testing, credentials, paid services, or Discord messages.

Current status: design and source review only. Latest lifecycle and dropdown workflows pending at time of review; WP03 8/10 previously verified, regression outstanding. Production safeguards from WP01 remain mandatory.

## Checkpoint 78 — native resource round-trip acceptance details

Pinned source inspection confirms both external 1.0.6.8.4 records have 43 fields and no leading/trailing content whitespace or untrimmed/empty index labels. Patch rmv1303z7h8u6 has 6,981 UTF-16 content units and 19 index labels; Change Notes rmv12o4jgmo0k has 82,833 units and 144 index labels. Both have a download URL and the original entry date 2026-10-09. Their source ownership is distinct, and neither may be moved to a new canonical editor owner.

Native UI uses openContextResourceModal(resourceId), #contextContent, #contextResourceId and saveContextResourceModal(), then the existing Save Website Changes toolbar. The modal reconstructs the record and may normalise fields; the test must compare the complete resulting object, not merely the visible text. Both pinned records have default non-handbook values, empty class lists, and normalised index labels, making these good round-trip fixtures. No real record will be changed; use synthetic suffixes in a disposable intercepted browser.

Proposed next acceptance sequence after candidate route integration is green:
1. Starting from an isolated active native editing session, open patches/ and edit rmv1303z7h8u6 using the original modal. Append a unique QA-only suffix to its content, keep ID/title/section/download URL/index unchanged. Save locally through the existing toolbar.
2. Read the draft state through the original NaxxEasySaveSession.load(). Require the owning patches/update-1.0.6.8.4.json to contain the exact original record plus the intended content suffix; report any extra field difference without silently accepting normalization. Require no new/unexpected file paths or change to Change Notes.
3. Navigate to change-notes/ and repeat independently for rmv12o4jgmo0k. Check both exact original records plus their respective suffixes and existing guide draft, all other sources unchanged, revisions advance appropriately. Reload both editor routes and confirm each edit persists.
4. Exercise the canonical patch-notes/ route while active: it must return to the legacy patches owner without losing saved edits. Export through native ZIP action. Verify exact expected archive paths, exact parsed record objects, guide byte equality after removing the QA marker, and no projection/runtime files.
5. In a fresh intercepted visitor context confirm neither QA marker appears in public archive or raw sources. Reject stale-main save and verify draft revision and changed files stay intact. After Admin exit and reentry confirm the same pinned draft is recoverable. A separate negative test should simulate incorrect source size/fingerprint on a fresh editor read; expect recovery without clearing an already saved draft.
6. Preserve the existing unmodified baseline test and original source byte guard. Do not add authentication shortcuts, new source permissions or any live access.

This is a prepared test specification, not executed evidence. Run 51774209413 archive, unified shell and native Easy Save baseline steps have passed; candidate integration step remains in progress at this checkpoint. Batch the resource round-trip assertions after its result is available rather than trigger overlapping full workflows.
