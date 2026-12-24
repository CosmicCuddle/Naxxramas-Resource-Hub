# WP03 — Native unified interface
Owner approval received 2026-12-24: all seven WP02 recommendations and isolated WP03 development. No production merges, deployment, extra expenditure or Discord announcements.
WP02 tracked migration acceptance complete; implementation of approved display dispositions and all production safeguards remain mandatory.

## Implementation sequence
1. Build pure archive view model: seven version labels, descending numeric version order, approved duplicate placement with legacy provenance, both source dates, approved editorial groups and repair destinations, disabled historical references.
2. Build isolated native-shell adapter using pinned Runeforged Steel styles, existing card/rich/index classes and escaped text rendering. Do not replace the native shell, navigation or editor.
3. Add release selection, global/archive/current search and filters; five visible index entries then scroll; preserve keyboard focus and responsive behavior.
4. Map legacy routes and hashes to canonical targets, preserve Optional Patches and unrelated navigation.
5. Compare desktop/mobile screenshots and interaction, test native editor and draft recovery, measure performance against WP01.
6. Owner review before any production change.

## Source evidence
Pinned baseline c898f0f9a057f492608ad6d2d0b24cb2e8c6497b patches/content.html: body.runeforged-steel-ui uses native font, panel and button variables, .card and .change-note-index styling. Native richText escapes text and renders #/## headings, bullet and blank lines. getNavigationGroups currently lists Change Notes, Patches, Optional Patches separately. Existing index uses .change-note-index-buttons and .change-note-index-button. Preserve these contracts until tested replacement. No changes to public entry points in initial development.
