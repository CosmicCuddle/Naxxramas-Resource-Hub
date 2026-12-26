# NAXX Patch Manager — WP04 foundation

Owner: CosmicCuddle. Specification: NAXX Unified Patch Notes Implementation v1.0, pp.6–7, 10, 13, 16–18.
Approved public design: release 98c34f38a51a7dea37bd082fc4a95e457870e4f4. Do not redesign.

## Isolation
This repository is PUBLIC. Commit implementation code and synthetic test fixtures only, never real unpublished notes, private contributions, credentials, server connection details or draft data. This branch is not a privacy boundary. Planned local authenticated application must keep working data outside any Git checkout and public web root; future private contribution storage uses separately verified private access. Existing native Easy Save sources and live Pages remain unchanged. No publish or announcement capability in this foundation.

## First working slice
Pure Node.js draft model: five-part forward version validation, numeric ordering and increment suggestion (owner chooses), duplicate check against supplied inventory, stable IDs and original date/version, private draft revision conflict check, edit/add/reorder and exact-heading text import preview/accept, original input and SHA-256 retained, taxonomy reused, unknown classifications explicit, pre-preview validation. No execution of imported text. No real draft persistence or authentication yet; in-memory only. Do not use for production editing.

## Next slices
1. Local durable workspace outside repository, atomic revisions/snapshots, recovery and concurrency; no public writes. Validate real historical import adapter with source and alias preservation, including four-part historical versions without rewriting them.
2. Local authenticated dashboard and editing UI, templates, autosave, Ctrl+S, undo/redo, accessible reorder, import review; simple and advanced use same records.
3. Preview using approved native renderer and explicit safe public projection; structured JSON/CSV/ZIP imports, media/client validation, private package export. Existing patches retain stable IDs, original dates and links. No publication yet.
4. Practical end-to-end workflow tests and owner guide. Separate WP05 private contribution integration and WP06 publication/Discord with exact revision approval and deployment gates.

No assumption of new hosting, paid dependencies, existing native editor as genuine authentication, or automatic classification of unverified history. No actual release versions allocated by fixtures.

## Local workspace (stage 2)
Immutable per-draft revision files, SHA-256 integrity envelope, exclusive workspace write lock, fsynced temporary file and atomic no-overwrite hard-link commit, explicit restore as new revision, recovery inspection without silently discarding a damaged latest revision. Multiple drafts supported; duplicate versions checked against local inventory. Production archive inventory still needs integration. Only a real owner-controlled absolute directory outside Git checkouts is accepted; parent must exist. POSIX ownership and private permissions checked; Windows requires owner-private ACL and a supported local filesystem (e.g. NTFS), not yet verified. This is not encryption or authentication. No automatic stale lock removal: confirm no writer is active before manual recovery. No automatic pruning or cloud synchronization. A power interruption on Windows is not proven durable; directory fsync is unavailable there. Do not use actual notes until local UI/authentication and platform testing are complete.

### Verified local backup and platform QA
The workspace can copy every immutable revision to a new separate owner-controlled directory, verify hashes, and retain a manifest. The copy is independently openable and never overwrites an existing backup. An incomplete copy is marked and rejected on open; damaged source history blocks the backup rather than silently dropping revisions. Recovery diagnostics report interrupted lock/pending-file counts without exposing note content. No automatic stale-lock clearing. Linux and Windows hosted synthetic test matrix exercises storage and backup; Windows ACL setup/inspection, physical power-loss behaviour, and actual owner filesystem still need verification before real use. Backups are not encrypted and the owner must keep both locations private and outside synced/public folders.
